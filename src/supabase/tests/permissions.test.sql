-- Who may read and change what. Run with: npm run test:db
-- Everything happens in one transaction that is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

-- Invented test data. Remove the seed data first, so it can not get in the way.
delete from public.applications;
delete from public.application_rounds;
delete from public.organizers;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000000a', 'organizer@example.com'),
  ('00000000-0000-4000-8000-00000000000b', 'member@example.com');
insert into public.organizers (user_id) values ('00000000-0000-4000-8000-00000000000a');

insert into public.application_rounds (id, name, is_open) values
  ('00000000-0000-4000-8000-000000000001', 'Closed', false),
  ('00000000-0000-4000-8000-000000000002', 'Open', true);
insert into public.applications (id, round_id, full_name, email, answers, privacy_accepted_at)
values (
  '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-000000000002',
  'Ada Example', 'ada@example.com', '{"motivation": "Test"}', now()
);

-- Error 42501 means "permission denied": the role has no grant.

-- Visitors ------------------------------------------------------------------
set local role anon;

select results_eq(
  'select name from public.application_rounds', array['Open'],
  'visitor sees only the open round'
);
select throws_ok(
  'update public.application_rounds set is_open = false', '42501', null,
  'visitor can not close a round'
);
select throws_ok(
  'select * from public.applications', '42501', null,
  'visitor can not read applications'
);
select throws_ok(
  $$insert into public.applications (round_id, full_name, email, answers, privacy_accepted_at)
    values ('00000000-0000-4000-8000-000000000002', 'X', 'x@example.com', '{}', now())$$,
  '42501', null,
  'visitor can not add an application directly'
);
select throws_ok(
  $$update public.applications set status = 'accepted'$$, '42501', null,
  'visitor can not change a status'
);
select throws_ok(
  'delete from public.applications', '42501', null,
  'visitor can not delete applications'
);
select throws_ok(
  'select * from public.organizers', '42501', null,
  'visitor can not see who is an organizer'
);

-- Signed in, but not an organizer --------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-8000-00000000000b", "role": "authenticated"}';

select results_eq(
  'select name from public.application_rounds', array['Open'],
  'non-organizer sees only the open round'
);
select is_empty(
  'update public.application_rounds set is_open = false returning id',
  'non-organizer can not close a round'
);
select is_empty(
  'select id from public.applications',
  'non-organizer sees no applications'
);
-- No "returning" here: it would also need read access, and so hide a mistake in
-- the update policy. Check the stored value as the database owner instead.
update public.applications set status = 'accepted';
reset role;
select results_eq(
  'select status from public.applications', array['pending'],
  'non-organizer can not change a status'
);
set local role authenticated;
select throws_ok(
  $$insert into public.applications (round_id, full_name, email, answers, privacy_accepted_at)
    values ('00000000-0000-4000-8000-000000000002', 'X', 'x@example.com', '{}', now())$$,
  '42501', null,
  'non-organizer can not add an application directly'
);
select throws_ok(
  'delete from public.applications', '42501', null,
  'non-organizer can not delete applications'
);
select is_empty(
  'select user_id from public.organizers',
  'non-organizer can not see who is an organizer'
);
select throws_ok(
  $$insert into public.organizers (user_id) values ('00000000-0000-4000-8000-00000000000b')$$,
  '42501', null,
  'non-organizer can not make themselves an organizer'
);

-- Organizers ------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-4000-8000-00000000000a", "role": "authenticated"}';

select results_eq(
  'select name from public.application_rounds order by name', array['Closed', 'Open'],
  'organizer sees all rounds'
);
select results_eq(
  'select full_name, answers, status from public.applications',
  $$values ('Ada Example', '{"motivation": "Test"}'::jsonb, 'pending')$$,
  'organizer can read applications, and new ones are pending'
);
select results_eq(
  $$update public.applications set status = 'accepted' returning status$$, array['accepted'],
  'organizer can accept an application'
);
select results_eq(
  $$update public.applications set status = 'rejected' returning status$$, array['rejected'],
  'organizer can reject an application'
);
select throws_ok(
  $$update public.applications set status = 'maybe'$$, '23514', null,
  'unknown statuses are refused'
);
select throws_ok(
  $$update public.applications set answers = '{}'$$, '42501', null,
  'organizer can not change answers'
);
select throws_ok(
  $$update public.applications set email = 'x@example.com'$$, '42501', null,
  'organizer can not change an email'
);
select throws_ok(
  'delete from public.applications', '42501', null,
  'organizer can not delete applications'
);
select throws_ok(
  $$insert into public.organizers (user_id) values ('00000000-0000-4000-8000-00000000000b')$$,
  '42501', null,
  'organizer can not add other organizers'
);
select throws_ok(
  $$update public.application_rounds set name = 'X'$$, '42501', null,
  'organizer can not rename a round'
);
select results_eq(
  'update public.application_rounds set is_open = false where is_open returning name',
  array['Open'],
  'organizer can close a round'
);
select results_eq(
  $$update public.application_rounds set is_open = true, closes_at = now() - interval '1 minute'
    where name = 'Open' returning name$$,
  array['Open'],
  'organizer can open a round and set a deadline'
);

-- The deadline that was just set has passed -------------------------------------
set local role anon;
select is_empty(
  'select id from public.application_rounds',
  'visitor does not see a round after its deadline'
);

-- Removing an organizer works at once, with the same sign-in ----------------------
reset role;
delete from public.organizers;
set local role authenticated;
select is_empty(
  'select id from public.applications',
  'removed organizer sees no applications'
);
update public.applications set status = 'accepted';
reset role;
select results_eq(
  'select status from public.applications', array['rejected'],
  'removed organizer can not change a status'
);

-- Our server, with the secret key ---------------------------------------------------
set local role service_role;

select lives_ok(
  $$insert into public.applications (round_id, full_name, email, answers, privacy_accepted_at)
    values ('00000000-0000-4000-8000-000000000002', 'Ben', 'ben@example.com', '{}', now())$$,
  'server can add an application'
);
select lives_ok(
  $$update public.applications set confirmation_sent_at = now() where email = 'ben@example.com'$$,
  'server can record the confirmation email'
);
select throws_ok(
  'select answers from public.applications', '42501', null,
  'server can not read answers'
);
select throws_ok(
  $$update public.applications set status = 'accepted'$$, '42501', null,
  'server can not change a status'
);
select throws_ok(
  $$insert into public.organizers (user_id) values ('00000000-0000-4000-8000-00000000000b')$$,
  '42501', null,
  'server can not add organizers'
);

-- Data rules ---------------------------------------------------------------------------
select throws_ok(
  $$insert into public.applications (round_id, full_name, email, answers, privacy_accepted_at)
    values ('00000000-0000-4000-8000-000000000002', 'Ben', 'ben@example.com', '{}', now())$$,
  '23505', null,
  'a second application with the same email in one round is refused'
);
select throws_ok(
  $$insert into public.applications (round_id, full_name, email, answers, privacy_accepted_at)
    values ('00000000-0000-4000-8000-000000000002', '   ', 'x@example.com', '{}', now())$$,
  '23514', null,
  'a name made only of spaces is refused'
);
select throws_ok(
  $$insert into public.applications (round_id, full_name, email, answers, privacy_accepted_at)
    values ('00000000-0000-4000-8000-000000000002', 'X', 'no-at-sign', '{}', now())$$,
  '23514', null,
  'an email without @ is refused'
);
select throws_ok(
  $$insert into public.applications (round_id, full_name, email, answers, privacy_accepted_at)
    values ('00000000-0000-4000-8000-000000000002', 'X', 'x@example.com', '[]', now())$$,
  '23514', null,
  'answers that are not an object are refused'
);
select throws_ok(
  $$insert into public.applications (round_id, full_name, email, answers, privacy_accepted_at)
    values ('00000000-0000-4000-8000-000000000002', 'X', 'x@example.com',
      jsonb_build_object('a', repeat('a', 32768)), now())$$,
  '23514', null,
  'answers over 32 kB are refused'
);

select * from finish();
rollback;
