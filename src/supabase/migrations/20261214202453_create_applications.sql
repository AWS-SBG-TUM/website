-- Recruiting rounds. Applications are open while a round is open.
create table public.application_rounds (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  is_open boolean not null default false,
  closes_at timestamptz, -- optional automatic deadline
  created_at timestamptz not null default now()
);

-- At most one round can be switched on at a time.
create unique index one_open_round
on public.application_rounds (is_open) where is_open;

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.application_rounds (id),
  -- '\S' means: at least one character that is not a space.
  full_name text not null check (full_name ~ '\S' and char_length(full_name) <= 100),
  -- Only a rough check. The real one is in src/features/apply/schema.ts.
  email text not null
    check (email = lower(email) and email ~ '^\S+@\S+$' and char_length(email) <= 254),
  -- Answers by question id, see src/features/apply/questions.ts. The limit of
  -- 32 kB is a safety net. The exact limits per question are in that file.
  answers jsonb not null constraint answers_is_small_object
    check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 32768),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected')),
  privacy_accepted_at timestamptz not null,
  confirmation_sent_at timestamptz, -- empty: no confirmation email was sent
  created_at timestamptz not null default now(),
  -- One application per person and round.
  unique (round_id, email)
);

-- The signed-in users who are organizers. Add and remove them in the Supabase
-- dashboard. Never put real users in a migration, because this repo is public.
create table public.organizers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Access, step 1: grants decide which role may do what with a table.
--   anon           visitors
--   authenticated  anyone who is signed in, organizer or not
--   service_role   our server, with the secret key
-- Start from nothing, then allow only what is needed.
revoke all on public.application_rounds, public.applications, public.organizers
from anon, authenticated, service_role;

grant select on public.application_rounds to anon, authenticated, service_role;
grant update (is_open, closes_at) on public.application_rounds to authenticated;

grant select on public.organizers to authenticated;

grant select on public.applications to authenticated;
grant update (status) on public.applications to authenticated;

-- The server can add applications and record the confirmation email. These grants
-- stop it from reading names and answers or setting a status by mistake. They do
-- not make a leaked secret key harmless: that key can also reset an organizer's
-- password and sign in as them.
grant insert (round_id, full_name, email, answers, privacy_accepted_at)
on public.applications to service_role;
grant select (id, round_id, email, confirmation_sent_at)
on public.applications to service_role;
grant update (confirmation_sent_at) on public.applications to service_role;

-- Access, step 2: row level security (RLS) decides which rows a role sees.
-- Without a matching policy that is none. It does not apply to service_role.
alter table public.application_rounds enable row level security;
alter table public.applications enable row level security;
alter table public.organizers enable row level security;

create policy "Users can see their own organizer entry"
on public.organizers for select
to authenticated
using (user_id = (select auth.uid()));

create policy "Visitors can see the open round"
on public.application_rounds for select
to anon
using (is_open and (closes_at is null or closes_at > now()));

create policy "Users can see the open round, organizers all rounds"
on public.application_rounds for select
to authenticated
using (
  (is_open and (closes_at is null or closes_at > now()))
  or exists (select 1 from public.organizers where user_id = (select auth.uid()))
);

create policy "Organizers can open and close rounds"
on public.application_rounds for update
to authenticated
using (exists (select 1 from public.organizers where user_id = (select auth.uid())))
with check (exists (select 1 from public.organizers where user_id = (select auth.uid())));

create policy "Organizers can read applications"
on public.applications for select
to authenticated
using (exists (select 1 from public.organizers where user_id = (select auth.uid())));

create policy "Organizers can accept and reject applications"
on public.applications for update
to authenticated
using (exists (select 1 from public.organizers where user_id = (select auth.uid())))
with check (exists (select 1 from public.organizers where user_id = (select auth.uid())));
