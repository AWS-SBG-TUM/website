# Apply form

People apply for the organizing team at `/apply`. This page explains how the form works, how to change it, and what is missing before it can go online.

**Status (December 2026):** it works on a local computer. Nothing is deployed, and no real email has been sent.

## How it works

```text
Browser: /apply
  asks Supabase whether a round is open      no -> "Applications are closed"
  shows the form and the bot check
        |
        v
Server: POST /api/applications
  1. Checks the answers                      wrong  -> 400
  2. Asks Cloudflare about the bot check     failed -> 403
  3. Checks that a round is open             closed -> 409
  4. Saves the application
  5. Sends the confirmation email
        |
        v
Browser: "Thank you! We received your application."
```

The browser checks the answers too, but only to help the applicant. The server's checks are the ones that count.

| File | What it does |
| --- | --- |
| `src/features/apply/questions.ts` | The list of questions |
| `src/features/apply/schema.ts` | Builds the validation from the list |
| `src/features/apply/ApplyForm.tsx` | Builds the form from the list |
| `src/routes/apply.tsx` | The page: loading, closed, error and thank-you messages |
| `src/features/apply/server/applications.ts` | The server steps above |
| `src/features/apply/server/index.ts` | Reads the settings and secrets. The only file that does |
| `src/features/apply/server/email.ts` | The text of the confirmation email |
| `src/supabase/migrations/` | The database tables and access rules |

### Rounds and applications

- Applications are open while one row in `application_rounds` has `is_open` switched on. `closes_at` is an optional deadline. Only one round can be switched on at a time, and a round past its deadline still counts, so switch it off before opening the next one.
- Each person can apply once per round. If the same email applies again, the first application stays and the applicant sees the normal thank-you message.
- Name and email have their own columns. All other answers are in one column, `answers`, stored by question id.
- `status` is `pending`, `accepted` or `rejected`.
- An empty `confirmation_sent_at` means no confirmation email was sent. There is no automatic retry.

### Who can do what

| | Visitor | Signed in, not an organizer | Organizer | Server |
| --- | --- | --- | --- | --- |
| See the open round | Yes | Yes | Yes | Yes |
| Open and close rounds | No | No | Yes | No |
| Read applications | No | No | Yes | Only id, round, email and confirmation time |
| Accept or reject | No | No | Yes | No |
| Add applications | No | No | No | Yes |

An organizer is a Supabase user whose id is in the `organizers` table. Removing the row removes the access immediately.

There is no page for organizers yet. Until there is one, use the Supabase dashboard: open a round in `application_rounds`, and read applications and set `status` in `applications`. **Anyone with access to that dashboard can read and change everything**, so invite only organizers.

## How to change a question

Edit `src/features/apply/questions.ts`. The form and the validation follow, and the database does not change.

```ts
{
  id: 'team',
  label: 'Which team interests you most?',
  type: 'choice',               // or 'shortText', 'longText'
  required: true,
  options: ['Events', 'Tech'],  // for text questions: maxLength: 150
},
```

- **Never rename or reuse an `id`** once people have answered. Old and new answers would get mixed up. Changing the label is fine.
- Change questions between rounds if you can. Someone who has the old form open may have to reload and lose their text.
- Run `npm test` afterwards. It fails if an id is used twice or if the answers could get too big for the database.

Name, email and the privacy checkbox are not in the list, because every application needs them. They are in `schema.ts` and `ApplyForm.tsx`.

## How to run it

You need Node 24, Docker and about 5 GB of free disk space.

1. `npm install`
2. `npm run supabase -- start` starts a local database with invented data.
3. Copy `.env.example` to `.env`. Run `npm run supabase -- status -o env` and fill in:

   | In `.env` | Value from the command |
   | --- | --- |
   | `VITE_SUPABASE_URL` and `SUPABASE_URL` | `API_URL` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | `PUBLISHABLE_KEY` |
   | `SUPABASE_SECRET_KEY` | `SECRET_KEY` |

   The Turnstile test keys are already there. Leave the Resend values empty.
4. Run `npm run dev:api` and, in a second terminal, `npm run dev`.
5. Open http://localhost:5173/apply. The local database is at http://127.0.0.1:54323.

Restart both commands after changing `.env`. `npm run supabase -- db reset` starts over with fresh data, and `npm run supabase -- stop` shuts the database down.

Always use `npm run supabase -- <command>`, not `npx supabase <command>`. The script points the CLI to `src/supabase/`. Without it, some commands create a second `supabase/` folder in the root of the repo.

## How to test it

| Command | Checks | In CI |
| --- | --- | --- |
| `npm run lint` | Code style and common mistakes | Yes |
| `npm run build` | Builds the site and checks all types, including `src/features/apply/server/` | Yes |
| `npm test` | Validation and server logic | Yes |
| `npm run test:db` | Who can read and change what. Needs the local database | **No** |

Run `npm run test:db` after every change in `src/supabase/`. Once a migration has run on the hosted database, never edit it. Add a new one with `npm run supabase -- migration new <name>`.

No automated test covers the form in a browser. After changing it, submit it empty, use only the keyboard, and check it at phone width.

## Secrets

`SUPABASE_SECRET_KEY`, `TURNSTILE_SECRET_KEY` and `RESEND_API_KEY` belong only in your local `.env` and in the hosting provider's settings. Never commit them, log them or give them a name that starts with `VITE_`.

The Supabase secret key is the most dangerous one. It cannot read the answers directly, but it can reset an organizer's password, and whoever does that can sign in and read everything. If it leaks:

1. Create a new key in Supabase, switch the server to it and delete the old one.
2. Reset the organizers' passwords and sign everyone out.

Removing the key from git is not enough.

## Where this differs from the audit

The audit is the plan this was built from (`plans/audit.md`).

| Audit | Built | Why |
| --- | --- | --- |
| A Netlify Function | Server logic that works with any provider | Hosting is not decided |
| One column per question | One `answers` column | Questions can change without a database change |
| No status | `pending`, `accepted`, `rejected` | Organizers need it |
| The server can read and change applications | It can only add them and record the email | Limits mistakes in the server code |
| Packages for Supabase, Turnstile and Resend | Plain `fetch` calls | Fewer dependencies |
| The form says that only the first application counts | It does not say so | Decided to leave it, see below |

## What is still open

### Must be done before launch

- [ ] **Hosting:**(Netlify for now) Add a small file that passes requests for `/api/applications` to `createHandler(process.env)` from `src/features/apply/server/index.ts`. Netlify also needs its own rule that sends all other paths to `index.html`.
- [ ] **Supabase:** create the hosted project with Postgres 17, the version used here. Turn off sign-ups there too, because `src/supabase/config.jsonc` was only used locally.
- [ ] **Turnstile:** create real keys. The test keys are public and stop no bots. The server only prints a warning if it uses one.
- [ ] **Email:** decide the text, the sender and where replies go. Verify the domain in Resend, which needs DNS access.
- [ ] **Questions:** the two in the list are placeholders.
- [ ] **Privacy:** write the notice and link it next to the checkbox, which has placeholder text. Decide how long applications are kept and who deletes them. Mention Cloudflare, Supabase and Resend. Ask whoever handles privacy whether a checkbox is the right approach.
- [ ] **Privacy version:** store which version of the notice someone accepted. Right now only the time is stored. This needs one new column, best added before the first real application.
- [ ] **Access:** decide who can open the hosting and Supabase accounts, and have them use two-factor login.
- [ ] **Rate limit:** limit requests per visitor at the hosting provider. Keep it generous, because many students share one university address.
- [ ] **GitHub:** check that secret scanning with push protection is on.

### Known and accepted for now

- **Applying with someone else's email:** this blocks the real owner of that address for the round. Their only hint is an unexpected confirmation email. An organizer can delete the wrong application in the dashboard, and the owner can then apply again. A full fix would be a confirmation link by email.
- **A leaked secret key can take over organizer accounts:** see [Secrets](#secrets). A more limited database login would be safer, but needs another dependency and more setup.
- **The organizer check is repeated in four database policies:** this is untidy but not a risk, because the tests catch a wrong policy. Move it into one function if more tables need it.
- **If Cloudflare is down, nobody can apply.** Letting people through would also let bots through.

### For later

- An organizer page with sign-in, the open/close switch and the accept/reject buttons. The database rules for it exist.
- Running `npm run test:db` in CI. It needs Docker and makes each run slower.

## Not verified

- Running on Netlify or Vercel, or with a hosted Supabase project
- Organizer sign-in on a hosted project. Locally, a test organizer could sign in and read applications
- Real Turnstile keys
- Real email delivery, spam filters, and Resend's protection against duplicates
- A real phone, Safari, Chrome or a screen reader. The form was tested in Firefox at phone width and with the keyboard
- The CI changes on GitHub

## Keywords used here

- **Migration:** a SQL file that changes the database structure. Everyone runs the same files in the same order.
- **Row level security (RLS):** database rules that decide which rows someone can see.
- **Publishable key and secret key:** the first is for the browser and can only do what the database rules allow. The second is for the server and skips RLS.
- **Turnstile:** Cloudflare's bot check. It gives the browser a single-use ticket, and the server asks Cloudflare whether it is real.
