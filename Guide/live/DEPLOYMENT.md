# Deployment Guide — Digifunzi Curriculum

## Overview

Two independent environments, same codebase, **separate databases** — see
"Two environments" below before deploying to either.

| Environment | Part | Technology | URL |
|---|---|---|---|
| **Dev** | Frontend | React 19 + Vite | https://curriculum.digifunzi.com |
| **Dev** | Backend | Node.js + Express | https://nodeapp.digifunzi.com |
| **Live** | Frontend | React 19 + Vite | https://dcf.digifunzi.com |
| **Live** | Backend | Node.js + Express | https://dcf-api.digifunzi.com |

---

## Two environments — Dev vs. Live

**Dev** (`curriculum.digifunzi.com` / `nodeapp.digifunzi.com`) is where new
work gets tested before it's trusted. **Live** (`dcf.digifunzi.com` /
`dcf-api.digifunzi.com`) is what real users see. They are **two completely
separate stacks** — separate cPanel Node.js app, separate MySQL database,
separate `uploads/` folder, separate secrets (`JWT_SECRET`, `ADMIN_PASSWORD`).
Nothing is shared between them on purpose: a bug, a bad migration, or test
data created while developing against Dev must never be able to reach Live.

Everything in the rest of this guide (migrations, env vars, the deploy steps)
applies identically to either environment — just point it at the right
subdomain pair and database. The one genuinely different step is the
**frontend build**, because `VITE_API_URL` gets baked into the JS bundle at
build time, so Dev and Live need two separate builds:

```bash
cd client
npm run build          # Dev build — reads .env.production, bakes in https://nodeapp.digifunzi.com
npm run build:live     # Live build — reads .env.live, bakes in https://dcf-api.digifunzi.com
```

Each writes to the same `client/dist/` — **build and package one environment
completely (zip it, move the zip aside) before building the other**, or the
second build's `dist/` overwrites the first's before you've packaged it.

### One-time setup for Live (cPanel side — manual, not scriptable from here)

1. **Create two new domains** (cPanel → **Domains** → **Create A New Domain**):
   `dcf.digifunzi.com` and `dcf-api.digifunzi.com`. Same tool/page that shows
   `curriculum.digifunzi.com` and `nodeapp.digifunzi.com` today — accept the
   default Document Root cPanel suggests for each.
2. **Create a new MySQL database + user** (cPanel → MySQL Databases) — a
   second one, fully separate from Dev's. Same one-time steps as "Backend
   Deployment" → "One-time: create the MySQL database" below, just don't
   reuse the existing database/user. Note the new (cPanel-prefixed)
   `DB_NAME`/`DB_USER`/`DB_PASSWORD`.
3. **Create a second cPanel Node.js App**, application root e.g.
   `dcf-api.digifunzi` (parallel to the existing `curriculum.digifunzi` root),
   Application URL `dcf-api.digifunzi.com`, startup file `src/server.js` —
   same settings as the "cPanel Node.js App Settings" table below, just a
   different app instance so Dev and Live run as genuinely separate Node
   processes (not one process serving both).
4. **Set Live's own environment variables** in that new app's panel — same
   variable names as the table below, but with Live's own values:
   - `CLIENT_URL=https://dcf.digifunzi.com`
   - `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASSWORD`/`DB_NAME` — the **new**
     database from step 2, never Dev's
   - `JWT_SECRET` — generate a **new, different** long random string; never
     reuse Dev's (a compromised dev secret would otherwise also compromise
     live sessions)
   - `ADMIN_EMAIL`/`ADMIN_PASSWORD` — Live's own first-admin login, not Dev's
   - `PUBLIC_SITE_URL`/`API_PUBLIC_URL`/`SMTP_*`/`MAIL_*` — same meaning as
     Dev, set independently if/when Live needs them (e.g. `API_PUBLIC_URL=https://dcf-api.digifunzi.com`)
5. **Deploy backend to the new app** — same "Steps to Deploy / Re-deploy
   Backend" below, targeting the `dcf-api.digifunzi` app root instead of
   `curriculum.digifunzi`. The automatic startup migration runs against
   Live's fresh database on first Restart — Live starts with an empty schema
   that gets built from scratch, same as Dev's very first deploy did.
6. **Deploy frontend to the new subdomain** — same "Steps to Deploy /
   Re-deploy Frontend" below, but build with `npm run build:live` (not
   `npm run build`) and upload to the `dcf.digifunzi.com` document root
   instead of `curriculum.digifunzi.com`'s.
7. **Test** — visit `https://dcf-api.digifunzi.com` (expect
   `{ "message": "API is running" }`), then log into
   `https://dcf.digifunzi.com` with Live's own `ADMIN_EMAIL`/`ADMIN_PASSWORD`.

### Re-deploying after this, per environment

Every future code change gets deployed to **both** environments, but as two
separate deploy passes — Dev first (to verify), then Live once confirmed:

```bash
# Dev
cd client && npm run build && cd ..
# package + upload to curriculum.digifunzi.com / nodeapp.digifunzi.com, as below

# Live — once Dev is confirmed working
cd client && npm run build:live && cd ..
# package + upload to dcf.digifunzi.com / dcf-api.digifunzi.com, as below
```

The backend zip (`backend-deploy.zip`) is **identical for both** — it's the
same code either way, only the `.env` on each cPanel Node app differs. Only
the frontend needs a second, separately-built zip.

---

## Before every redeploy: back up the database

Every release starts here, even when its notes say "no migration": take a full backup of the Live database (the `DB_NAME` of https://dcf-api.digifunzi.com) and keep it
in **`Guide/live/backup/`** on this computer. If an upload goes wrong, that file puts the data back exactly as it was.

1. cPanel → **phpMyAdmin** → pick the database on the left.
2. **Export** → Export method **Custom** → Format **SQL** → Output: **Save output to a file**, Compression
   **gzipped** → leave every table ticked → **Export** (structure and data).
3. Save the file as `live-YYYY-MM-DD-before-<release>.sql.gz` (for example
   `live-2026-11-12-before-event-tickets.sql.gz`) into `Guide/live/backup/`.
4. Check it isn't tiny: a backup of a database in use is several MB. Open the folder and look at the size.
5. Only then upload the backend.

(cPanel → **Backup** → "Download a MySQL Database Backup" gives the same file in one click, where the host
offers it.)

The backup folders are ignored by git (`Guide/.gitignore`): a backup holds every learner's and parent's
details and password hashes, so it must never go to GitHub with the bundles. Keep the last few and delete
older ones; copy one somewhere safe off this computer (an encrypted drive) now and then.

**To restore** (only if a release broke the data): phpMyAdmin → the database → **Import** → choose the
`.sql.gz` → Go. It replaces the tables with the backup's — anything entered after the backup is lost, so stop
the app first (cPanel → Setup Node.js App → Stop) and tell people.

---

## Uploading the backend: upload → stop → extract → start

Every backend release, in this order (cPanel → **Setup Node.js App** for the API):

1. **Upload** `backend-deploy.zip` into the app's folder — don't extract it yet; the API keeps working while it uploads.
2. **Stop App.**
3. **Extract** `backend-deploy.zip` over the old files. Keep `.env`, `uploads/` (with its hidden `.expenses` and `.connect`
   folders) and `node_modules` (a link to cPanel's Node environment — never delete it).
4. **Run NPM Install** — only when the release says it adds a package (never while the app runs: it fails "without a diagnostic").
5. **Start App** — new migrations run now.
6. **Check** `https://<api-address>/health` shows `{"status":"ok"}` and run the release's migration check queries. If it won't
   start, `stderr.log` in the app's folder says why.

Why this order: a running app loads some files only when first needed, so extracting under it can mix old and new code for a
request (or a fresh copy can start from half-replaced files); stopping first avoids that, and uploading before stopping keeps the
API down only for the extract and start (about a minute). A plain **Restart** without stopping is only for an environment-variable
change. A portal- or website-only release needs no restart at all.

---

## This release (2 Dec 2026) — Profit & loss, admins made from existing users, timetable start-date fix

**Backend and portal** from `curriculum` (branch `modules`) at `d160ee11`. The website zip is unchanged (the 26 Nov one).
**Four new migrations, no new npm package, no new environment variable, no new cron job** (regular costs and budget alerts run
inside the hourly `billing:process` you already have). If the 1 Dec release below isn't up yet, these files include it (its four
migrations run too) — upload only this one.

### Before you upload: tell the team

- **Finance → Profit & loss** (new): money in against every cost — teaching pay, mentor pay, partner hubs' share, affiliate
  commissions, expense claims and costs paid directly — for the organisation, each programme, each hub and each record (a bootcamp
  run, a hub, a family). Two views: **when owed** (invoices when issued, costs when approved) and **when paid** (money that moved).
  Admins see it straight away; staff only once their role has **Profit & loss** ticked.
- **Invoices** have **What is this invoice for?** — left empty, an invoice still counts under the hub it's billed to, a sign-up under
  its bootcamp run, and so on.
- **Costs paid directly** (Profit & loss → Costs): rent, salaries, venue hire — money the organisation pays itself. **Regular costs**
  add themselves on their dates; a first date in the past adds the costs since then at once.
- **Budgets** (Profit & loss → Budgets): what a programme's records usually cost, a budget per record, planned against actual. Admins
  get a bell when a record goes over by 10% (Settings).
- **Settings → People & sharing → Admins** now lists every admin, can make a **staff member, educator or supervisor** an admin (they
  keep their login; educator stays, staff and supervisor end) and can **take admin rights away** (they go back to what they were).
  Don't use **Move to Another Admin** — it files a record under one admin's own account, where the rest of the organisation can't see it.
- **Timetable Planner:** adding a lesson to a class whose course start date is before the class's run is no longer refused when the
  lesson itself starts inside the run.

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend** — `backend-deploy.zip` (872 files, 215 migrations — four new), in the standing order (above): **upload → Stop App →
   Extract → Start App** (no new package, so no NPM install). Keep `uploads/` with its hidden `.expenses` (now also the proof of costs
   paid directly) and `.connect` folders. The migrations run on start:
   - `20261202090000` invoice links — `billing_invoices.linkType` / `linkId` / `linkLabel`
   - `20261202120000` Profit & loss costs — `org_costs`, `org_cost_files`, `org_cost_schedules`, `pnl_settings`
   - `20261202150000` budgets — `pnl_cost_templates`, `pnl_budgets`, `pnl_settings.budgetAlertPercent`
   - `20261202170000` admins from existing users — `users.adminPromotion`

   Check: `SELECT name FROM knex_migrations WHERE name LIKE '20261202%';` (four rows), `SHOW TABLES LIKE 'org_cost%';` (3 rows),
   `SHOW TABLES LIKE 'pnl_%';` (3 rows) and `SHOW COLUMNS FROM users LIKE 'adminPromotion';` (1 row). If any is short: Run JS
   script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-BZlxLpBx.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/` folder
   and `index.html`, upload both and Extract `assets.zip`. Leave the `.htaccess` as it is (the 17 Nov morning's).
3. **Website** — nothing new.

### Then, in the portal

1. Settings → People & sharing → **Roles & access**: tick **Profit & loss** on the staff roles that should see it (View; Create /
   Edit / Delete for whoever records costs and budgets).
2. Profit & loss → **Settings**: where each expense category counts (e.g. Transport → Schools & hubs), how overheads are shared
   (optional), the over-budget warning (10% by default).
3. Profit & loss → **Costs** → **Add a regular cost** for rent, salaries and the like.
4. Profit & loss → **Budgets**: a template for each programme you want to budget.

### What changed

**Profit & loss** (`/profit-loss`) — tabs in three groups: Results (Overview with a one-line summary, Needs a look and a setup
checklist; By programme; By hub; Trends), Plan & record (Budgets; Costs paid directly) and Tidy up (Not linked, grouped by how to fix
each; Settings). Every figure opens the invoices, claims and costs behind it; a spreadsheet of any view. A profit card on the hub,
bootcamp, Home Learning family, competition and event pages. Nothing is stored: figures are worked out from the records and can be up
to a minute behind a change made elsewhere.

**Admins** — the list (you, founding admin, also educator, made admin by / was, last sign-in); Add admin → Someone already here or
Someone new; Take away admin rights (never yourself, the founding admin or the last admin). A supervisor still looking after educators
is held back until they're handed to another supervisor.

**Timetable Planner** — only a date chosen in the step is held to the class's run: a new start date, or the day a lesson on a running
course starts from.

### Verify

1. Finance → **Profit & loss** opens on Overview with this month's figures.
2. An invoice page shows **What is this invoice for?**
3. Settings → People & sharing → **Admins** lists your admins; **Add admin** → Someone already here lists staff and educators.
4. A learning hub's page shows the **Profit & loss** card.
5. Timetable Planner → Add a lesson on a bootcamp class whose course started earlier saves.

---

## This release (1 Dec 2026) — QA, parent and hub check-ins as work pages, automatic parent check-ins, expense payment history, Up next journey, dashboard and analytics fixes

**Backend and portal** from `curriculum` (branch `modules`) at `042f982c`. The website zip is unchanged (the 26 Nov one).
**Four new migrations, no new npm package, no new environment variable, no new cron job** (automatic parent check-ins run inside
the hourly `checkins:process` you already have). If the 27 Nov release below isn't up yet, these files include it (its six migrations
run too) — upload only this one.

### Before you upload: tell the team

- **Quality assurance, Parent–Mentor Check-ins and Hub Check-ins open on a To do tab**: what needs doing now (reviews / reports to
  write, overdue, waiting on someone, educators or hubs with nothing planned), each row with its action. A **Remind** button nudges
  the person once a day; a **Calendar** tab shows the month. QA's Schedules tab moved into Educators → Regular visits.
- **Automatic parent check-ins** (Parent–Mentor Check-ins → **Automatic**): a rule per course says when (a chosen session, halfway or
  the last) and how (days, hours, online link or place). Either each class's round is set up two weeks before it reaches that session,
  or each learner's family gets a time once their report for that session is out. Rounds are **published straight away** (families are
  told), so set rules up carefully; nothing is made until a rule exists.
- **Parent check-ins** can be **rebooked** when missed or not written up; "Report due" now reads "Report overdue".
- **Expenses:** a claim can be paid in several transfers, each recorded (payment history on the claim).
- **Parents no longer see Hub check-ins** (the parent portal's link and pop-up are gone; parents aren't offered as hub check-in
  participants).
- Learner profile: **Up next** shows where the learner is on their pathway → course → module.
- Dashboard and Reports & Analytics now agree on learner and hub counts (TOT trainees and the Home Learning holder left out).

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend** — `backend-deploy.zip` (855 files, 211 migrations — four new), in the standing order (above): **upload → Stop App →
   Extract → Start App** (no new package, so no NPM install). Keep `uploads/` with its hidden `.expenses` and `.connect` folders. The
   migrations run on start:
   - `20261201100000` expense payments — `expense_payments` (one row per transfer; existing paid claims copied in)
   - `20261201150000` QA reminders — `qa_visits.reviewerRemindedAt`, `mentor_checkin_meetings` reminder columns
   - `20261201160000` hub check-in reminders — `checkin_sessions.leadsRemindedAt`, `checkin_tasks.nudgedAt`
   - `20261201170000` automatic parent check-ins — `mentor_checkin_rules`, `mentor_checkin_rule_targets`,
     `mentor_checkin_rounds.ruleId`

   Check: `SELECT name FROM knex_migrations WHERE name LIKE '20261201%';` (four rows), `SHOW TABLES LIKE 'mentor_checkin_rule%';`
   (2 rows), `SHOW TABLES LIKE 'expense_payments';` (1 row) and `SHOW COLUMNS FROM checkin_tasks LIKE 'nudgedAt';` (1 row). If any is
   short: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-DVIdUz8T.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/` folder
   and `index.html`, upload both and Extract `assets.zip`. Leave the `.htaccess` as it is (the 17 Nov morning's).
3. **Website** — nothing new.

### Then, in the portal

1. Optional: Parent–Mentor Check-ins → **Automatic** → **New rule** for a course you want check-ins on (then **Run now**).
2. Settings → Emails: the new reminder types (QA review, check-in report, task, parent check-in) are on; "Automatic check-ins set
   up" is bell-only by default.

### What changed

**Work pages** — QA, Parent–Mentor and Hub Check-ins share one layout: figures that open the list behind them, To do, Calendar, the
same state words and colours (Upcoming · Today · Overdue · With the parent · Done · Missed · Cancelled), reminders once a day. QA's
Educators tab is a table (last report, average, trend, next visit, regular visits) where several can be picked to plan visits or set
regular visits at once. A QA review folds its sections, with a sticky Send bar; a parent check-in page shows how the child is doing in
the class beside the report; a hub check-in shows the hub today and open tasks from earlier check-ins.

**Automatic parent check-ins** — rules by class timetable or by each learner's session report; never twice for the same class or
family; a round made by hand or another rule recently is skipped; problems (no parent login, no free times, no link) are listed on the
Automatic tab and admins are told once.

**Expenses** — payment history (several transfers per claim). **TOT learners** — training-only educators stay in Learners → TOT
learners, out of educator lists.

**Learner profile** — Up next is a journey: the pathway, its courses, the current course's modules, each with how far along it is.

**Dashboard / Reports & Analytics** — attendance shows on the 1st of the month, single-point trends are drawn, learner and hub counts
match across Dashboard, Overview and Hubs; the hub login's check-ins pop-up works.

### Verify

1. Quality assurance, Parent–Mentor Check-ins and Hub Check-ins each open on **To do**.
2. Parent–Mentor Check-ins → **Automatic** opens; **New rule** lists a course's sessions.
3. An expense claim marked paid shows its payment history.
4. A learner profile shows **Up next** with pathway → course → module.
5. Dashboard's Active learners equals Reports & Analytics → Overview's.

---

## This release (27 Nov 2026) — Learner follow-up cases, Connect announcements and everyone on Connect, prospect statuses, expenses linked to records, family credits for mentor sessions

**Backend and portal** from `curriculum` (branch `modules`) at `28ad34a2`. The website zip is unchanged (the 26 Nov one).
**Six new migrations, no new npm package, no new environment variable, no new cron job** (the new daily work runs inside the
hourly `checkins:process` you already have). If the 26 Nov release below isn't up yet, these files include it (its two migrations run
too, and the 24 Nov one's if that isn't up either) — upload only this one, then the 26 Nov website zip.

### Before you upload: tell the team

- **Digifunzi Connect is on for every learner** with their own login at a hub — no parent's switch any more and no age limit on
  messages. Parents see everything their child posts, comments and writes in chats (Parent portal → the child → Connect). Parents'
  consent for this now has to come from your enrolment terms (Kenya Data Protection Act) — check they say so.
- **Connect → Announcements** (the **New announcement** button on the Connect page): the team posts to educators, parents, learners,
  hubs, supervisors, staff or affiliates, narrowed by hub and class, with reactions, comments, "I've read this", scheduling, pinning,
  an Important pop-up at sign-in and optional email. Everyone gets an **Announcements** page in their portal.
- **Learner follow-ups are now cases.** Once a day each workspace's learners are checked (low scores, attendance, missed work, not
  signing in, absent several times in a row, stuck on a skill, parents not opening reports); each reason opens a case owned by the
  class's educator, due in 3 days, re-checked every two weeks. **The first check opens many cases at once** and each educator gets
  one notice for theirs: tell educators before, and where to find them (Teacher portal → **Follow-ups**; admins: Reports & Analytics →
  Summary → **Follow-ups**; the learner page's Follow-ups tab).
- **Affiliates → Prospects:** a family the team registers belongs to the team (no affiliate earns from it); every prospect has a
  status (Contacted, Couldn't reach, Interested, Visit booked…) with its history; details can be corrected. **Move** and **Release**
  are gone.
- **Expenses:** each line can say what it was for (a Home Learning family, class, hub, mentor session, bootcamp, event, QA visit…).
  Optional rule in Expenses → Settings (off). Records' pages show an **Expenses** card; Expenses → **What it was for** adds it up.
- **Family credits:** parents buy mentor credits (1 credit = KSh 1) under **Mentor credits** in their portal, and their children book a
  mentor themselves from **Mentor sessions** in their own login. It only matters once mentor bookings are switched on (Settings →
  Educator Pay → Mentor bookings, where **Family credits** can be switched off too).
- Timetable: an ended bootcamp run's lessons no longer clash with the next run's.

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend** — `backend-deploy.zip` (850 files, 207 migrations — six new), in the standing order (above): **upload → Stop App →
   Extract → Start App** (no new package, so no NPM install). Keep `uploads/` with its hidden `.expenses` and `.connect` folders. The
   migrations run on start:
   - `20261127100000` prospect statuses — `affiliate_prospects.affiliateId` may be empty; `stage`, `stageAt`, `stageBy`, `stageHistory`
   - `20261127120000` Connect announcements — four `connect_announcement…` tables
   - `20261127130000` everyone on Connect — every learner with their own login at a hub becomes a member (no table change)
   - `20261127140000` follow-up cases — `learner_followup_cases`, `learner_followup_runs`, `learner_followups.caseId`
   - `20261127160000` expense links — `expense_items.linkType` / `linkId` / `linkLabel`, `expense_settings.requireLink`
   - `20261127170000` family credits — `family_credit_wallets`, `family_credit_entries`, `mentor_bookings.creditsUsed` /
     `bookedByRole`, invoice type `credits`

   Check: `SELECT name FROM knex_migrations WHERE name LIKE '20261127%';` (seven rows, with 26 Nov's `20261127090000`),
   `SHOW TABLES LIKE 'connect_announcement%';` (4 rows), `SHOW TABLES LIKE 'learner_followup_%';` (2 rows),
   `SHOW TABLES LIKE 'family_credit%';` (2 rows) and `SHOW COLUMNS FROM expense_items LIKE 'link%';` (3 rows). If any is short: Run
   JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-5K_Fj84C.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/` folder
   and `index.html`, upload both and Extract `assets.zip`. Leave the `.htaccess` as it is (the 17 Nov morning's).
3. **Website** — nothing new. If the 26 Nov website zip isn't up yet, upload it after this backend (see below).

### Then, in the portal

1. Optional: **Settings → Educator Pay → Mentor bookings → Family credits** — the least a parent can buy and the amounts offered
   (all on by default).
2. Optional: **Expenses → Settings → Every expense must say what it was for**.
3. Optional: **Connect → Announcements → New announcement** to tell parents and educators what's new.

### What changed

**Follow-up cases** — a case per learner per reason, an owner (the class's educator, else the admins), a ready message to the parent
for each reason, Contacted / Plan agreed / Tell the educators / Book a parent check-in / Close / Escalate, notes and history; a two-week
re-check closes it as "Back on track" when the reason has gone. Overdue cases show in Overview's Needs your attention.

**Connect** — announcements to groups across the system (one comment thread per group: parents never see children's comments); every
learner on Connect; parents read their child's posts, comments and chats in full.

**Affiliates** — team-owned prospects, prospect statuses, editing a prospect's details; Move / Release removed.

**Expenses** — a **Linked to** picker on each line (educators only see their own records), a chip on each line of a claim, an
**Expenses** card on the record's page and the **What it was for** report with a spreadsheet.

**Family credits** — the parent's **Mentor credits** page (buy, balance, history, per child: can book on/off and a monthly limit); a
child's **Mentor sessions** (book with credits only, never sees money); "Pay with credits" on the parent's booking page; credits
return when a booking is cancelled or released; staff see and adjust wallets in Mentor Bookings → **Credits**. Paying with credits
isn't counted again in Reports' money in.

### Verify

1. Reports & Analytics → Summary → **Follow-ups** opens (cases appear within the hour, after `checkins:process`).
2. Connect → **Announcements** opens; **New announcement** shows the group counts.
3. Affiliates → Prospects shows a **Status** column.
4. A new expense claim: each line has **Linked to**; Expenses → **What it was for** opens.
5. Mentor Bookings → **Credits** opens; a parent login shows **Mentor credits** in its sidebar.

---

## This release (26 Nov 2026) — Returning learners for another bootcamp run, affiliate monthly targets, town pages on the website

**Backend and portal** from `curriculum` (branch `modules`) at `605636fa`. **Website** from `curriculum-web` (branch `new`) at `a341f88`.
**Two new migrations, no new npm package, no new environment variable, no new cron job.** If the 24 Nov release below isn't up yet,
these files include it (its four migrations run too) — upload only this one.

### Before you upload: tell the team

- **Bootcamps run again** — a hub holds one place per learner, so a learner coming back for the next run of the same bootcamp is
  **moved** into the new run's class, never added again. On the new run's page: **Bring back learners** (tick learners from earlier
  runs, choose the hub and class, optionally raise the invoice and tell the parents). A returning cohort added to the curriculum after
  the hub was added gets its class with **Add missing classes** on the hub. Finish the old run's marking, reports and certificates in
  the old class — moved learners stay there under **Moved on** for that.
- **Classes from an ended run** show a grey **Run ended** badge and a banner; running runs show **Running now**, later ones
  **Upcoming** — on class lists, class pages and the educator's dashboard (ended runs last).
- **Affiliates** — monthly targets (money the families they brought in paid, and paying families). Off until set in Affiliates →
  Settings.

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend** — `backend-deploy.zip` (833 files, 201 migrations — two new), in the standing order (above): **upload → Stop App →
   Extract → Start App** (no new package, so no NPM install). The migrations run on start:
   - `20261125090000` affiliate targets — `affiliates.targets` and the new `affiliate_target_results` table
   - `20261127090000` class names — the classes of a bootcamp that already has a second run take their run's date
     ("Starters · Robotics Bootcamp" → "Starters · Robotics Bootcamp · 3 Aug 2026"), as the next run's already do. Names someone
     changed by hand are left alone; no table changes.

   Check: `SHOW COLUMNS FROM affiliates LIKE 'targets';`, `SHOW TABLES LIKE 'affiliate_target_results';` and
   `SELECT name FROM knex_migrations WHERE name LIKE '2026112%';` (the two above). If any is missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-CcENR8Vg.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/` folder
   and `index.html`, upload both and Extract `assets.zip`. Leave the `.htaccess` as it is (the 17 Nov morning's).
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index-Dx9UVgGp.js`, 29 pages), after the backend. Unzip over the old files. The
   footer's **Where we teach** and the town pages (`/locations`) need this backend. They work straight away, but were built before the
   API had them, so they aren't pre-rendered or in the sitemap yet: once the backend is up, ask for a website rebuild and upload that
   zip too (better for search).

### Then, in the portal

1. **For the next run of a bootcamp:** the curriculum's **Structure** step → add a cohort for returning learners with the follow-on
   course (skip if it has one) → the new run's page → **Add missing classes** on its hub → **Bring back learners** → **Timetable →
   Weekly plan**: give each new class its educator and lessons.
2. Optional: **Affiliates → Settings → Monthly targets** (money and families; 0 = no target), and per affiliate under Edit.

### What changed

**Returning learners** — enrolling someone at a hub they're already at now moves them into the class picked (learner page → Learning
Hubs → "Enroll at hub…", where held hubs say "already here · change class"; the hub's **Add an existing learner** says "Already here"
and offers **Move to this class**). Before, it silently did nothing. A learner who once left a hub can be enrolled there again. Every
move is on the learner's History, places them on the bootcamp's pathway and tells the parent. **Bring back learners** (bootcamp page)
does it for many at once, each with its own result. **Moved on**: learners moved to the next run stay on the old run's class for its
marking roster, report pages and certificate generation (tagged "Moved on"), never on its attendance or for new work. **Run badges**
on classes everywhere a class is shown, and an ended-run banner on its page.

**Affiliates → Targets** — a monthly target per affiliate (and for a manager's team): money in and paying families, met / on track /
behind, a Targets tab, "This month" on the list and **Your target** on Refer & earn. Tracking only (no bonus).

**Website** — town pages (**Where we teach**: each town's hubs, bootcamps and pathways), shorter page titles and fuller descriptions
for search, lighter images (WebP), and no long dashes in the wording.

### Verify

1. A bootcamp run that hasn't ended, with a hub: **Bring back learners** opens and lists the earlier runs' learners; the hub card
   lists its classes (and **Add missing classes** when a cohort is missing).
2. Classes list: a class from an ended run shows **Run ended · dates**; its page shows the banner (and **Moved on** once someone moved).
3. A learner page → Learning Hubs → **Enroll at hub…**: their own hub reads "already here · change class".
4. **Affiliates → Targets** opens.
5. Website: footer **Where we teach** → the towns list.

---

## This release (24 Nov 2026) — Digifunzi Connect, Timetable Planner and My Availability, Book a mentor redesigned, prospect follow-up

**Backend and portal** from `curriculum` (branch `modules`) at `dd0c4c91`. The website zips are unchanged. **Four new migrations, no new npm
package, no new environment variable, no new cron job** (the hourly `checkins:process` now also checks timetable clashes with mentor
sessions — nothing to change). If the 21 Nov release below isn't up yet, these files include it.

### Before you upload: tell the team

- **Timetable** — the admin's **Timetable** (Teaching & learning) and the hub's Timetable are now the **Timetable Planner**: a weekly plan by
  class, educator or room, a Today board and a calendar; a lesson is set up in one step with a live clash check. Changing a lesson that
  has already run applies **from a date** (tomorrow by default) — past sessions, educator hours and claims stay as they were. Families and
  educators are told about live changes. Classes can now run at weekends.
- **Educators** — **My Availability** has its own menu item: the hours they offer families for mentor sessions, drawn over their classes.
  Availability never blocks a class any more; if a class lands on a paid mentor session, the family is asked to pick a new time (or gets a
  full refund).
- **Parents** — **Digifunzi Connect** (the learners' community) is **off for every child** until a parent switches it on: Parent portal →
  the child → **Connect** tab (a child needs their own login first). Nothing changes for anyone until then.

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend** — `backend-deploy.zip` (827 files, 199 migrations — four new), in the standing order (above): **upload → Stop App →
   Extract → Start App** (no new package, so no NPM install). The migrations run on start:
   - `20261123090000` mentor-session clashes — `mentor_bookings.clashAt`, `clashReason`
   - `20261123120000` Timetable Planner — `timetable_slots.dayOfWeek` gains Saturday and Sunday, `timetable_slots.validFrom`, the new
     `timetable_slot_versions` table (a lesson's earlier versions)
   - `20261124090000` Digifunzi Connect — 23 new `connect_*` tables (members, communities, posts, comments, reactions, files,
     connections, blocks, conversations, messages, projects, challenges, badges, reports, moderation log, settings)
   - `20261124150000` prospect follow-up — the new `affiliate_prospect_notes` table and `affiliate_prospects.followUpOn`

   Check: `SHOW COLUMNS FROM mentor_bookings LIKE 'clashAt';`, `SHOW TABLES LIKE 'timetable_slot_versions';`,
   `SHOW TABLES LIKE 'connect%';` (**23 rows**) and `SHOW TABLES LIKE 'affiliate_prospect_notes';`. If any is missing: Run JS
   script → `db:migrate`.

   **Keep `uploads/` as always.** Connect keeps learners' pictures and project files in a hidden `uploads/.connect/` folder (made on
   start, like `uploads/.expenses/`); they are never served from `/uploads` — only through signed links from the API.
2. **Portal** — `index.html` + `assets.zip` (entry `index-DOFUmXSb.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/` folder
   and `index.html`, upload both and Extract `assets.zip`. Leave the `.htaccess` as it is (the 17 Nov morning's).

### Then, in the portal

1. **Digifunzi Connect → Settings** (admin, Quality & insights): look through the safety settings (one-to-one messages from age 13
   between connected learners, files in messages only in project team chats, posts go up without approval — checking can be switched
   on there), and tick the **educators who moderate**. Seven starter communities (Python Developers, Robotics Enthusiasts…) are made
   the first time Connect is opened.
2. **Settings → Roles & access** — staff who should moderate Connect need the new **Digifunzi Connect (moderation)** permission
   (View = see; Create / Edit = take down, decide reports, pause posting, run communities and challenges, Settings).
3. Optional: post a welcome **announcement** (Connect → Posts, or as a moderator in the feed) and open a first **challenge**.

### What changed

**Digifunzi Connect** — a community for learners that stays theirs after a class or bootcamp ends. A child's own login gets a
**Connect** item: Discover, Community Feed (posts with pictures, learning links, projects and achievements; reactions, comments,
replies, sharing), Communities (join, post, moderators), Messages, Projects (teams across classes and bootcamps, invitations, roles,
milestones, updates with files, a team chat, a showcase), Challenges (individual or team entries, awards, badges), People
(connections, blocking, muting) and My Profile (first name + initial, their profile photo or a drawn avatar, interests — never surname,
school, class, age or contact details).
Safety: phone numbers, emails, addresses, plans to meet, other apps, unkind words and outside links are refused as they're typed;
pictures lose their GPS and are only sent by signed links; everything can be reported; moderators take down posts and comments, decide
reports (reading a reported conversation is recorded) and pause a learner's posting. **Messages are age-tiered**: one-to-one and group
chats only from 13 (Settings), only with accepted connections, and parents can switch them off; younger learners chat in project
teams only; never adult-to-child. **Parents** switch Connect on (consent), see who their child chats with and when — never what — and
can block someone or switch Connect off and delete what the child shared. Admins: **Digifunzi Connect** (Overview, Posts, Review,
Members, Communities, Challenges, History, Settings); educators named moderators get **Connect moderation** in the teacher portal.
Notices are on the bell only (no emails). Children's posts and messages are kept out of the staff activity log.

**Timetable Planner and My Availability** — see "Before you upload" above. Also fixed: a hub's educator clash check always came back
empty; hubs could be refused the course list of their own classes; an edit could save an end time before its start time.

**Book a mentor** (parent portal → Mentor sessions → Book a session) — redesigned to use the whole screen: a strip of the six steps,
every choice as a card (mentors with headline, rating, online / in person and free days), free times by day and part of the day, and
**Your booking** filling in beside the steps (on a phone, a bar at the bottom with the total and Next / Book and pay). Same rules and
prices.

**Affiliates → Prospects** — adding a family opens in a pop-up (admin and affiliates); notes are "Notes for follow-up"; **clicking a
family opens its page** — the family, the claim, a possible match to decide, Move / Release / History, and **Follow-up**: a "follow up
on" date and the team's notes (only the team sees them). The list shows each family's follow-up date (due / overdue) and latest note.
Notes go with the family's details when a claim closes without a sign-up.

### Verify

1. Admin → **Digifunzi Connect**: Overview opens; Communities lists the seven starter communities; Settings saves.
2. Parent → a child with their own login → **Connect** → switch it on; sign in as the child → **Connect**: Discover opens; join a
   community and post (try a phone number — it's refused); the admin's **Posts** tab shows the post with **Take down** in its ⋯ menu.
3. Admin → **Timetable**: the Weekly plan opens for every hub; Educator → **My Availability** opens with their classes on the week.
4. Parent → **Mentor sessions → Book a session**: the steps, the cards and Your booking (mentor bookings must be on in Settings →
   Educator Pay → Mentor bookings).
5. Admin → **Affiliates → Prospects** → click a family: its page opens; add a follow-up note and a date — both show on the list.

---

## This release (21 Nov 2026) — Every module's certificate on Reports

**Portal only**, from `curriculum` (branch `modules`) at `9017c4df`. The backend (`6ecbfb10`) and website zips are unchanged. **No migration, no new
npm package, no new environment variable, no new cron job.**

### Upload

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend, only if the 20 Nov later release isn't up yet** — follow that release's steps below first (it has one migration). This
   portal includes that release's screens, so it must go up after that backend.
2. **Portal** — `index.html` + `assets.zip` (entry `index-D_aZrjDh.js`). In `dcf.digifunzi.com`: delete the old `assets/` folder and `index.html`,
   upload both and Extract `assets.zip`. Leave the `.htaccess` as it is (the 17 Nov morning's).

### What changed

**Reports → a course card** has a **Certificates** strip listing every module and the whole course, each with where it stands
(Ready to generate, Opens on a date, N of M issued, All issued). Tapping one goes to the last session where it is generated. Before,
a session linked only to its own module and the end of the course, so a four-module course looked as if it offered two certificates.

### Verify

Press **Ctrl + F5**, then open Educator → Reports → a course with several modules: the strip lists each module plus **Whole course**, and
each one opens its certificates. A module with no sessions has no certificate, so it isn't listed.

---

## This release (20 Nov 2026, later) — Competitions: information, team entry and registration with payment; educators mark can-do checks

> **Backend updated (20 Nov 2026, evening)** — `backend-deploy.zip` is now from `6ecbfb10`: it also has the **Reports and
> certificates module-order fix** (below). Portal and website unchanged. If you already uploaded this release's backend, upload
> `backend-deploy.zip` again and **Stop App → Start App** — no migration, nothing else to do.

**Portal** from `curriculum` (branch `modules`) at `03cc980b`, **backend** at `6ecbfb10`. **Website** from `curriculum-web` (branch `new`) at
`bc2b622`. **One new migration, no new npm package, no new environment variable, no new cron job.** If the earlier 20 Nov
release below isn't up yet, these files include it.

### Before you upload: tell the educators

**Can-do checks are now marked by the educator**, not answered by learners: on the marking page each can-do check has three
buttons — Does it independently (all its marks) · Does it with help (half) · Can't do it yet (none). Assessments with can-do
checks now wait for marking. Learners just see a note that their teacher checks those (a survey's can-do questions are
unchanged — the learner still rates themself). Also fixed: switching learner on the marking page no longer carries the previous
learner's typed remarks over.

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend** — `backend-deploy.zip` (799 files, 195 migrations — one new). **Stop App → Start App** (no new package). The
   migration runs on start:
   - `20261120100000` competitions — `competitions.info` (existing competitions get their entry modes from their old format),
     the new `competition_registrations` table, invoice type and enquiry source `competition`, `CR-` registration numbers

   Check: `SHOW TABLES LIKE 'competition_registrations';` and `SHOW COLUMNS FROM competitions LIKE 'info';` (1 row each). If
   either is missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-H4vNabmS.js`), after the backend. In `dcf.digifunzi.com`: delete the old
   `assets/` folder and `index.html`, upload both and Extract `assets.zip`. The `.htaccess` is the 17 Nov morning's.
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index-CkTcE1tI.js`, 29 pages), after the backend. Unzip over the old
   files. The competition pages and registration need the new backend.

### Then, in the portal

Open each competition you show on the website (Events → the competition → Edit) and fill in **Competition information** —
especially **Entry fees** (one fee per individual and one per team, the same for every track; empty = free). Competitions saved
with prices on their tracks before get those filled in for you. Set each track's **Entry** (individuals / teams, team size,
ages) and its **Track page** (overview, rules, judging, prizes…). People can register only while a competition is **Open**,
shown on the website, and inside its registration dates.

### What changed

**Competitions, on the website** — the list opens with the competition taking registrations as a photo banner, and every card
is its photo with the details on top. A competition's page opens with its photo, the full description (Read more) and a
**Competition information** panel on the right (who can enter, how, entry fees, where, prizes, key dates), then straight to the
tracks. Each track has **Register now** and **Know more** — its own page with all its details.

**Registering** — pick the track, individual or team, enter the participant (or the team name and every member, within the
team size), then who is registering; then the usual Payment step (M-Pesa, bank, "I've paid"). A team pays one fee. Paying in
full confirms the registration and emails them; a free entry is confirmed at once. No accounts are made — each registration
is also an enquiry for follow-up. Admins: the competition's page → **Registrations** tab (filters, members, invoices, Cancel —
an unpaid invoice is cancelled with it — and a spreadsheet); a bell for every registration and payment. A competition people
registered for can't be deleted (close it instead).

**Marking** — can-do checks marked by the educator (above); the marking page keeps each learner's remarks to that learner.

**Reports and certificates follow the course's module order** — the Reports page steps through a course's sessions in the
order the course page shows (modules in order, each module's sessions in turn), and each module's certificates are on that
module's own last session, the course's on the last module's last session. Before, a course whose session numbers restart in
each module (or whose module was moved to the top after its sessions were made) sent a module's certificates to another
module (Junior Coders Academy: Code Foundations pointed to Game Creators session 12). The timetable is unchanged.

### Verify

1. The website → Competitions → a competition: the photo header with the information panel, the tracks below; **Know more**
   opens a track's page.
2. Register for a free track (or a paid one and stop at the Payment step): the admin's **Registrations** tab lists it.
3. Educator → an assessment with can-do checks → mark a learner: the three level buttons; switch learner — the boxes are theirs.
4. Educator → Reports → a course with several modules: the first module's last session shows its certificates; the course's
   certificates are on the last module's last session.

---

## This release (20 Nov 2026) — Certificates redesigned; educators view them in a pop-up

**Portal and backend** from `curriculum` (branch `modules`) at `08dcd954`. **Website: no change.** **No new migration, npm
package, environment variable or cron job.** If the 19 Nov final release below isn't up yet, these files include it: follow
its steps too (and any earlier 19 Nov release's).

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend** — `backend-deploy.zip` (795 files, 194 migrations — none new). **Stop App → Start App**.
2. **Portal** — `index.html` + `assets.zip` (entry `index-CxfBzOeq.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/`
   folder and `index.html`, upload both and Extract `assets.zip`. The `.htaccess` is the 17 Nov morning's.

### What changed

**A new look for every certificate** (module, course, pathway, bootcamp — certificates already issued take it too; nothing is
reissued): a navy frame with circuit-board lines in the corners, faint wave lines and the logo as a watermark; a larger logo
(no "Module certificate" heading); the learner's name in a serif with a gold line under it; the **course as the large title** —
a module certificate reads "has successfully completed Module 2 of **Code Foundations 1**" with the course's modules as steps
(done · this one · still to come) and "Module 2 of 3 · (module name)" under them, a course certificate shows every module
ticked; a **seal** between the date and the signature in the kind's colour (module sky blue, course gold, pathway navy,
bootcamp mid blue); and a strip along the bottom with **"In partnership with" + the school's logo** (school hubs with a logo —
the hub's photo — otherwise "Learning hub: (name)") and the certificate number with its QR code. No sessions or hours are shown.
The verification page's sentence and Download PDF follow the same layout.

**Educators view a certificate in a pop-up** — Reports → a module's or the course's last session → **View** beside a learner's
certificate (issued or revoked; a revoked one shows its reason): the certificate as the family sees it, with Download PDF and
Copy verification link. Admins and hubs have the same on the class page.

### Verify

1. Sign in as an educator → Reports → a course → a module's last session → **View** on a learner with a certificate: the new
   certificate opens over the page; Download PDF saves it.
2. Open a certificate's verification link (its QR code): "This certificate is genuine" and the new certificate.

---

## This release (19 Nov 2026, final) — Certificates generated at the last session; sessions numbered within each module

**Portal and backend** from `curriculum` (branch `modules`) at `3b7fc000`. **Website: no change.** **No new migration, npm
package, environment variable or cron job.** If any earlier 19 Nov release below isn't up yet, these files include it: follow
its steps too (the "later" release's four migrations, the morning's rankings cron).

### Before you upload: tell the educators

Certificates are now **generated at the last session** — no module report, final report or publishing:
Reports → the course → step to a **module's last session** → **Generate certificates for all** (or **Generate certificate**
per learner); the same at **the course's last session** for the course certificate. Session reports still go to families by
themselves once work is marked. Module reports and the final combined report are no longer on the Reports page (ones already
published stay visible to families).

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend** — `backend-deploy.zip` (795 files, 194 migrations — none new). **Stop App → Start App**.
2. **Portal** — `index.html` + `assets.zip` (entry `index-DWhyOf3t.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/`
   folder and `index.html`, upload both and Extract `assets.zip`. The `.htaccess` is the 17 Nov morning's.

### What changed

**Certificates at the last session** — assessment issued → marked → the session report goes to the family → at a module's last
session the educator generates each learner's certificate (course and module named on it); at the course's last session, the
course certificate. One learner or the whole class; the family is told. It opens when the class reaches that session on the
timetable ("Opens when the class reaches this session (date)" before then; straight away for a class with no timetable ahead).
**Revoke** (educators, admins, hubs) and **Generate again** (same number). A course with only one module gets the course
certificate only. Pathway and bootcamp certificates still follow from the course certificates. The Reports tiles are now
Session reports sent · Certificates to generate · Certificates issued.

**Sessions numbered within each module** — Module 2 starts at Session 1 again everywhere: calendar and session window, online
class, class completion, claim evidence, curriculum coverage, Today across hubs, QA timetables, the Assessments page, the
Reports navigator ("Module 2 · Session 1 of 12"), session reports and the mentor-booking session list. The timetable's order
is unchanged — no session moves.

### Verify

1. Sign in as an educator → Reports → a course with modules → step to a module's last session: **Module certificate —
   (module)** lists the learners; **Generate certificates for all** → Certificates lists them as Module.
2. The calendar shows Module 2's first session as "Session 1".

---

## This release (19 Nov 2026, night) — Module and final reports on their last session

**Portal only** from `curriculum` (branch `modules`) at `d00cd7d0`. **Backend: no change** — the `backend-deploy.zip` here is
the evening's (`c1981157`); upload it only if the evening release isn't up yet (then follow its steps too). **Website: no
change.** No migration, package, setting or cron job.

### Upload

0. **Take a database backup** of the Live database into `Guide/live/backup/` (habit — nothing in the database changes).
1. **Portal** — `index.html` + `assets.zip` (entry `index-eVJiHn7w.js`). In `dcf.digifunzi.com`: delete the old `assets/` folder and `index.html`,
   upload both and Extract `assets.zip`. The `.htaccess` is the 17 Nov morning's.

### What changed

Reports → a course: the module report section now shows only when the session navigator is on **that module's last
session**, and the **Final Combined Report** only on **the course's last session** (the last session of the last module) — not
under every session. On other sessions a line says where they are, with a **Go to session N →** button. The separate
"Module 1 of 2" navigator is gone.

### Verify

Sign in as an educator → Reports → a course with modules: on session 1 there's a "Go to session N →" line instead of the
module and final report lists; on a module's last session its report rows show; on the course's last session the final report
rows show.

---

## This release (19 Nov 2026, evening) — Certificates issued by the educator, reports at the last session, group work marked as one

**Portal and backend** from `curriculum` (branch `modules`) at `c1981157`. **Website: no change** since 13 Nov. **No new
migration, no new npm package, no new environment variable, no new cron job.** If the 19 Nov "later" release below isn't up
yet, these files include it: follow its steps too (its four migrations).

### Before you upload: tell the educators

Certificates are **no longer issued automatically** when a report is published. From this release the educator issues them:
Reports → the course → publish the module (or final) reports → **Issue all certificates** (or **Issue certificate** per
learner). Learners whose reports were published before and never got a certificate now show an **Issue certificate** button —
look before issuing everyone at once.

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend** — `backend-deploy.zip` (794 files, 194 migrations — none new). **Stop App → Start App**.
2. **Portal** — `index.html` + `assets.zip` (entry `index-CRX2zeNI.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/`
   folder and `index.html`, upload both and Extract `assets.zip`. The `.htaccess` is the 17 Nov morning's — upload it only if
   that release isn't up.

### What changed

**Module and course reports open at the last session** — every learner's module report can be generated once the class
reaches the module's last session (the final report: the course's last session; a class whose timetable never gets there:
straight away). Work not handed in or not marked no longer holds anyone back: the report includes everything marked and lists
the rest under **Not in this report**. Before the last session the row says when it opens. Whole class: **Generate all**,
**Publish all drafts**.

**Certificates issued by the educator** — publishing a report no longer issues its certificate. Once a learner's module or
final report is published: **Issue certificate** (row or report page) or **Issue all certificates** for the class; the family
is told then. Educators can now **revoke** certificates from their own classes (admins and hubs as before); withdrawing a
report still revokes its certificate, and **Issue again** brings it back with the same number. Training of trainers: the
supervisor's one step still publishes and issues together.

**Group work marked as one** — a learner who opened a group assessment before being put in a group kept a submission of their
own, so Needs Grading listed each member separately and marking the group missed them. Once they're in a group their work joins
it (when added to the group, when Assessments or the roster opens, and before marking): the group shows once with its size,
and marking it gives every member the marks, report and notice. An assessment issued **without** group mode is individual work
and stays that way.

### Verify

1. Sign in as an educator → Reports → a course whose module has ended → the module's rows say **Ready**; **Generate all**,
   publish, then **Issue all certificates** — Certificates lists them.
2. A learner's published report → **Revoke** asks for a reason; **Issue again** gives the same number back.
3. Assessments → Needs Grading: a group assessment shows as "Group name · N members".

---

## This release (19 Nov 2026, later) — Session covers, module certificates, group work marked for everyone, Home Learning families

**Portal and backend** from `curriculum` (branch `modules`) at `124dfdd9`. **Website: no change** since 13 Nov. **Four new
migrations, no new npm package, no new environment variable, no new cron job.** If the morning's 19 Nov release below isn't up
yet, these files include it: follow its steps too (its four migrations, its new `rankings:weekly` cron and the rankings decision).

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/`.
1. **Backend** — `backend-deploy.zip` (794 files, 194 migrations — four new). **Stop App → Start App** (no new package, so no
   NPM Install). The migrations run on start:
   - `20261119120000` parent–mentor check-ins — educators added to a class after a round was published join its running rounds (data only, no notices)
   - `20261119140000` module reports — `reports.moduleId` (and an index)
   - `20261119160000` session covers — `session_covers`
   - `20261119170000` group assessments — every member of a group gets the group's handed-in / marked work and their session report (data only, no notices)

   Check: `SHOW COLUMNS FROM reports LIKE 'moduleId';` and `SHOW TABLES LIKE 'session_covers';` (1 row each). If either is
   missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-lyA1q7sx.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/`
   folder and `index.html`, upload both and Extract `assets.zip`. The `.htaccess` is the 17 Nov morning's — upload it only if
   that release isn't up.

The existing `checkins:process` cron now also keeps covers up to date (a cover whose session moved is cancelled) and tells a
class's families the day before who is teaching. Nothing to change in cPanel.

### What changed

**Session covers** — an educator asks another educator (any educator in the system) to teach one session of their class:
calendar → the session → **Ask someone to cover**. Admins and hubs can arrange one too. The cover educator accepts or
declines; once accepted the session is on their calendar and their **Covers** page, with the class, the course material and
the note left for them. Families hear the day before who is teaching. Move, skip or delete the session and the cover is
cancelled. Pay and hours follow who taught: the session leaves the class educator's claim and the cover educator claims it
(Covers → **To claim** → Claim it; full-time educators have nothing to claim). Admins: Educators → **Covers**; hubs: **Covers**. Bell + email for each step (Settings → Emails, "Covers").

**Module certificates** — a course with two or more modules that have assessments gets a **module report** per module
(Reports → the course card → **Module Reports**). Publishing a learner's module report issues their certificate for that module
("Intro to Python, part of Python"); withdrawing it revokes it; re-publishing brings back the same number. Whole class:
Generate all ready / Publish all drafts per module. The final report still gives the course certificate. Publishing a final
report while a learner's module reports aren't published now warns first, and the row says which are missing. Withdraw to
Draft asks first (it revokes the certificate).

**Not handed in** — a learner who never handed some work in can still finish: **File as not handed in** on their report row
files every missing session at once, and their report and certificate follow. Work not due yet can't be filed.

**Group assessments** — marking a group's work now reaches every member: all get the marks, the notice and their session
report, and the work no longer shows as needing marking.

**Also** — Home Learning is a list of families, each opening its own page; educators added to a class later see its
parent check-ins; course start dates on the timetable are set and checked one class at a time.

### Verify

1. Sign in as an educator at https://dcf.digifunzi.com → the calendar → a session → **Ask someone to cover** lists educators;
   the sidebar has **Covers**.
2. As an admin → Educators → **Covers** opens.
3. Reports → a course with two assessed modules shows **Module Reports**; publish one → **Certificates** lists it as Module.
4. `SHOW COLUMNS FROM reports LIKE 'moduleId';` returns 1 row.

---

## This release (19 Nov 2026) — Expenses, class rankings and learner analytics, affiliate prospects

**Portal and backend** from `curriculum` (branch `modules`) at `9aa9fce7`. **Website: no change** since 13 Nov. **Four new
migrations, one new cron job, no new npm package, no new environment variable.** If the 17 Nov releases below aren't up yet,
these files include them: follow their steps too (the morning's two migrations and its new `.htaccess`).

### Before you upload: decide about rankings for families

Class rankings are **on** for families as soon as this is up, and the badges each learner has already earned are announced
(bell + email to the parent) the first time anyone opens that class's ranking. That's intended, but if you want to look
first: after the upload, sign in as an admin before anyone else and go to **Settings → Rankings** — under "Class positions for families"
untick "Show learners and parents their class position…" (or switch it off for chosen hubs), or untick the three ranking emails in **Settings → Emails** ("Parents and learners").
Staff still see every class ranking either way.

### Upload in this order

0. **Take a database backup** of the Live database into `Guide/live/backup/` (four new tables' worth of migrations this time).
1. **Backend** — `backend-deploy.zip` (784 files, 190 migrations — four new). **Stop App → Start App** (no new package, so no
   NPM Install). The migrations run on start:
   - `20261118090000` Expenses — `expense_claims`, `expense_items`, `expense_files`, `expense_settings`
   - `20261118120000` class ranking history — `learner_rank_snapshots`
   - `20261118150000` ranking settings and badges — `ranking_settings`, `learner_badges`
   - `20261119090000` affiliate prospects — `affiliate_prospects`

   Check: `SHOW TABLES LIKE 'expense%';` (4 rows), `SHOW TABLES LIKE 'learner_rank_snapshots';`, `SHOW TABLES LIKE 'learner_badges';`
   and `SHOW TABLES LIKE 'affiliate_prospects';` (1 row each). If any is missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-aU60WmDH.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/`
   folder and `index.html`, upload both and Extract `assets.zip`. The `.htaccess` is the 17 Nov morning's — upload it only if
   that release isn't up.

**Keep the `uploads/` folder** as you always do: expense receipts are saved in `uploads/.expenses/` (a hidden folder — never
served to the web; only the claimant and their reviewers can open a receipt, through the app). Uploading the backend zip
doesn't touch `uploads/`; just don't delete or replace it.

**One new cron job** (Monday mornings, after the analytics one — e.g. 07:50): `npm run rankings:weekly` — or, the lighter way,
`node src/scripts/rankingsWeekly.js >> rankings-cron.log 2>&1` with the usual start of the line. It ranks every class afresh,
awards new badges and sends each family "moved up a place" and one weekly summary per child. Safe to run twice (one notice per
learner per week). The emails go out with the outbox cron as usual.

| Schedule | Rest of the command |
|---|---|
| `50 7 * * 1` | `node src/scripts/rankingsWeekly.js >> rankings-cron.log 2>&1` |

### What changed

**Expenses** (Finance → **Expenses**; **My expenses** in the avatar menu) — admins, staff, educators and supervisors claim
back money they spent on the organisation's work (fuel, fares, materials…). A claim is one trip or purpose with one or more
lines (date, category, amount, paid to, what for, optional M-Pesa code), each with an optional receipt — a photo, an M-Pesa
screenshot or a PDF; phones get "Take photo". Numbered EXP-0001… when first sent.
- Educators with a supervisor send to the supervisor; everyone else to the admins. Approve (all or some lines), send back,
  or decline; an admin then records the payment (M-Pesa / bank / cash / other — recorded, not sent). Nobody approves or pays
  their own claim unless they are the only possible approver.
- Educators: Payments → **Expenses**; supervisors: **Expenses** (To review · Reviewed · My expenses).
- Staff module **Expenses**: View sees every claim, Edit approves, pays and changes Settings (the categories).
- Bell + email for each step (Settings → Emails, "Expenses (your team)"). Not the same as Educator Claims (pay for teaching).

**Class rankings** — a **Learning Score** (0–100) per learner per class per term from marked work (50%), attendance (15%),
work on time (15%), growth (10%) and competencies (10%), and a place in class.
- Ranked once a learner has 3 marked pieces and 5 learners in the class qualify; equal scores share a place.
- **Families** see the exact place in the top half of the class, a band below it ("Climbing the ladder"), points to the next
  place, the top three and their neighbours, each part as a level word and bar — never raw marks. Other children show as
  "Amani K.". **Staff** see everything.
- Learner portal: **Class position** and **How I'm doing** (analytics: assessments, attendance, competencies, growth,
  projects, reports), a **My class position** card on the dashboard and a **This term** strip on the profile.
- Parent portal: **Profile | Class position | How {child}'s doing** above each child, and a Class position line per child on
  the home page.
- Educators (My Class) and admins / hubs (class view): a **Class ranking** panel. Staff learner page: an **Analytics** tab.
- **Badges** (Top three, Most improved, Perfect week, On-time streak, Full marks, Personal best, Strong skill…), extra boards
  (Most improved, Attendance, On time, each course) and Reports & Analytics → **Rankings**.
- **Settings → Rankings**: on/off for families (whole workspace or per hub), the five weights, the minimums, how other
  children's names show, term or last 30 days, and the workspace's own term dates.

**Affiliate prospects** — an affiliate pre-registers families they've talked to (Refer & earn → **My prospects**: one at a
time with a consent tick, or a CSV list). For 60 days, a sign-up whose parent's phone or email matches is that affiliate's
referral even without their code (a typed code still wins). Families already with us, or held by another affiliate, are
refused; 30 a day at most. The affiliate can send an invite by WhatsApp or email; each carries a "no thanks" link that
removes the family's details. Admins: Affiliates → **Prospects** (every claim, Move to another affiliate, Release, and
"possible matches" — a sign-up with the same name but no phone/email match — to approve or turn down). Affiliates → Settings →
Prospects (on/off, days, which wins, daily limit).

### Verify

1. Sign in as an admin at https://dcf.digifunzi.com → **Finance → Expenses** opens (To approve · To pay · …); **My expenses** →
   New claim with a receipt photo → Send → it shows under To approve for another admin.
2. **Settings → Rankings** opens with "Class positions for families"; open a class with marked work → **Class ranking** panel.
3. Sign in as a learner → sidebar **Class position** and **How I'm doing**; the dashboard shows **My class position**.
   As a parent → each child has **Class position** next to Profile.
4. **Affiliates → Prospects** opens; an affiliate's Refer & earn shows **My prospects**.
5. After the first Monday: `rankings-cron.log` has a line `[rankings-weekly] week of …`.

---

## This release (17 Nov 2026, evening) — Supervisors under People, a fuller supervisor portal, parent check-in reports

**Portal and backend** from `curriculum` (branch `modules`) at `9dde5e47`. **Website: no change** since 13 Nov. **No new
migration, no new npm package, no new setting.** If the 17 Nov (morning) release below isn't up yet, these files include it:
follow its steps (its two migrations and the new `.htaccess`) and skip the short list here.

### Upload in this order

0. **Take a database backup** of the Live database (no migration this time, but the routine stays).
1. **Backend** — `backend-deploy.zip` (762 files, 186 migrations — none new). **Stop App → Start App**.
2. **Portal** — `index.html` + `assets.zip` (entry `index-B9K2kUhn.js`), after the backend. In `dcf.digifunzi.com`: delete the old `assets/`
   folder and `index.html`, upload both and Extract `assets.zip`. The `.htaccess` is the same as the morning's — upload it only if
   the morning release isn't up.

Nothing to run afterwards. Existing supervisors, their educators and claims are untouched.

### What changed

- **People → Supervisors** (admin app sidebar, after Educators) replaces the Supervisors section in Settings → People & sharing
  and the Supervisors pop-up on Educator Claims (old links open the new page):
  - a list with each supervisor's educators, claims waiting and last sign-in;
  - **Add supervisor**: *someone already here* — an educator who signs in or a staff member, chosen from a list; they keep their
    one login and password, gain the supervisor portal, and pick the portal when they sign in — or *someone new* (name, email,
    password); then the educators they look after;
  - each supervisor's page: edit details, new password, remove, choose or take off educators.
  - An existing login's password is never replaced from here, and nobody can supervise their own educator record.
- **Supervisor portal:** "Also waiting for you" on the dashboard; Parent feedback; Hub check-ins (read only); Team insights
  (coverage, attendance, parent check-ins, trends, assessments, competencies, learners at risk, educators — their educators'
  classes only); Team activity; **Message educators** (a bell notice and an email to each educator). **My Educators**, each
  educator's page (tabs like the admin's educator page, with a Claims tab) and **My Profile** redesigned; supervisors can now
  change their own phone number.
- **Parent–mentor check-ins:** a **Reports** tab next to Templates, each report headed with the learner, mentor, parent and hub,
  and a **Parent check-ins** tab in Reports & Analytics.

### Verify

1. Sign in as an admin at https://dcf.digifunzi.com → **People → Supervisors** lists the supervisors; open one; **Add supervisor** →
   "Someone already here" lists educators and staff. Settings → People & sharing no longer shows Supervisors.
2. Sign in as a supervisor: the sidebar has Parent feedback, Hub check-ins, Team insights and Team activity; My Educators shows
   one card per educator; an educator opens with tabs; My Profile shows their figures.
3. Parent–Mentor Check-ins → **Reports**; Reports & Analytics → **Parent check-ins**.
4. Someone made a supervisor from "someone already here" signs in and is asked "How do you want to sign in?".

---

## This release (17 Nov 2026) — Curriculum coverage, minimum evidence, a Home Learning timetable, earlier programmes kept in view, and a faster, lighter system

**Portal and backend** from `curriculum` (branch `modules`) at `47703702` (with `382a8717`, `f3b4efe2`, `35e28dd2` and `159f20a9`
before it). **Website: no change** since 13 Nov — the website zip in this folder is the 13 Nov one; upload it only if that release
isn't up yet. If the 16 Nov release below isn't up yet, these files include it: follow its steps too (its one-off
`projects:recount-milestones` included).

### Upload in this order

0. **Take a database backup** of the Live database — two new migrations.
1. **Backend** — `backend-deploy.zip` (757 files, 186 migrations). No new npm package — **Stop App → Start App**; the start
   applies two new migrations:
   - `20261117100000` — `assessments.evidenceType` (an evidence type's name, empty for every existing assessment = "automatic").
   - `20261117120000` — four indexes, no data change: `assessment_issues` (classId, sessionId) and (learnerId), `reports` (hubId),
     `audit_log` (actorUserId, action). On a big `audit_log` this can take a few seconds.

   Check: `SHOW COLUMNS FROM assessments LIKE 'evidenceType';` (1 row) and
   `SHOW INDEX FROM audit_log WHERE Key_name = 'audit_log_actoruserid_action_index';` (2 rows). If either is missing: Run JS script →
   `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-Cp_bMtGD.js`) **and `.htaccess`** — new this time. After the backend.
   In `dcf.digifunzi.com`: delete the old `assets/` folder and `index.html` as usual, then upload all three and Extract
   `assets.zip`. **Replace the existing `.htaccess`** with the one in this folder (it keeps the old page-routing lines and adds
   browser caching). In File Manager, Settings → "Show Hidden Files" to see it.

No new environment variable needed and no new npm package. Optional new settings: `REQUEST_LOG=all` (log every request again)
and `SLOW_REQUEST_MS` (default 1500).

**Optional, any time — lighter cron jobs.** Each job can run with `node` directly instead of `npm run` (one process instead of
two), at staggered minutes so they never start together. Keep each line's start (`source /home/USER/nodevenv/APP_ROOT/NODE_VERSION/bin/activate && cd /home/USER/APP_ROOT && `)
and change the rest:

| Schedule | Rest of the command |
|---|---|
| `*/10 * * * *` | `node src/scripts/processEmailOutbox.js >> mail-cron.log 2>&1` |
| `5 * * * *` | `node src/scripts/processCheckins.js >> checkins-cron.log 2>&1` |
| `25 * * * *` | `node src/scripts/processQa.js >> qa-cron.log 2>&1` |
| `45 * * * *` | `node src/scripts/processBilling.js >> billing-cron.log 2>&1` |
| `15 7 * * *` | `node src/scripts/processEnquiries.js >> enquiries-cron.log 2>&1` |
| `40 7 * * 1` | `node src/scripts/analyticsWeekly.js >> analytics-cron.log 2>&1` |
| `30 2 * * *` | `node src/scripts/educatorStats.js >> educator-stats-cron.log 2>&1` |

### What changed

**Curriculum coverage** (Reports & Analytics → Learning → **Curriculum coverage**) — how far each class has got through its
courses, as of today: covered vs planned and vs due so far, Behind / Slightly behind / On pace / Not started / Complete /
Not scheduled per class, each course as a chip that opens session by session (covered and when, due not recorded,
cancelled, coming up). A session counts as covered once it's marked taught **or** its register is taken. Lists of classes
and courses with no weekly lessons or start date, and every class and course, with CSVs.

**Minimum evidence** — an evidence type's **Minimum Count** (Curriculum → Assessment → Evidence Types) is now tracked per
class and course in Curriculum coverage: planned in the course, given to the class, and done (given and fully marked), with
what's still to do. The assessment builder has a **Counts as (evidence type)** choice — automatic by type, chosen by hand
only when two evidence types share a type (an orange note says so); the coverage tab lists the assessments that need a
choice. Scores are not affected.

**Home Learning timetable** — each placed child's card shows "N lessons a week" or "No timetable yet" and a **Timetable**
button that opens the timetable on that child's class (weekly lessons, course start dates, calendar). Staff need Timetable
access for it.

**Earlier programmes** — under Reports on the staff learner page, the learner portal and a parent's view of a child: every
class a learner was in before, with its certificates, final reports and what else was kept. A learner moved to a class on
the same curriculum and grade keeps their course progress. The Move dialog can **tell the parent** (on by default) where the
child went and that their earlier records are kept — a notification and an email (`learner_moved`).

**Educator portal on phones** — every educator screen uses the full width, friendlier on small screens.

**Faster and lighter** — no change to what anyone sees, apart from a short "Loading…" the first time a page opens:
- The portal loads each page and each portal's layout only when it's opened: the start-up download went from about 5.3 MB to
  855 KB (261 KB compressed). A tab left open across a release reloads itself once.
- Browsers keep the portal's files (the new `.htaccess`) and uploaded photos/files (30 days), instead of fetching them again.
- The Learners, Classes and Curricula lists load in a handful of database queries instead of one per row; a parent's or
  learner's requests make about a third of the queries they did; Reports & Analytics keeps each tab's figures for a minute
  (so a change made elsewhere can take up to a minute to show there).
- The server log now records only errors and slow requests (`[slow] GET /api/… 200 2310ms`) — send those lines over and the
  slow pages get looked at.
- Unused code removed throughout (no visible change).

### Verify

1. Open https://dcf.digifunzi.com and sign in — the dashboard loads; open Learners, Classes, Billing and Reports.
2. Browser developer tools → Network → reload: a file under `/assets/` has `Cache-Control: public, max-age=31536000, immutable`
   and `index.html` has `no-cache`. A deep link (e.g. `/learners`) opened directly still loads the page.
3. Reports & Analytics → **Curriculum coverage** shows the class list; open a course chip.
4. Home Learning → a placed child → **Timetable** opens their class's timetable.
5. As a parent, open a child's Reports tab — it loads as before.

---

## This release (16 Nov 2026) — Move a learner between programmes, teacher observations without issuing, a Projects tab, project milestones that count

**Portal and backend** from `curriculum` (branch `modules`) at `e73c81c7` (with `8d8b9b2b` before it). **Website: no change** since
13 Nov — the website zip in this folder is the 13 Nov one; upload it only if that release isn't up yet. If the 13 Nov release below isn't up yet,
these files include it: follow its steps too.

### Upload in this order

0. **Take a database backup** of the Live database — one new migration.
1. **Backend** — `backend-deploy.zip` (751 files, 184 migrations). No new npm package — **Stop App → Start App**; the start
   applies one new migration:
   - `20261116090000` — moves between programmes: `learner_transfers` gets `fromProgramme`, `toProgramme`, `fromRecordId`,
     `toRecordId`, `fromLabel`, `toLabel`; its two hub columns may be empty (a pathway plan has no hub); `createdAt` keeps
     milliseconds. Earlier transfer rows are labelled hub → hub (or → Home Learning). Nothing is removed.

   Check: `SHOW COLUMNS FROM learner_transfers LIKE 'toProgramme';` (1 row). If it's missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-CxjSz6H0.js`). After the backend.
3. **One-off, once:** Run JS script → `projects:recount-milestones` (it only lists what it would change), then again with
   `-- --apply` in the arguments box. It puts right projects marked before today whose milestones carry points (their
   milestone marks weren't added to the score) and rebuilds those learners' session reports. Sends nothing; safe to run
   again. A course report already published keeps its figures until it's published again.

No new cron job, environment variable or npm package.

### What changed

**Move learner** (Learners → a learner → **Move learner**, top bar; admins, and staff who can edit learners) — replaces
"Move to Home Learning". Opens on **Where they are now**: every place they hold with its class, curriculum, stage,
educators, admission number, package, price and how far it's invoiced, and what they're learning on each pathway. Then
**where to**: a hub class, a bootcamp run (its invoice optional), Home Learning, a Tech Club or a pathway plan — the
family's household / membership / subscription with a free place, or a new one billed from a day you choose (today or
later, to cover time already paid elsewhere). The places they leave are ended, never deleted; a household, membership or
subscription left with no child can be stopped in the same step. Their work, reports, certificates, attendance and
invoices stay theirs; unpaid invoices are only shown. Every move is listed under **Moves** on the learner's History tab.
The hub card's **Transfer** now ends the old hub place (kept as Transferred) instead of deleting it.

**Teacher Observation is recorded, not issued** — on the educator's Assessments page an observation shows **Observe
[class]**: it opens the observation sheet straight away (nothing is sent to learners). Record each learner, add a note per
item if you like, **Submit observation** — the learner is told their teacher's feedback is ready and reads it like a
report (What your teacher saw, From the teacher), and their session report includes it.

**Projects** — a **Projects** tab on the learner profile (learner, parent and staff): each project's brief, instructions,
what to hand in, milestones marked so far with the educator's notes, the work handed in and, once marked, the full
feedback. Project **milestones now count**: their marks are part of the project's score; a milestone can be tagged to
competency indicators in the builder (Deliverables & Milestones); session and course reports list each project's
milestones with the notes; the learner is told when a milestone is marked; a project with only milestones to mark is
marked by its last milestone.

**Also:** Learners and Educators lists have **Cards / List / Table** views (remembered per page; the table sorts); a
general event has an **About them** tab — every registration's answers (who they are, children's ages, interests, how
they heard of us, where they found it, happy to hear from us) as a table filtered by any answer, with a spreadsheet; the
Overview's bars open it filtered. The admin sidebar is back to folding sections with dropdowns.

### Verify

1. Learners → a **test** learner in a class → **Move learner**: Where they are now lists their class with its details;
   choose Tech Club (a club, a package, billing from today) → Move. The Tech Clubs page shows them; History → Moves lists it.
2. As an educator, Assessments → a session's Teacher Observation → **Observe [class]** → a learner → Record observation →
   Submit. That learner's Assessments list shows it as feedback.
3. Events → a general event → **About them**: the table shows the registrations' answers; a filter narrows it.

---

## This release (13 Nov 2026) — Removing a person the safe way, and moving a learner into Home Learning

**Portal and backend** from `curriculum` (branch `modules`) at `044c39d4`; **website** from `curriculum-web` (branch `new`)
at `bd22450` — the same website code as yesterday, rebuilt now that the API has events, so `/events` and each event's
page are pre-rendered and in the sitemap (28 pages). If the "12 Nov 2026, later" release below isn't up yet, these
files include it: follow its steps too (its install of the `qrcode` package — Stop App → Run NPM Install → Start App).

### Upload in this order

0. **Take a database backup** of the Live database — one new migration.
1. **Backend** — `backend-deploy.zip` (743 files, 183 migrations). No new npm package (if the 12 Nov later release is
   already up) — **Stop App → Start App** is enough; the start applies one new migration:
   - `20261113140000` — removing a person: `teachers.status` and `learning_hubs.status` take `removed`;
     `removedAt`, `removedBy`, `removedEmail` on `teachers` and `learning_hubs`; `removedAt`, `removedBy` on
     `affiliates`; `users.removedAt`. Nothing existing changes.

   Check: `SHOW COLUMNS FROM teachers LIKE 'removedAt';` and `SHOW COLUMNS FROM users LIKE 'removedAt';` (1 row
   each). If either is missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-vtJK8Hng.js`). After the backend.
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index-B0b5lS7U.js`, 28 pages). Unzip over the old files.

No new cron job, environment variable or npm package.

### What changed

**Removing an educator, learning hub, supervisor or affiliate** — their Remove / Delete button opens one window
that goes step by step:
1. **Deactivate** — the educator / hub goes inactive, the affiliate is suspended, the supervisor's login is switched
   off (unless it's also someone else's login — then only the Supervisor role comes off at the end).
2. **Hand over** what they still look after to someone of the same role — "Give everything to …", and any row to
   someone else. Educators: classes and courses, timetable, Home Learning children, hubs they lead check-ins for,
   open check-in tasks, parent check-ins and mentor sessions still to come (a session can be cancelled instead —
   refund due). Supervisors: their educators, claims waiting, QA visits and schedules (or nobody — admins approve).
   Affiliates: the families they brought and their team; unpaid commissions and asked-for payouts must be paid out
   or cancelled first (staff can now pay out a suspended affiliate). Learning hubs: classes with their learners and
   educators, rooms, branches, bootcamp / competition runs, Tech Club and pathway subscriptions, enquiries; mentor
   sessions in its spaces, desk fees owed, events there and draft invoices must be sorted out first. Anything that
   can't move says why (a timetable clash, no login yet, a class of that name already there) and stays.
3. **Delete** — only once nothing is left. Someone with history (claims, QA reports, reviews, invoices, paid
   commissions…) is kept in the background as **Removed**: gone from every list, read only, their name still on
   their history, their login closed and their email free for someone new. A removed hub's invoices still open
   and can still be paid in Billing. Someone with no history is deleted as before.

**Move to Home Learning** — Learners → a learner → **Move to Home Learning** (top bar): the family's household (same
parent email, with a free place) or a new one with the parent's details from the child's record, the child's
curriculum, grade and educator, and the places they leave (a bootcamp class is ticked) ended — kept as inactive and
recorded as a transfer, never deleted. Reports, work, attendance, certificates and invoices stay the child's. Unpaid
invoices are only shown — they stay owed and the usual pause for unpaid invoices still applies.

**Also:** an inactive educator can't be given a new class or Home Learning child; a deactivated supervisor no longer
receives claims (they go to the admin); an affiliate's commission periods count per family, so a family handed to
another affiliate carries on where it was.

### Verify

1. Educators → a **test** educator with a class → **Remove**: Deactivate → choose another educator → Hand over →
   Delete. The class now shows the other educator; the test educator is gone from the list.
2. Learners → a **test** learner in a bootcamp → **Move to Home Learning** → a new household (package), curriculum
   and grade → Move. Home Learning shows the child; on the learner page their bootcamp place is inactive.

---

## This release (12 Nov 2026, later) — Event tickets: a QR code in the email, scanned at the door

**Portal and backend** from `curriculum` (branch `modules`) at `88638cd0`; **website** from `curriculum-web`
(branch `new`) at `bd22450`. If the earlier "12 Nov 2026" release below isn't up yet, these files replace it —
follow its steps too (its three migrations, its checks, and the extra website build once the backend is live).

### Upload in this order

0. **Take a database backup** — one new migration.
1. **Backend** — `backend-deploy.zip` (733 files, 182 migrations). **New npm package `qrcode`**: after
   uploading, cPanel → Setup Node.js App → the API → **Stop App** → **Run NPM Install** → **Start App** (installing
   while the app runs fails "without a diagnostic" — not enough memory). One new migration,
   applied on Restart:
   - `20261113100000` — event tickets: `general_event_registrations.ticketCode` (UNIQUE); everyone already
     registered is given a code.

   Check: `SHOW COLUMNS FROM general_event_registrations LIKE 'ticketCode';` (1 row) and
   `SELECT COUNT(*) FROM general_event_registrations WHERE ticketCode IS NULL;` (0). If the column is missing:
   Run JS script → `db:migrate`. If the API won't start after Restart with "Cannot find module 'qrcode'", Run
   NPM Install was skipped.
2. **Portal** — `index.html` + `assets.zip` (entry `index-BW_L_ig9.js`). After the backend.
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index-B0b5lS7U.js`, 27 pages). Unzip over the old files.

No new cron job or environment variable — but **`API_PUBLIC_URL` must be set** on the API (it already is if
emails show the logo): mail apps load the ticket's QR image from it. Without it the emails show the ticket code
only.

### What changed

**Event tickets.** Everyone with a place gets a ticket: a code like `EV-7K3M9Q` and a QR code, admitting their
whole party. It's in the confirmation email, "a place opened up" and both reminders, and on their registration
page on the website (**Print or save as PDF**). People on the waiting list get theirs when a place opens; online
events show the code only. People registered before this release have codes too — their reminders carry them.

**At the door: Check-in → Scan tickets.** On a phone signed in to the portal, the camera opens inside the page:
point it at the QR (on a phone screen or printed) and it shows **Valid — admits 3** with **Let all 3 in** (the
party is marked arrived), **Already checked in** (a forwarded ticket can't get in twice), **On the waiting list**
/ **Cancelled** (refused), or **a ticket for another event**. No camera or a cracked screen: type the code. Allow
the camera the first time the browser asks. Use the button in the portal, not the phone's camera app — a link
opened by the camera app lands in a new tab that is usually signed out. Staff need General events → Edit to let
people in (View can scan and check).

### Verify

1. Register for a published event on the website with your own email: the email shows the ticket with its QR
   code and `EV-…` code; "View or print my ticket" opens the ticket page.
2. On a phone: Events → General events → that event → Check-in → **Scan tickets**, allow the camera, scan the
   QR from the email — "Valid — admits 1", then **Let them in**; scan again — "Already checked in".
3. Cancel that test registration from its page afterwards.

---

## This release (12 Nov 2026) — General events, affiliate teams, QA planned by timetable, today across hubs, a Store project page that sells

**Portal and backend** from `curriculum` (branch `modules`) at `eb89c8bc`; **website** from `curriculum-web`
(branch `new`) at `8a24475`. Includes the 12 Nov commit `860ab95f`, which was never bundled. If the 11 Nov release
below isn't up yet, these files replace it: do its database checks too.

### Upload in this order

0. **Take a database backup** — three new migrations, one of them changes a UNIQUE key on `affiliate_commissions`.
1. **Backend** — `backend-deploy.zip` (732 files, 181 migrations), then Restart. Three new migrations, applied on
   Restart:
   - `20261112100000` — general events: new tables `general_events`, `general_event_registrations`,
     `general_event_popup_states`; `leads.source` takes `event` and `leads.generalEventId`.
   - `20261112130000` — affiliate teams and own rates: `affiliates.isManager`, `managerId`, `customRates`;
     `affiliate_commissions.kind`, `sourceCommissionId`, `fromAffiliateId`; its UNIQUE key is now (invoiceId,
     affiliateId).
   - `20261113090000` — event page fields: `general_events.ageMin`, `ageMax`, `highlights`.

   Check: `SHOW TABLES LIKE 'general_event%';` (3 rows), `SHOW COLUMNS FROM affiliates LIKE 'isManager';` and
   `SHOW COLUMNS FROM general_events LIKE 'highlights';` (1 row each). If any is missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-Cp6v3SeU.js`). After the backend.
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index-DHZK-nIR.js`, 27 pages). Unzip over the old files. After the backend: the website's Events pages need it.

No new environment variable or npm package. No new cron job: event reminders and "the day after" notices run inside
the existing hourly `npm run checkins:process` (`npm run events:process` does only the events, if you ever want it
on its own).

**After the backend is up, ask for one more website build.** The deployed API didn't have events yet, so this
website build leaves `/events` and each event's page to load in the browser (they work; search engines just don't
get them pre-rendered and they're not in the sitemap yet). Rebuilding the website once the backend is live fixes that.

**Sign-in from shared networks (Starlink, a school's network).** The app itself never blocked any network. This
release stops the general request limit from also counting sign-ins (they have their own per-account limit), so
many people behind one address can't use up each other's attempts, and the portal now says plainly when a network
stopped the request before it reached Digifunzi. Two things to do on the host:
- `TRUST_PROXY` is still unset, so every visitor looks like one address to the limits and the activity log. Run
  this first — `SELECT ip, COUNT(*) AS entries, COUNT(DISTINCT actorUserId) AS people FROM audit_log WHERE
  createdAt >= NOW() - INTERVAL 1 DAY GROUP BY ip ORDER BY entries DESC LIMIT 20;` — if one or two addresses carry
  nearly everyone, set `TRUST_PROXY=1` on the Node app and Restart.
- If a Starlink user still can't reach the site at all, the block is in the host's security filters (Imunify360 /
  ModSecurity / cPHulk on cPanel): ask the host to check their address against those logs.

### What changed

**General events** (Events → General events): showcases, open days, talks — anyone can come, and every
registration from outside is also an enquiry. Kind, description, photos, Kenyan date and times, at a hub / a venue
/ online / both, optional bootcamp, capacity with a waiting list, how many each person may bring, ages and "What to
expect". Draft → published → cancelled (everyone is emailed). Tabs: Overview (figures, where people came from, who
they are), Registrations (add, give a place, cancel, spreadsheet), Check-in (phone-first, walk-ins), Messages &
invites (email a group; invite the linked bootcamp's families; notify the workspace). Registering needs name, phone
and email; free for now. Emails: confirmation, waiting list, a place opened up, reminders 2 days before and on the
morning, cancelled. **Pop-ups**: on the website (after a few seconds, once a visit) and on sign-in for everyone in
the system (audience chosen per event; "Not now" = 3 days).

**Website**: an **Events** page (the next event featured with a countdown, then upcoming and past) and each event's
page (the form beside the details, what to expect, why come, questions answered, share links, a register bar on
phones); the registration's own page (countdown, calendar, join link for online events, cancel). **Store projects**:
the page leads with what the child will build, shows "You'll also need" with the Store's price and **Add to cart
too**, a value line (steps, cost a step, yours for life), "After you buy" and the questions parents ask.

**Affiliates — two levels.** Make an affiliate a **manager** and put others in their team: the manager keeps their
own link and earnings and also gets a **team share** (Settings → Teams: 2% of what the family paid by default, or a
share of the member's commission) — never taken from the member. A manager's **recruit link** puts people who apply
into their team. Any affiliate can have **rates of their own** (an agreed deal); anything left out follows Settings.

**QA → Plan a visit** goes in the order it's decided: educator → their hubs (chips) → template → **their
timetable** (weekly classes, free hours, the real sessions of the next 4 weeks, other visits) → who does it →
announced / surprise → date.

**Dashboard → Today across your hubs**: every class meeting today (time, course, session, class, room, educators,
learners, online, attendance in or not), by hub or **Who's where** (each educator's stops). The old Today card is
now **Also today**.

**Role tags in "who did what"**: every person on the stamp, History and the Activity page carries a tag — Admin, a
staff member's role name (e.g. CEO), Supervisor, Educator, Parent, Learning hub…

**Parent–mentor check-ins**: the educator can write the report before the planned day (families often turn up at
the hub early) and the parent can approve it straight away.

### Verify

1. **Events → General events → New**: publish one; it shows on the website's Events page and, signed in, in the
   pop-up. Register from the website — the confirmation email arrives and **Enquiries** shows "Registered for".
2. **Affiliates**: Edit one → Level and rates → Manager; put another under them — the list shows "Manager · 1 in
   team".
3. **QA → Plan a visit**: pick an educator — their hubs show as chips and their timetable appears.
4. **Dashboard**: "Today across your hubs" lists today's classes.
5. A Store project's page on the website: "You'll also need" → **Add to cart too** adds the item.

---

## This release (11 Nov 2026) — Mentor bookings, who did what inside every record, a real dashboard, a sidebar without dropdowns

**Portal and backend** from `curriculum` (branch `modules`) at `dc0a3208`; **website** from `curriculum-web`
(branch `new`) at `cbb4edb`. Includes the "10 Nov 2026, afternoon" release below — if that isn't up yet, these
files replace it: do its database checks and add its cron job too.

### Upload in this order

0. **Take a database backup** — one new migration that changes existing tables.
1. **Backend** — `backend-deploy.zip` (723 files, 178 migrations), then Restart. One new migration, applied on
   Restart:
   - `20261111090000` — mentor bookings: new tables `mentor_bookings`, `mentor_help_requests`, `hub_settlements`;
     Saturday and Sunday allowed in educators' availability; `claim_settings.mentorBookings` (the rates);
     `learning_hubs.deskFeeOwner` / `deskCollectionPercent`; `pathway_packages.includedHelpSessions`; invoice type
     `mentor_booking`; educator claims of type `bookings` (a claim's class and course may now be empty).

   Check: `SHOW TABLES LIKE 'mentor_bookings';` and `SHOW TABLES LIKE 'hub_settlements';` (1 row each) and
   `SHOW COLUMNS FROM learning_hubs LIKE 'deskFeeOwner';` (1 row). If any is missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-B6SHZ3fP.js`). After the backend.
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index-Q5gN-bDa.js`, 27 pages). Unzip over the old files.

No new cron job, environment variable or npm package: the existing `billing:process` releases unpaid booking holds
and `checkins:process` sends "your session is today".

**Before parents can book** — mentor bookings stay OFF until you switch them on: **Settings → Educator Pay →
Mentor bookings**. Check the lengths and prices there first (30 / 45 / 60 / 90 / 120 minutes, each with the
family's price and the mentor's pay), the notice needed, how long an unpaid time is held, and the cancellation
cut-off — they're starting values, not decisions. Each mentor also needs their availability set (now including
weekends) and a published profile. For a hub that rents desks, set its **Spaces** on the hub form: its desk price
and whose fees they are (ours, or the partner hub's, less what you keep for collecting).

### What changed

**Mentor bookings** (Programmes → Mentor Bookings). A pathway learner who is stuck presses **"Stuck? Ask for
help"** on a session; their parent hears and books any published mentor — what the child is stuck on, a length,
online or a hub's desk, a free time from the mentor's availability. The time is held and one invoice raised (the
mentor + the desk); paying confirms it, an unpaid hold is released. The mentor marks it held (with a note for the
family) or didn't join, and claims held sessions under **Mentor sessions → Claim it** (supervisor → admin → paid as
usual). Cancelling: the family until the cut-off, the mentor or staff any time; paid money is marked refund due and
staff **Mark refunded**. A partner hub's desk share is owed once the session has happened and settled from its
statement (paid out, or credited on one of its invoices). A pathway plan can include sessions each period. Parents
(`/parent/bookings`), mentors, hubs (read only) and admins (Bookings · Refunds · Hub settlements) each have their
pages.

**Who did what, inside the record** (admin side only). Courses, assessments, curricula, hubs, classes, educators,
learners, bootcamps, competitions, QA visits, check-ins, invoices and more show **Created by · Last changed by · N
changes by N people** and a **History** window ("Who did what"); lists and pop-ups (packages, templates, claims,
households, memberships, subscriptions, affiliates, enquiries, staff, roles…) have a History button. Worked out
from the activity log — records made before 2 Oct 2026 say so. Seen by the owner and staff allowed the Activity log.

**Staff can upload** pictures and files when their role lets them create or edit anything (view-only roles can't).

**Dashboard** redesigned as a dashboard: a greeting with what needs you today, key figures with 12-month
sparklines, money collected by month, **Needs you** (most pressing first), today's timeline, learning health,
programmes, learners by hub, the month's enquiry → paid funnel, recent activity and shortcuts. Every staff role can
open it; each sees only the parts their role allows.

**Sidebar**: no more dropdowns. An item with sub-pages opens its own page, and pointing at it shows its sub-pages in
a second panel beside the sidebar; on phones they're listed under it. Sections are plain headings.

**"Are you sure?" boxes** now match the system (title, short explanation, buttons that say what they do, red only
for something destructive) instead of the browser's grey pop-up showing the site's address. Cancelling a referral
or commission, or rejecting a payout, asks "are you sure" and "why" in one box.

**Parents' view of a mentor** is laid out like the admin and educator pages (header, key figures, tabs).

**Parent–mentor check-ins**: families' notices name the educator through their child — "John's Tech Educator, Jane
Wanjiru, would like to meet you…".

**Learner profile → Pathway**: each pathway opens to show its courses. **Website**: a project's long "What you'll
build" list sits in two columns.

### Verify

1. **Settings → Educator Pay → Mentor bookings**: the rates load; switch on. As a parent, **Bookings → New**: a
   mentor with availability shows free times; book one — an invoice appears; pay it (or Record payment) — the
   booking turns Confirmed.
2. A course's page (admin): the stamp under its title shows who created and last changed it; **History** lists
   entries.
3. **Dashboard** loads with figures and charts; as a staff member with a narrow role it loads too.
4. Point at **Reports & Analytics** (or another item with sub-pages) in the sidebar: the second panel opens.
5. **Affiliates → Email sign-in details**: the system's own box appears (press Cancel).

---

## This release (10 Nov 2026, afternoon) — Reports & Analytics that point to what needs doing, a learner's year of work, clearer educator profiles

**Portal and backend** from `curriculum` (branch `modules`) at `310aeddc`; **website** from `curriculum-web`
(branch `new`) at `42dc915` (unchanged since the morning release, rebuilt). Includes the morning's "10 Nov 2026"
release below — if that isn't up yet, do its database checks and read its "Before the first night" too.

### Upload in this order

0. **Take a database backup** — two new migrations.
1. **Backend** — `backend-deploy.zip` (712 files, 177 migrations), then Restart. Two new migrations, applied on
   Restart:
   - `20261110150000` — website TOT sign-ups made before 4 Nov 2026 (saved as Active educators, so they showed
     under Educators as well as TOT learners) become **In training**: only an Active educator whose own learner
     record came from a website bootcamp sign-up and who has never been given a class or a Home Learning family.
     To see who it will move first: `SELECT t.firstName, t.lastName, t.email FROM teachers t JOIN learners l ON
     l.teacherId = t.id WHERE t.status = 'active';` (anyone listed who teaches stays Active). Make Active on their
     page puts one back.
   - `20261110170000` — `learner_followups` (what staff did about a learner at risk) and `report_views` (a family
     opening a published report).

   Check: `SHOW TABLES LIKE 'learner_followups';` and `SHOW TABLES LIKE 'report_views';` (1 row each). If either is
   missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-DODmNXe8.js`). After the backend.
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index--41MxRD0.js`, 27 pages). Unzip over the old files.

**One new cron job** (Monday mornings, e.g. 07:00): `npm run analytics:weekly` — the weekly summary email of
Reports & Analytics to each workspace's admins and each hub's login. It is ON by default: to hold it back, switch
off "The weekly summary of Reports & Analytics" in **Settings → Emails** first (or don't add the cron yet). Safe to
run twice — one email per person per week. No new environment variable or npm package.

### What changed

**Reports & Analytics.**
- The tabs are grouped (Summary · Learning · People · Business) with icons under a slim title; every tab's figures
  are icon tiles with short labels, and long explanations are gone. The period and filters are remembered and
  shown as chips you can remove one by one.
- **Overview** opens with **Needs your attention**: work waiting over 72 hours to be marked, learners at risk not
  followed up, learners absent 3+ times in two weeks, families who haven't opened a new report, educators below a
  mentor standard, open parent concerns, learners paused for an unpaid invoice, enquiries still New after 2 days —
  each opens where it's dealt with.
- New tabs: **Trends** (12 months of on-time hand-ins, average score, attendance, learners handing in, mentors at
  standard), **Hubs** (admins: every hub side by side, the weakest in each column marked, "Focus" narrows every tab
  to one hub), **Growth** (each learner's first diagnostic against their marked work since, as level moves),
  **Attendance** (rate, day by day, by weekday, by class, learners absent again and again), **Parent engagement**
  (reports opened by parents — counted from this release — parent sign-ins, parent–mentor check-ins, reviews) and
  **Enrolment & income** (admins: enquiry → signed up → paid → still learning per programme, where enquiries came
  from, money in by month and programme, what's owed, paused / cancelled subscriptions, affiliates).
- **Learners at risk → Follow up**: message the parent (to their login and email), tell the class's educators,
  book a parent check-in (opens Parent–Mentor Check-ins with that family picked) or mark followed up with a note.
  The row shows the latest follow-up; "Hide followed up" keeps the list to who still needs someone.
- **Educators**: figure tiles, a bar per standard showing where the team stands, a card per educator who needs
  support (with their profile photo), and a coloured scorecard of every educator against every standard.

**Learner profile.** The banner is two matching cards: the learner's details in an even grid (record dates in its
footer) and **a year of their assessment work**, a square per day like a GitHub graph. Clicking a day lists that
day's work — marked (with its level), waiting for marking, in progress or taken back — with buttons to open the
assessment and its session report ("Session report so far" while some is still to be marked). Staff read the
report over their page.

**"From the teacher"** on reports and marked assessments shows the teacher's photo and name with "Your teacher",
the comment in a speech bubble.

**Educator profile** (admin educator page and the educator's My Profile): tabs (Overview, Standards, Quality &
feedback, Teaching, Training / Public profile, Account) under a strip of key figures, icons per standard and badge,
less wording; email settings grouped by topic.

**TOT.** Trainees still In training are left out of Reports → Educators, the nightly mentor standards run and a
hub check-in's Mentors, as they already were from the Educators list.

### Verify

1. **Reports & Analytics → Overview**: "Needs your attention" lists items; click one — its tab opens. **Trends**,
   **Hubs**, **Growth**, **Attendance**, **Parent engagement** and **Enrolment & income** load.
2. **Learners at risk → Follow up → Mark followed up** with a note: the row shows "Followed up · today".
3. A learner's page: the activity graph sits top right; click a gold square — the day's work with its buttons.
4. As a parent, open a published report; **Parent engagement** then counts it as opened.
5. An educator's page and My Profile open on their tabs; a report's "From the teacher" shows the teacher's photo.

---

## This release (10 Nov 2026) — Parent–mentor check-ins, mentor standards, a new Store, affiliates picked from existing users

**Portal and backend** from `curriculum` (branch `modules`) at `e429883`; **website** from `curriculum-web`
(branch `new`) at `42dc915`. Includes the "9 Nov 2026" release below — if that isn't up yet, these files replace
it: do its database checks and read its "Before you announce affiliates" too.

### Upload in this order

0. **Take a database backup** — two new migrations (five if the 9 Nov release isn't up yet).
1. **Backend** — `backend-deploy.zip` (698 files, 175 migrations), then Restart. Two new migrations, applied on
   Restart:
   - `20261110090000` — parent–mentor check-ins: `mentor_checkin_templates`, `mentor_checkin_rounds`,
     `mentor_checkin_meetings`.
   - `20261110120000` — mentor standards: `mentor_standard_settings`, `mentor_standard_snapshots`.

   Check: `SHOW TABLES LIKE 'mentor_checkin%';` (3 rows) and `SHOW TABLES LIKE 'mentor_standard%';` (2 rows). If
   either is short: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-Beo7YrC_.js`). After the backend.
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index--41MxRD0.js`, 27 pages). Unzip over the old files.

No new cron job, environment variable or npm package. Two existing jobs do a little more: `checkins:process`
(hourly) also sends parent–mentor check-ins' "it's today" notices, and `educators:stats` (nightly) also keeps each
mentor's standing against the mentor standards and tells supervisors who has fallen below one.

**Before the first night:** mentor standards are ON with their suggested values, and "tell their supervisor" is on.
The first nightly run will flag every mentor below a standard at once — many show **Sessions held 0%** where a
class has a timetable but attendance isn't being taken. If that would be noise, in **Settings → Mentor standards**
untick the notice (or switch "Sessions held" off) before then.

### What changed

**Parent–mentor check-ins (Quality & insights → Parent–Mentor Check-ins).** One-to-one meetings between a class's
educators and each family about their child. An admin picks the hub and class — every educator of the class
attends, the families are the parent logins of its learners (brothers and sisters in the class share one meeting;
learners whose parent has no login are listed as left out) — online with a meeting link or in person, an optional
report template (the same editor as QA and hub check-ins), and the dates, days, hours and length. **Draw the
times** puts each family on a free time at random — never sooner than 3 days away, never while an educator teaches
or has another check-in; draw again or swap anyone, then **Publish** (families and educators are told). The parent
sees a pop-up from 3 days before: **Confirm this time**, **Pick another time** (free times only — two families can
never hold the same one), **Join** on the day. Afterwards an educator writes the report (template items, "How the
child is doing", "What was agreed") or marks it missed; the parent reads the whole report and presses **Approve**,
which locks it. The admin sees each class's schedule (confirmed, report due, with parents, approved) and can move
or cancel; educators see theirs in the teacher portal ("Parent check-ins"); the hub's login and supervisors see
the schedule only, never the reports. Emails for these are in Settings → Emails, group "Parent–mentor check-ins".

**Mentor standards (Settings → Mentor standards).** One bar for every mentor: learner retention (80%), parent rating
(4.0★), quality reviews (70%), sessions held (90%), work marked within 72 hours (90%), attendance marked on the
day (95%), learner attendance (80%), learners on track (60%), parent check-ins written up (90%), open parent
concerns (0). Each has a target, a minimum (below it is "Below", between is "Close") and the evidence it needs
("Not enough data yet" until then, never a fail); new mentors have a 90-day grace period. Shown as the first card
of every mentor's performance profile — the mentor sees "Your standards", with what helps — and in **Reports &
Analytics → Educators**: "Meeting every standard" and "Below a standard" totals, a **Needs support** list and an
**Against the standards** table. Hubs never see it; pay is never part of it.

**Affiliates.** **Add affiliate** opens on "Someone already on Digifunzi": search this workspace's parents,
educators, hub logins and staff by name, email or phone and pick one — they keep signing in with their own email
and password. "Someone new" is the typed form, with a note that they set their password from the emailed link.
The Add / Edit and Pay dialogs are a comfortable width instead of the whole screen.

**Profile photo fix.** Saving a photo from the "Adjust your photo" window did nothing — no upload, no message — on
the educator's and the supervisor's My Profile. It now saves, shows at once and says "Your photo is saved".

**Website Store.** A real shopfront: a header with "Shop robots & kits" / "Browse projects" and a featured kit,
the promises (pay your way, pickup or delivery, made for learning, real help), a toolbar that stays in view, cards
with the product photo shown whole and the details under it, and "How buying works". Product and project pages:
the photos with ONE buy panel beside them that stays in view (the second panel is gone), on phones photos → price
and buttons → details, and a buy bar that slides up once the buttons have scrolled away. The cart: clearer lines,
an order summary that stays in view, a checkout bar on phones, suggestions when empty.

### Verify

1. **Settings → Mentor standards** loads with the ten standards. **Reports → Educators** shows Needs support and
   Against the standards; an educator's **My Profile** shows "Your standards" first.
2. **Parent–Mentor Check-ins → Set up check-ins**: a hub, a class (its educators and families appear) → Draw the
   times → Publish. A parent with a check-in in the next 3 days gets the pop-up on signing in; **Pick another
   time** offers only free times.
3. **Affiliates → Add affiliate** → type a parent's name → pick them → Add affiliate: the row says they sign in
   with their own login.
4. Teacher portal → **My Profile** → the photo → Upload photo → **Save photo**: "Your photo is saved" and the new
   photo shows.
5. Website → **Store**: the header and featured kit; open a product — one buy panel; scroll down — the buy bar
   appears; add to cart → the cart page.

---

## This release (9 Nov 2026) — Affiliates with their own sign-in, marked work that reads like a report

One release for everything done on 9 Nov — nothing from that day was uploaded earlier, so these files replace
the separate "9 Nov", "9 Nov, afternoon" and "9 Nov, evening" notes. **Portal and backend** from `curriculum`
(branch `modules`) at `963bedf` (backend code unchanged since `1245213`); **website** from `curriculum-web`
(branch `new`) at `24b881d`. Includes the affiliate work of 6 Nov (never bundled before) — the first release with
affiliates. If the "6 Nov 2026, afternoon" release below isn't up yet, this includes it too (follow its Verify
steps as well).

### Upload in this order

0. **Take a database backup** — three new migrations.
1. **Backend** — `backend-deploy.zip` (684 files, 173 migrations), then Restart. Three new migrations, applied on
   Restart:
   - `20261106210000` — the affiliate tables: `affiliates`, `affiliate_referrals`, `affiliate_commissions`,
     `affiliate_payouts`, `affiliate_settings`.
   - `20261106230000` — on `affiliates`: where they came from, how they'd promote us, when they agreed to the
     terms.
   - `20261109090000` — adds `affiliate` to the `users.role` list (affiliates' own logins).

   Check: `SHOW TABLES LIKE 'affiliate%';` (5 rows) and `SHOW COLUMNS FROM users LIKE 'role';` (the Type ends
   in `'supervisor','affiliate')`). If either is missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-CTRz_EIY.js`). After the backend.
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index-BdiUU7bC.js`, 27 pages). After the backend: the website's
   referral code check and "Become an affiliate" page call the new API.

No new cron, environment variable or npm package.

**Before you announce affiliates:** the programme is ON with these defaults (Affiliates → Settings): 10% of what a
referred family pays, on their first 3 paid periods (one-off purchases once), 14 days before a commission can be
paid out, KSh 500 smallest payout, links count for 30 days, every new affiliate approved by an admin first,
parents / educators may join from their portal, anyone may apply on the website. Change any of it there, or
untick "Referrals earn commission" until you're ready. The **Affiliate Terms** page (`/affiliate-terms`) is DRAFT
wording — replace it before promoting the programme.

### What changed

**Affiliates (Finance → Affiliates).** People who send families to the website earn a share of what those
families pay. A family is credited to an affiliate when they open the affiliate's link (`?ref=CODE` on any
website address) or type the affiliate's code when signing up — Home Learning, Tech Club, bootcamp, pathway plan
and shop sign-ups. Only money earns: a commission is made when a referred family's invoice is paid in full. Tabs:
Affiliates (add, approve, suspend, pay out), Referrals, Commissions, Payouts (mark paid by M-Pesa, bank or cash
with a reference, or as credit on one of the affiliate's own invoices; or reject), Settings.

**Every affiliate signs in.**
- A parent or educator uses the login they already have — **Refer & earn** is in their portal (link, QR code,
  code, WhatsApp share, families referred by first name only, earnings, asking for a payout). They can join from
  there.
- Anyone else gets their own login and signs in as **Affiliate** (Refer & earn + My account). It's made when they
  become active — added by staff, or approved after applying on the website — and their welcome email has a
  **Set your password** link (7 days, sent only to them; staff never see it). A login of another kind under that
  email (a hub's, staff's) gets "Affiliate" added; they choose it at sign-in.
- Staff's **Email sign-in details** on an affiliate's row sends the link again.
- Staff must give an email when adding an affiliate (it's their sign-in); an admin's email is refused.
- Every affiliate page and form (Refer & earn, My account, the admin page, its Settings and dialogs) uses the
  full width of the screen.

**Marked work, laid out like the reports.** A learner opening a marked assessment ("View feedback" in My
Assessments, or "See marked work" from a report) — and a parent viewing their child's — sees it the way reports
look: a score ring with its level word (Early days · Getting started · On track · Strong start) and one sentence;
Doing well / To practise next and Skills for what this assessment checked; each answer with Got it / Partly there
/ Not yet (the marks per question small underneath) and the **teacher's note on that answer** (teachers could
always write these, but learners never saw them before); a project's milestones, work handed in and rubric in
the same cards; From the teacher and What's next with **See my reports**. Surveys say "Answers recorded". **Fix:**
on phones some report cards were narrower than the screen; they now fill it.

**Website.** A referral code field on every sign-up form (filled in from the link), a **Become an affiliate** page
(footer link) and the **Affiliate Terms** page. Package cards: the short summary is plain text, no longer bold.

### Verify

1. Affiliates → **Add affiliate** with an email that has no login → the row says "Signs in as Affiliate · hasn't
   signed in yet"; the welcome email arrives with **Set your password** → set it → sign in → Refer & earn shows
   the link and code.
2. Website: open `https://digifunzi.co.ke/?ref=THATCODE`, then start any sign-up — the referral code field is filled in. Finish a
   sign-up → Affiliates → Referrals lists it.
3. Website → Become an affiliate → apply → Affiliates shows "To approve" → Approve → the applicant gets the
   welcome email with the set-password link.
4. As a learner, My Assessments → a marked one → **View feedback**: the ring, level word and cards show; a
   question the teacher commented on shows the comment under the answer.

---

## This release (6 Nov 2026, afternoon) — Check-in templates and participants, packages with several periods, plan carried to payment

**Portal and backend** from `curriculum` (branch `modules`) at `f1c4e93`; **website** from `curriculum-web`
(branch `new`) at `fddba3f`. Includes the "6 Nov 2026" release below — if that isn't up yet, this replaces it
(follow its Verify steps too).

### Upload in this order

0. **Take a database backup** — three new migrations.
1. **Backend** — `backend-deploy.zip` (676 files, 170 migrations), then Restart. Three new migrations, applied on
   Restart:
   - `20261106150000` — `checkin_templates` (check-in report templates), and on check-ins the template, answers
     and score.
   - `20261106170000` — `checkin_participants`, plus `participants` and `meetingLink` on check-in schedules and
     `meetingLink` on each check-in.
   - `20261106190000` — `periodPrices` on Home Learning, Tech Club and pathway packages (each package's one
     price copied in, so nothing changes until a package is edited).

   Check: `SHOW TABLES LIKE 'checkin_participants';` (1 row), `SHOW TABLES LIKE 'checkin_templates';` (1 row) and
   `SHOW COLUMNS FROM pathway_packages LIKE 'periodPrices';` (1 row). If any is missing: Run JS script →
   `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-CocsxKHh.js`). After the backend.
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index-l-pfZ5_A.js`, 24 pages). After the backend: an older
   backend drops the period a family chooses for a pathway and bills the plan's default one.

No new cron, environment variable or npm package.

### What changed

**Hub check-ins: templates.** Hub Check-ins → **Templates** works like QA's templates (sections of yes / no,
rubric and comment items). A schedule may pick one; the report then needs every scored item answered as well
as highs, lows and resolutions, and the check-in shows its score. Hubs reading their reports see the answers
and score.

**Hub check-ins: who takes part.** When setting up a hub's check-ins the admin picks the people: **our team**
(admins and staff), **the hub** (its own login), **mentors** (educators linked to the hub) and **parents** (of
learners at the hub). Each is told when chosen, gets a notice on the day and the sign-in pop-up from 3 days
before, and the report once it's sent — each in their own portal (educators and parents have a new
**Check-ins** link in the sidebar). They read, never write; the Account Manager and Training Lead still run
the check-in and write the report. Online check-ins take a **meeting link** — Join on the check-in and in the
pop-up.

**Packages with several periods.** Billing → Packages: a Home Learning, Tech Club or pathway package can be
offered weekly, monthly, every 3 months and yearly, each with its own price and extra-child price, and one
"shown first". Daily is no longer offered (an existing daily package keeps billing daily until edited). Staff
pick a family's period on the household / membership form and on a pathway subscription's Change plan.

**Website: plan cards and the period carried to payment.**
- Home Schooling, Estate Tech Club and pathway packages are cards with a **Weekly / Monthly / 3 months /
  Yearly** switch; the price box follows it, with "Save N% compared with paying monthly".
- The pathway and Estate Tech Club list cards show "From …", the periods on offer and **See plans / See
  packages** (the cards in a window, Choose going straight to enrolling).
- The period chosen follows the family: every Enrol on a pathway page carries it, the enrolment keeps the plan,
  period and hub when they go Back or reload, the summary shows "Paid weekly" and the first payment at that
  period, and the invoice is raised for it. **Fix:** until now every website pathway enrolment was billed at
  the plan's default period whatever the family chose.
- The Home Schooling / Tech Club Payment step names the real period ("your first week's payment").

### Verify

1. Billing → Packages → edit a package: the Prices grid shows the four periods; offer two, save; the list shows
   both prices.
2. Website: open that package's page — the card has the switch; switch it, the price changes; Choose → the
   sign-up opens on that period.
3. Website pathway: switch a plan card to another period → Enrol → Plan & hub opens on it; the summary says
   "Paid …"; go Back and forward — still the same.
4. Hub Check-ins → set up check-ins for a hub, tick a mentor and a parent, add a meeting link; the mentor and
   parent see it under **Check-ins** in their portals.

---

## This release (6 Nov 2026) — Issue to chosen learners, checkbox reissue / revoke, attendance unlocked, no blank written answers

**Portal and backend** from `curriculum` (branch `modules`) at `1ee1861`. The website is unchanged since
"5 Nov 2026, night" (below). Includes the "5 Nov 2026, evening" release below — if that isn't up yet, this
replaces it (follow its Verify steps too).

### Upload in this order

0. **Take a database backup** — two new migrations.
1. **Backend** — `backend-deploy.zip` (673 files, 167 migrations), then Restart. Two new migrations, applied on
   Restart:
   - `20261106090000` — removes duplicate copies of assessments that learners were given on top of their
     class's issue (only unstarted copies, or copies whose work can move onto the class issue — no work is
     lost), and adds a key so an attempt can be reissued to a learner only once.
   - `20261106120000` — `assessment_issues.forLearnerIds` (an assessment issued to chosen learners only;
     empty = the whole class, as every issue so far).

   Check: `SHOW COLUMNS FROM assessment_issues LIKE 'forLearnerIds';` (1 row) and
   `SHOW INDEX FROM assessment_issues WHERE Key_name = 'assessment_issues_one_reissue_per_attempt';` (2 rows).
   If the column is missing: Run JS script → `db:migrate`. If only the key is missing, the database already had
   an attempt reissued twice to one learner (the migration skips the key rather than delete anything) — it
   still works; send me the result of
   `SELECT reissuedFromIssueId, learnerId, COUNT(*) FROM assessment_issues WHERE reissuedFromIssueId IS NOT NULL GROUP BY reissuedFromIssueId, learnerId HAVING COUNT(*) > 1;`
2. **Portal** — `index.html` + `assets.zip` (entry `index-CrfYmBPC.js`). **After the backend**: an older backend
   ignores the new "chosen learners" choice and would issue to the whole class.

No new cron, environment variable or npm package.

### What changed

**Issue to chosen learners.** The Issue dialog (teacher portal → Assessments) has a **Who gets it** list:
"Everyone in <class>" is ticked to start with (as before — learners who join later get it too); untick it
and tick learners to issue it to them only. Only they see it, can open it, are on its roster and are asked
for it in their reports — the rest of the class can still finish the session and course. Such an issue shows
"· N chosen" with **Add learners…**; issuing it to everyone later makes it a whole-class issue. Group
assessments always go to the whole class.

**Reissue and Revoke with checkboxes.**
- **Reissue…**: an "Everyone who can have another try" box above a box per learner; learners who can't be
  picked say why. The new attempt replaces the earlier one on the learner's list (their earlier work and the
  educator's feedback stay on the roster's attempt history; an old link to it opens with "Open your new
  attempt").
- **Revoke…** (roster page, and now the Assessments page too instead of a yes/no box): "Everyone in the
  class" (the assessment comes off the class — learners who join later don't get it either) or tick learners
  (only theirs; Give it back undoes it).

**Which work counts — one rule** for reports, competencies, Progress Arc and Reports & Analytics: only work on
an assessment still issued and not revoked for the learner, and only their latest attempt when reissued.
Revoked work and replaced attempts no longer count in competencies or analytics. Work counts only in the
session it was issued for. After **revoking for everyone**, that session can be issued again or marked not
submitted (it no longer sits as "needs grading" with nothing to mark).

**Written answers can't be handed in blank.** Short answer, long answer, essay, reflection, scenario,
practical task and open-ended questions: Submit stays greyed with "Write your answer to question N…", and each
blank one is marked "Answer needed" (Save still works). Not enforced once a time limit has run out, nor for a
survey's open questions or uploads.

**Attendance has no lock.** A past session can be marked late, and saved attendance corrected (**Save
changes**); only future days are refused. A session Year Completion closed as "not marked" counts as taken
once its attendance is marked.

**Class names.** The teacher portal names a class with its stream — Home Learning classes show the child:
"Issue … to Crib · Derrick Maina" instead of several identical "Crib" buttons.

### Verify

1. Educator → Assessments → Issue on an assessment: untick "Everyone", tick one learner, Issue → the button
   shows "· 1 chosen". Sign in as that learner: it's listed; as another learner of the class: it isn't.
2. Roster → **Reissue…** → tick one learner whose work is marked → as that learner, only the new attempt is
   on the list.
3. Roster → **Revoke…** → tick one learner → gone from their list; Give it back restores it.
4. As a learner, open an assessment with a written question, leave it blank: Submit is greyed with the
   question number; type an answer → Submit works.
5. Educator → Attendance → go back to a past session day: the roster can be marked and saved; open a saved
   day, change a mark, **Save changes**.
6. A Home Learning educator's Assessments page: each child's class has its own name.

---

## This release (5 Nov 2026, night) — Website only: pathway pages and enrolment redesigned

**Website only** from `curriculum-web` (branch `new`) at `278b4e8`. Portal and backend unchanged since
"5 Nov 2026, evening" (below) — if that isn't up yet, deploy it first.

### Upload

**Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index-BCin96aU.js`, 24 pages). Unzip over the old files: the
stage folders under `pathways/<pathway>/<stage>/` are no longer in the zip — delete them if they're still
on the server (an old address still works: it opens the pathway with that stage chosen).

No backend, cron or environment change.

### What changed

- **Pathway page:** the stages run down the left; choosing one shows its courses on the right at once (an
  accordion on a phone), with **Enrol** for that stage. The side price card, "How enrolling works" and
  "Where it runs" are gone; once the top Enrol button scrolls away, a price + Enrol bar slides up.
- **Plans** are a price list — a row per plan (name, summary, features, price, Choose plan), not cards.
- **Stage pages retired:** `/pathways/<pathway>/<stage>` opens the pathway with that stage chosen; stage
  pages are no longer pre-rendered or in the sitemap.
- **Enrol is a checkout:** "Enrol in <pathway>", one step bar (Learner → Quick quiz → Plan & hub → Your
  details → Pay), a summary beside it (plan, stage, hub, first payment), the date of birth answered with the
  learner's stage straight away, and "Take the quick quiz" / "Skip the quiz" as a choice.

### Verify

1. Open a pathway: stages on the left; click another stage — its courses change at once; Enrol on it opens
   the checkout.
2. On a phone: the stages are an accordion; the price + Enrol bar sits at the bottom.
3. Enrol: type a date of birth — the stage appears under it and in the summary; skip the quiz → Plan &
   hub; choose a hub → the summary shows it. (Stop before paying.)

---

## This release (5 Nov 2026, evening) — TOT learner sign-in, parent feedback on mentors, educator performance profiles, a foldable admin menu

**Portal and backend** from `curriculum` (branch `modules`) at `107d72a`; **website** from `curriculum-web`
(branch `new`) at `29790ac`. Includes the "5 Nov 2026, afternoon" and "5 Nov 2026" releases below — if those
aren't up yet, this replaces them (follow their Verify steps too).

### Upload in this order

0. **Take a database backup** — two new migrations.
1. **Backend** — `backend-deploy.zip` (669 files, 165 migrations), then Restart. Two new migrations, applied on
   Restart:
   - `20261105120000` — `mentor_reviews` and `mentor_review_settings` (parent feedback on mentors).
   - `20261105150000` — the educator's About / publishing columns on `teachers` (`profileAbout`,
     `profileAboutDraft`, `profileOptIn`, `profilePublic`, `profileSlug`, …), and the tables
     `educator_stats` and `mentor_requests`.

   Check: `SHOW TABLES LIKE 'mentor_review%';` (2 rows), `SHOW TABLES LIKE 'educator_stats';`,
   `SHOW TABLES LIKE 'mentor_requests';`, `SHOW COLUMNS FROM teachers LIKE 'profile%';` (8 rows). If any is
   missing: Run JS script → `db:migrate`.
2. **Portal** — `index.html` + `assets.zip` (entry `index-D__csP-7.js`).
3. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (entry `index-DHg07yHV.js`).

**New cron (nightly, e.g. 02:30):** `npm run educators:stats` — recounts every educator's profile figures.
Without it they still refresh when a profile is opened (if older than 6 hours) and straight away when a QA
report is sent. No new environment variables, no new npm package.

### What changed

**TOT learners have their own sign-in.**
- An educator still *In training* signs in only as a **TOT learner** (the learner portal, their invoices
  inside it); they can't switch to an empty educator side.
- An *Active* educator who also holds a place in a TOT class chooses Educator or TOT learner at sign-in and
  can switch in the header. An educator with no TOT place sees only the educator side.
- Admins: **Learners → TOT learners** lists them; each opens on the usual learner page. In-training-only
  educators no longer appear in educator lists; educators who are both appear in both.
- Old "My learning" links in the teacher portal now open the same page as the TOT learner.

**Parent feedback on mentors.**
- Parents rate each educator teaching their child (and TOT learners rate their trainers): overall stars,
  each aspect, a comment, consent to quote it on the website, and an optional conduct concern. Asked after 3
  sessions; they are asked mid-course (after 6) and when the final report is published; editable 14 days.
- Concerns go only to the admins and the supervisor. Educators see averages and comments without names, only
  from 3 reviews; hubs see averages only (switchable).
- Settings → **Parent feedback** sets the aspects and the thresholds. Reports & Analytics → **Parent feedback**
  tab (admins).
- The website's "What parents and schools say" shows featured, consented comments (admin: "Put on website").

**Educator performance profile.**
- Each educator's page (admins, staff, supervisor, hub) and the educator's own **My Profile** show their
  performance worked out from the records — nothing typed in: verified hours, sessions, learners, courses
  taught, reliability, parent rating, quality reviews, feedback speed, outcomes, badges and growth tips. Pay
  is never shown.
- The page starts with **At a glance** (a summary in words and four core scores), then quality reviews,
  parents, teaching, badges.
- **Quality reviews add up**: an all-time average over every visit, the running average after each visit, a
  chart of every visit, and each area averaged across all visits, with the change since the first visit.
- **Public profile (opt-in):** the educator writes an About and ticks Share; an admin publishes it from the
  educator page's **Public profile** card (or sends it back with a note). It then has a link and QR code
  (`/public/educators/<name>` on the portal — no sign-in), and parents find it under **Find a mentor**
  (with "Ask for …", which goes to the admins). Contact details, pay and QA detail are never public.
- Teacher portal: "My educator profile" and "My Profile" are one page — **Overview · Public profile ·
  Teaching · Account**.
- Reports & Analytics → **Educators** tab (admins).

**Admin menu is a foldable tree.** Sections (Teaching & learning, People, Programmes, Finance, Quality &
insights), each item opening to its own tabs; Settings at the bottom; folding is remembered. Staff only see
what their role allows.

### Verify

1. Sign in as an In-training TOT educator: only the TOT learner portal, no role switch. An Active educator
   with a TOT place: asked which role at sign-in.
2. Admin → Learners → **TOT learners** lists them.
3. As a parent whose child has attended 3 sessions: **Mentor feedback** in the sidebar; leave a review.
4. Admin → an educator's page: **Performance profile** with At a glance first; **Public profile** card.
5. Educator → **My Profile**: four tabs; Public profile → write an About, tick Share, Save → admin sees
   "Waiting for approval" and can Publish; the link opens without signing in.
6. Send a QA report for an educator: their profile's quality figures change at once.
7. Website home page: "What parents and schools say" still shows (featured parent comments appear once an
   admin puts one on the website).

---

## This release (5 Nov 2026, afternoon) — Two people on one browser: a tab never shows one account while acting as another

**Portal and backend** from `curriculum` (branch `modules`) at `480b3dc`. No website change. Includes the
"5 Nov 2026" release below (reissue and revoke for chosen learners) — if that isn't up yet, take a database
backup first and follow its notes too (one migration).

### Upload in this order

1. **Backend** — `backend-deploy.zip` (654 files, 163 migrations), then Restart. No new migration since
   "5 Nov 2026".
2. **Portal** — `index.html` + `assets.zip` (entry `index-0Y-LN6gI.js`).

No new cron, no new environment variables, no npm package.

### What changed

**A learner saw "No learner profile linked yet" although their record was fine.** Every tab of a browser
shares one sign-in. A child signed in on one tab, someone else (an educator, the hub, a parent) then
signed in on another, and the child's tab kept showing the child while everything it asked for ran as
the other person — so it found no learner record.
- When anyone signs in, the browser's other portal tabs showing a different account reopen as the new
  sign-in. A tab coming back into view also checks who it's really signed in as.
- Right after signing in, the portal checks which account the browser actually holds; if the browser kept
  an older sign-in, the tab keeps its own, and the server now prefers it.
- Signing out (or switching role) in such a tab no longer signs the other person out.

Nothing changes for anyone signing in on their own device. On a shared device, the second person should
use a private window or another browser so each keeps their own sign-in.

### Verify

1. In one browser, tab 1: sign in as a child (username). Tab 2 (open on the sign-in page before that):
   sign in as an educator. Tab 1 reloads into the educator's account — it never shows the child with
   "No learner profile linked yet".
2. Sign out in tab 2: tab 1 is signed out too, as before.

---

## This release (5 Nov 2026) — Reissue and revoke for chosen learners; reissued work shows for marking

**Portal and backend** from `curriculum` (branch `modules`) at `ce4373c`. No website change — the website
zip is not rebuilt. Includes the "4 Nov 2026, late" release below — if that isn't up yet, follow its notes too.

### Upload in this order

1. **Take a database backup** — one new migration.
2. **Backend** — `backend-deploy.zip` (654 files, 163 migrations), then Restart. The migration
   `20261105090000_create_assessment_revocations` adds a new `assessment_revocations` table (an assessment
   revoked for chosen learners). Additive only — check `SHOW TABLES LIKE 'assessment_revocations';` and run
   Run JS script → `db:migrate` if it's missing.
3. **Portal** — `index.html` + `assets.zip` (entry `index-B2FTB2vZ.js`).

No new cron, no new environment variables, no npm package.

### What changed

**Reissued work now reaches the educator** (it used to be handed in and then never shown for marking)
- The assessment's roster shows each learner's latest attempt ("Attempt 2"), with the earlier attempt
  still readable; marking happens there as usual.
- Needs Grading (My Assessments) tags it **Reissue** (it said "Diagnostic") and opens the roster on that learner.
- Handing in a reissued attempt notifies the class's educator; the notification opens the roster on that learner.
- Work already handed in on a reissue (before this release) shows up straight away — nothing to fix by hand.

**Reissue to chosen learners** — roster → **Reissue…**: tick learners, optional due date and time limit.
Only learners whose latest attempt is marked can be picked; the rest say why (not handed in yet, waiting
to be marked, a reissue already waiting, revoked). Each learner picked gets a bell notice.

**Revoke for chosen learners** — roster → **Revoke…** (or "Revoke for [name]…" under a learner):
for chosen learners or for everyone in the class.
- For chosen learners: it leaves only their list and course pages; it can't be opened, handed in or
  marked; it stops counting in their reports and analytics and is no longer required of them, so their
  session and course can still finish. Their work is kept — **Give it back** on their roster row restores it.
- For everyone: as before, and now any reissues made from it go too (they used to stay on learners' lists).
- Group assessments are revoked for the whole class only, and never reissued to one member.

Also: reissued observations and project milestones can be recorded; a report counts the latest released
attempt of each assessment, not every attempt.

### Verify

1. Teacher portal → My Assessments → open an assessment with marked work → **Reissue…**: unmarked
   learners can't be ticked and say why; reissue to one learner.
2. As that learner: the assessment appears again ("Reissued — another attempt"); hand it in.
3. As the educator: a "Reissued work to mark" notification; Needs Grading shows it tagged **Reissue**;
   **Grade →** opens the roster on that learner, on Attempt 2.
4. Roster → **Revoke…** → For chosen learners → one learner: their row says Revoked and it's gone from
   their My Assessments; **Give it back** brings it back.

---

## This release (4 Nov 2026, late) — Reports & Analytics; learner reports anyone can read

**Portal and backend** from `curriculum` (branch `modules`) at `dc30a97`. **Website** from
`curriculum-web` (branch `new`) at `d4bb480` — no website code changes, rebuilt against today's API
(`digifunzi-co-ke-dist.zip`, 30 pages). Includes the "4 Nov 2026, evening" release below — if that isn't up yet,
follow its notes too (plans before the website).

### Upload in this order

1. **Take a database backup** — one new migration.
2. **Backend** — `backend-deploy.zip` (652 files, 162 migrations), then Restart. The migration
   `20261104160000_reports_home_note` adds an optional `reports.homeNote` column. Additive only.
3. **Portal** — `index.html` + `assets.zip` (entry `index-dzWrr2Sy.js`).
4. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke (optional this time: nothing changed in its code). It has 30 pages, not 38: the live API
   no longer lists **Artificial Intelligence and Data** or **Digital Exploration** (a pathway is only on the
   website while it is shown and has a published plan — Billing → Packages → Pathway plans). Once they
   have plans, rebuild the website so their pages are pre-rendered.

No new cron and no new environment variables.

### What changed

**Learner and parent reports** (session and course reports, on screen, printed and as PDF)
- One score ring with a plain level word — *Early days · Getting started · On track · Strong start* —
  and one sentence saying how it went ("You're getting the hang of…" for the child, the child's name
  for a parent). Families no longer see raw marks like "28.8 / 49.6".
- *Doing well* and *To practise next*, the teacher's comment in its own card, an optional **How to
  help at home** note, skills per competency (tap for each indicator), the work with "See marked
  work", and *What's next* (session N of M, the next session, Continue the course).
- Educators: the report page shows exactly what the family sees, a **Show marks** switch for staff,
  and a "How to help at home" box beside the comment (draft course reports).

**Reports & Analytics** (admin Reports and the hub's Reports page)
- New tabs beside the Overview: **Logins & engagement**, **Time to task**, **Assessments**,
  **Competencies** and **Learners at risk**, with one filter bar (period, hub, curriculum, class,
  course, stage, pathway, gender) and CSV on every table.
- Hubs see their own hub only, and educator figures only as totals. Staff need the Reports permission.
- Worked out from what the system already records — nothing to set up. Sign-in figures start from
  when the Activity log began; on-time / missed rates only count work issued with a due date.

**Colours** — reports and analytics use the system colours (gold, light sky, mid blue, navy).

### Verify

1. Learner portal → My Reports → open a session report: a ring with a level word, no "x / y" marks.
2. Teacher portal → Course Reports → open one → tick **Show marks**: marks appear; untick: gone.
3. Admin → Reports → **Learners at risk** (Last 12 months): a list with reasons; a name opens the
   learner. **Logins & engagement** shows sign-ins per day.
4. Hub portal → Reports → **Assessments**: only that hub's classes appear in the Class filter.

---

## This release (4 Nov 2026, evening) — Pathways sold by subscription; TOT sign-ups refined; QA on phones

**Portal and backend** from `curriculum` (branch `modules`) at `e2c55a2`. **Website** from
`curriculum-web` (branch `new`) at `d4bb480` — `digifunzi-co-ke-dist.zip`. Includes the "4 Nov 2026" release below.

### Upload in this order

1. **Take a database backup** — two new migrations.
2. **Backend** — `backend-deploy.zip` (640 files, 161 migrations), then Restart. The migrations run on
   start: `20261104090000_teacher_status_in_training` (educators get an "In training" status) and
   `20261104130000_create_pathway_subscriptions` (pathway plans, subscriptions, per-pathway access,
   `billing_invoices.pathwaySubscriptionId`, a `pathway_subscription` invoice type). Additive only.
3. **Portal** — `index.html` + `assets.zip` (entry `index-BcIc4pZJ.js`).
4. **Website** — `digifunzi-co-ke-dist.zip` to https://digifunzi.co.ke. Upload it **after** the backend: from now on the website lists
   only pathways that have a published plan (see below), and it reads that from the new backend.

No new cron: the hourly `npm run billing:process` now also raises pathway subscription invoices, pauses
subscriptions unpaid past the grace days and releases unpaid sign-ups. Optional environment variables
(both default 14): `PATHWAY_UNPAID_RELEASE_DAYS` (a pathway sign-up never paid is cancelled after this
many days) and `TOT_UNPAID_RELEASE_DAYS` (the same for website TOT sign-ups).

> **Before the website goes up, make each pathway's plan.** Only pathways with a published plan are on
> the website now; the rest disappear from it until they have one. Billing → Packages → **Pathway
> plans** → New package → choose the pathway, its picture and hubs, the price and period → tick
> "Show on the website". The old one-off pathway price (Settings → Pathways → Price) is gone.
>
> The website zip was pre-rendered against the API as it is deployed now. Its pages correct themselves
> as they load once the new backend is up; for search engines to see the plans straight away, ask for
> the website to be rebuilt after the backend is deployed.

### What changed

**Pathways sold by subscription**
- **Plans** in Billing → Packages → Pathway plans, like the Home Learning and Tech Club packages: a
  price per week, month, quarter or year, children included and an extra-child price. The plan's form
  chooses the pathway (a dropdown) and its website picture and hubs. A pathway is on the website only
  while it has a published plan — there is no "enquiries only" pathway any more.
- **The website** shows "From KSh … / month" and the plans on a pathway's page. Enrol: plan and hub →
  details → payment. After the diagnostic, the enrolment sits beside the result (under it on a phone).
- **Access is per pathway.** Paying opens every stage's courses for the children on it — no class
  needed (a hub class is optional). Invoices are raised every period automatically; an unpaid period
  pauses the subscription after the grace days (Settings → Payments): its courses lock, progress is
  kept, the account and any class stay open, and that unpaid invoice is cancelled. Renew starts a new
  period from today.
- **Pathway Subscriptions** page (sidebar) for staff: pause, cancel, switch on, change plan from the
  next period, invoice now. Children see their pathways on My Courses (open or locked); parents see
  theirs on their home page with Pay / Renew.
- **Removed:** the one-off pathway price in Settings → Pathways (whole / per course). One-off invoices
  issued before this release still switch their children on when paid, and give the pathway for good.
- Settings → Pathways is a read-only directory again (the website settings moved to the plans).

**Training of trainers (TOT)**
- Educators see their training invoice and receipts in My learning → My invoices (the email links work).
- A website TOT sign-up creates an educator **In training**: they sign in and learn, but can't be given
  classes until an admin presses **Make Active**. Admins are told when they finish their training.
- Unpaid TOT sign-ups are released after 14 days (invoice cancelled, place freed, enquiry closed, the
  educator told). An educator already training who signs up again only gets their new place once paid.
- Sign-ups join the cohort class for their stage when the curriculum's cohorts are tied to stages.
- "Run at a Hub" lists hubs on the bootcamp's curriculum first and warns about any other.

**Also**
- A learner in a bootcamp class gets only the bootcamp's pathways (no extra pathway beside theirs).
- A curriculum pathway's courses can only be chosen from the curriculum's version.
- The QA report, review form and QA lists fit phones (nothing runs off the side; tabs wrap).

### Verify

1. Billing → Packages → Pathway plans → New package → choose a pathway → its picture and hubs show →
   save with "Show on the website" → the website's Pathways page lists that pathway with its price.
2. On the website, enrol on it (skip the diagnostic) → plan & hub → details → the Payment step.
   Record the payment in Billing → the child signs in → My Courses shows the pathway's courses, open.
3. Pathway Subscriptions shows the family as Active with "Courses open until …".
4. Settings → Pathways has no price or website controls.

---

## This release (4 Nov 2026) — Deleting inside a copied curriculum only changes the copy

**Portal and backend** from `curriculum` (branch `modules`) at `b744c88`. **Website** unchanged —
the "3 Nov 2026, last" release's `digifunzi-co-ke-dist.zip` (web `1e4ed48`) stands; no need to upload it again.
Includes every 3 Nov release below — if those aren't uploaded yet, upload this one instead (database
backup first; the 3 Nov late release adds a migration).

### Upload in this order

1. **Backend** — `backend-deploy.zip` (632 files, 159 migrations — no new migration in this one),
   then Restart.
2. **Portal** — `index.html` + `assets.zip` (entry `index-Bu8lb6wM.js`).

No environment variable, no cron, no npm package.

### What changed

- **Developmental stages can be deleted from a duplicated curriculum.** A stage's own parts — its part
  of each pathway (that pathway's courses for the stage) and its performance bands — are deleted with
  it, in that curriculum only; the confirmation says so. It's still refused when learners are placed at
  it, in its bands or on its pathways, when diagnostics were issued for it, or a bootcamp runs its
  pathways.
- **Deleting a whole curriculum keeps assessments still in use.** Its assessments attached to a course
  session (courses are shared with the curriculum it was copied from) or already issued stay; only its
  unused ones are deleted.
- A copy shares its courses and assessments with the original — editing those changes both;
  everything else (stages, pathways, bands, levels, types, competencies, versions) is its own.

### Verify

1. Duplicate a curriculum → in the copy, Competencies → Developmental stages → delete one → the
   confirmation explains what goes → it's deleted; the original still has it.

---

## This release (3 Nov 2026, last) — Educators enrol on TOT bootcamps online: diagnostic, details, payment

**Portal and backend** from `curriculum` (branch `modules`) at `3aaad60`. **Website** from
`curriculum-web` (branch `new`) at `1e4ed48`. Includes every 3 Nov release below — if those aren't
uploaded yet, upload this one instead (database backup first; the late release adds a migration).

### Upload in this order

1. **Backend** — `backend-deploy.zip` (632 files, 159 migrations — no new migration in this one),
   then Restart.
2. **Portal** — `index.html` + `assets.zip` (entry `index-2W9OMsVn.js` — unchanged since the late release).
3. **Website** (digifunzi.co.ke) — `digifunzi-co-ke-dist.zip`, after the backend (its TOT Enrol calls the new endpoint).

No environment variable, no cron, no npm package.

### What changed

- **A TOT bootcamp's Enrol is a real sign-up.** The educator gives their date of birth, takes the
  short diagnostic for their stage (they can skip it), sees their result, then gives their details
  (name, email, phone, where they teach, a password) and pays — the same Payment step families get.
- It creates their **educator account and login** (an existing Digifunzi account uses its own
  password), their **place in the bootcamp's TOT class** at the hub they chose, an **enquiry** (they
  show in the bootcamp's Learners & parents) and **one invoice billed to them**. The diagnostic goes
  on their record and places them at the course their score earns. **Paying switches their training
  on** — until then My learning is view-only.

### Set up before taking sign-ups

Each TOT bootcamp needs **dates, a price and a hub run** (Run at a hub). For the diagnostic step, its
TOT curriculum's pathways need **stages whose age ranges cover your educators** (for example one stage
of 15–100) with a **website diagnostic switched on** — without one the educator goes straight to the
details.

### Verify

1. A TOT bootcamp on the website → Enrol → date of birth → diagnostic (or Skip) → details → payment.
2. In the portal: the new educator appears under Educators, with a Training (TOT) card; the enquiry
   is in Enquiries; the invoice is in Billing.
3. Record a payment on that invoice — their training is switched on.

---

## This release (3 Nov 2026, late) — TOT bootcamps take any age; "Who it's for" now saves

**Portal and backend** from `curriculum` (branch `modules`) at `97fa17a`. **Website** from
`curriculum-web` (branch `new`) at `f3f59cb`. Includes every 3 Nov release below — if those aren't
uploaded yet, upload this one instead (database backup first).

### Upload in this order

1. **Database backup** — one new migration.
2. **Backend** — `backend-deploy.zip` (631 files, 159 migrations), then Restart. The migration
   (`20261103110000`) sets bootcamps marked TOT to ages 15–100 on Restart; check with
   `SELECT name, ageMin, ageMax FROM bootcamps WHERE audience = 'educators';` and run Run JS script →
   `db:migrate` if they still show their old ages.
3. **Portal** — `index.html` + `assets.zip` (entry `index-2W9OMsVn.js`).
4. **Website** (digifunzi.co.ke) — `digifunzi-co-ke-dist.zip`.

No environment variable, no cron, no npm package.

### What changed

- **TOT bootcamps take any age.** With "Who it's for" set to **Educators (TOT)**, the bootcamp form
  shows "Any age (15–100)" instead of the age boxes, and the bootcamp is always saved as 15–100. The
  website shows **"For educators"** instead of an age range. Learners' bootcamps keep their own range
  (now allowed up to 100).
- **Fix: "Who it's for" now saves.** In the earlier 3 Nov bundles the bootcamp form dropped it, so a
  bootcamp marked Educators (TOT) was saved for learners (and a TOT curriculum then refused). After
  uploading, open any bootcamp you meant as TOT and check its "Who it's for".

### Verify

1. Events → New bootcamp → Educators (TOT): the age boxes are replaced by "Any age (15–100)"; save
   and reopen — still Educators (TOT).
2. The website's page for a TOT bootcamp says "For educators".

---

## This release (3 Nov 2026, night) — Session reports as each assessment is marked; revoking issued work; modules when issuing

**Portal and backend** from `curriculum` (branch `modules`) at `7e0b4a8`. **Website** from
`curriculum-web` (branch `new`) at `60d8778` (unchanged — rebuilt with today's content). Includes
"This release (3 Nov 2026, evening)" and "This release (3 Nov 2026)" below — if those aren't
uploaded yet, upload this one instead (database backup first; the morning release adds two
migrations).

### Upload in this order

1. **Backend** — `backend-deploy.zip` (630 files, 158 migrations — no new migration in this one),
   then Restart.
2. **Portal** — `index.html` + `assets.zip` (entry `index-CT4WRxbI.js`).
3. **Website** (digifunzi.co.ke) — `digifunzi-co-ke-dist.zip`.

No environment variable, no cron, no npm package.

### What changed

- **Session reports follow each mark.** A learner's session report appears the moment one of the
  session's assessments is marked (or auto-marked when they hand it in), and updates as each further
  one is marked; while some are still to come it says "N more still to be marked". No page has to be
  opened first any more.
- **A session only counts as finished when all its assessments are marked** (or marked "Not
  submitted") — the course's final report, certificates, course progress and educator claims all
  still wait for that.
- **Revoke an issued assessment.** Educators: **Revoke** beside the class's roster on the
  Assessments page, or **Revoke this assessment** on the roster page. It disappears from every
  learner's assessments; work already handed in is kept but no longer counts in their reports.
- **Modules when issuing.** The educator's Assessments page orders sessions by module, with a
  **Module** picker and the module name on each session and in the Issue confirmation.

### Verify

1. Issue a session's assessment, have a learner hand it in, mark it — the learner's Reports show the
   session report straight away (with "still to be marked" if the session has more).
2. Revoke an issued assessment — it's gone from the learner's Assessments.
3. A course with modules: the Assessments page shows the Module picker.

---

## This release (3 Nov 2026, evening) — Sign in from any browser; Home Learning educators; any meeting link; TOT loop closed

**Portal and backend** from `curriculum` (branch `modules`) at `37abdaa`. **Website** from
`curriculum-web` (branch `new`) at `60d8778` (unchanged since the morning release — rebuilt with
today's content). Includes "This release (3 Nov 2026)" below — if that isn't uploaded yet, upload
this one instead (database backup first; that release adds two migrations).

### Upload in this order

1. **Backend** — `backend-deploy.zip` (630 files, 158 migrations — no new migration in this one),
   then Restart.
2. **Portal** — `index.html` + `assets.zip` (entry `index-OBAzbK9P.js`).
3. **Website** (digifunzi.co.ke) — `digifunzi-co-ke-dist.zip`.

No environment variable, no cron, no npm package.

### What changed

- **Signing in works in any browser.** A parent whose browser blocks site data got "Failed to read
  'localStorage'… Access is denied" and couldn't sign in. Now the portal never trips over blocked
  storage, and a browser that won't keep the sign-in cookie still signs the person in, quietly,
  and keeps them signed in after a refresh. Nothing to do for anyone.
- **Home Learning educators see their courses.** Course Content, Assessments, the Dashboard and
  Reports took courses from the hub's curriculum — the Home Learning hub has none of its own, so they
  showed "This hub hasn't been assigned a curriculum yet". Each class now uses its own curriculum.
  A Home Learning educator no longer appears twice under "My Teachers & Mentors".
- **Any meeting link is accepted** on the hub form and Edit class — scheduled or instant Meet,
  Zoom, Teams. Meet links with a code are saved in the standard form. (Note: `meet.google.com/new`
  starts a separate meeting for each person who clicks it.)
- **TOT:**
  - No qualifications. A TOT certificate no longer limits which courses an educator may be given.
  - The supervisor is told when work is handed in (in the portal and by email); with no
    supervisor, the admins are.
  - The educator's Training card has **Publish report** once a course's work is all marked, which
    issues the certificate. Admins can **Withdraw** an educator from a TOT class (nothing deleted)
    and **Enrol again**.
  - Educators in training no longer appear in hub learner lists.

### After uploading — once, in phpMyAdmin

Educators may already be restricted by earlier TOT certificates. List them:

```sql
SELECT firstName, lastName, email, qualifiedCourseIds FROM teachers
WHERE qualifiedCourseIds IS NOT NULL AND JSON_LENGTH(qualifiedCourseIds) > 0;
```

If none of those were set on purpose, clear them:

```sql
UPDATE teachers SET qualifiedCourseIds = JSON_ARRAY()
WHERE qualifiedCourseIds IS NOT NULL AND JSON_LENGTH(qualifiedCourseIds) > 0;
```

### Verify

1. Sign in as a parent, then refresh — still signed in.
2. As a Home Learning educator: Course Content and Assessments list the child's courses.
3. Edit a class → paste a Meet link with capitals (`https://meet.google.com/ABC-DEFG-HIJ`) — it saves.
4. An educator in training hands in work → their supervisor gets "Training work to mark".

---

## This release (3 Nov 2026) — Sign-in no longer locks everyone out; new pathway pages; TOT bootcamps

**Portal and backend** from `curriculum` (branch `modules`) at `7b245d8`. **Website** from
`curriculum-web` (branch `new`) at `60d8778`. Includes every 2 Nov release below — if those aren't
uploaded yet, upload this one instead (database backup first).

**Urgent on Live:** if people are being told "Too many login attempts" right now, Setup
Node.js App → **Restart** clears it at once (the counts are kept in memory). Uploading this backend
stops it happening again.

### Upload in this order

1. **Database backup** — two new migrations.
2. **Backend** — `backend-deploy.zip` (629 files, 158 migrations), then Restart. The migrations run on
   Restart; check `SHOW COLUMNS FROM bootcamps LIKE 'audience';` and
   `SHOW COLUMNS FROM pathway_templates LIKE 'websiteImage';` and run Run JS script → `db:migrate` if
   either is missing.
3. **Portal** — `index.html` + `assets.zip` (entry `index-NlLbKcFS.js`).
4. **Website** (digifunzi.co.ke) — `digifunzi-co-ke-dist.zip`, after the backend (its pathway cards use the new picture and towns).

No environment variable, no cron, no npm package. (`TRUST_PROXY` can still stay unset — the sign-in
limits no longer depend on it.)

### What changed

- **Sign-in no longer locks everyone out.** Behind the hosting's web server every person looked like
  one address, so 20 failed sign-ins by anyone in 15 minutes locked every account ("Too many login
  attempts"). Failed sign-ins are now counted per account: only the account that keeps getting its
  password wrong waits 15 minutes. Same for forgot / reset password and the website's parent sign-in.
- **Website pathway pages, redesigned.** The list has a "My child is [age]" picker and cards with a
  picture, ages, stages, towns and price. A pathway's page shows its stages as a row — choosing one
  shows its courses on the page — plus "How enrolling works", the hubs, and one Enrol button that stays
  in view (a bar along the bottom on a phone). Stage pages match.
- **A picture per pathway:** Settings → Pathways → On the website → Picture (optional — without one the
  website uses the pathway's first course cover).
- **TOT bootcamps.** A bootcamp now says who it's for — Learners or Educators (TOT). The form lists only
  the matching curricula and refuses a mismatch; Events shows a "TOT · Educators" badge and a filter.
  Bootcamps already linked to a TOT curriculum become TOT bootcamps on Restart. On the website a TOT
  bootcamp shows "Contact us to join" (its online sign-up isn't built yet) and the children's sign-up
  refuses it.
- **Bootcamp and competition forms** run the full width of the screen and stack on a phone.

### Verify

1. Sign in with a wrong password for one account a few times, then sign in to another account — it
   works.
2. Events → Bootcamps: the "All bootcamps / For learners / TOT (educators)" filter; open a bootcamp's
   Edit — "Who it's for" under the name.
3. Website → Pathways: pick an age; open a pathway, choose a stage — its courses show below.

---

## This release (2 Nov 2026, final) — The diagnostic inside enrolling; priced pathways without hubs ticked still enrol

**Portal and backend** from `curriculum` (branch `modules`) at `0727eb1`. **Website** from
`curriculum-web` (branch `new`) at `916c0bd`. Includes "This release (2 Nov 2026, night)" below and
every earlier 2 Nov release — if those aren't uploaded yet, upload this one instead (database backup
first; the night release adds three migrations).

### Upload in this order

1. **Backend** — `backend-deploy.zip` (627 files, 156 migrations — no new migration in this one),
   then Restart.
2. **Portal** — `index.html` + `assets.zip` (entry `index-BDPOXqTr.js`).
3. **Website** (digifunzi.co.ke) — `digifunzi-co-ke-dist.zip`.

No environment variable, no cron, no npm package.

### What changed

- **The diagnostic is part of enrolling.** The pathway and stage pages no longer have their own
  "Take the diagnostic" button. Every pathway Enrol (Enrol & pay, Enrol here, a stage's Enrol) starts
  with the learner's date of birth, then — if there's a diagnostic for their age — the short quiz
  (with "Skip — do it after enrolling instead") and its result, then the enrolment (hub → details →
  payment for a priced pathway; the enquiry otherwise). The result places the learner at the course it
  earns, and the name, date of birth and parent details typed for it carry over. From a stage page it's
  that stage's diagnostic and ages.
- **A priced pathway with no hubs ticked still enrols and takes payment.** It used to fall back to an
  enquiry. With none ticked it now offers the hubs that teach its curriculum (or every active hub if
  none do); ticking hubs in Settings → Pathways → On the website still chooses them exactly.

### Verify

1. A priced pathway → Enrol & pay: date of birth first, then the diagnostic (if any) with Skip, then
   choose a hub → details → payment.
2. A stage page → Enrol: the intro names that stage and its ages.

---

## This release (2 Nov 2026, night) — Pathways in Settings as they really are; on the website at chosen hubs, priced and paid online

**Portal and backend** from `curriculum` (branch `modules`) at `1d381e9`. **Website** from
`curriculum-web` (branch `new`) at `1b191d6`. Includes every earlier 2 Nov release; if any of them
isn't uploaded yet, upload this one instead and read their notes. **Take a database backup first.**

### Upload in this order

1. **Backend** — `backend-deploy.zip` (627 files, 156 migrations), then Restart. Three new
   migrations, applied on Restart:
   - `20261102140000_backfill_pathway_catalogue.js` — adds a Settings pathway entry for every
     pathway a curriculum uses that had none (additive only);
   - `20261102150000_add_website_settings_to_pathway_catalogue.js` — `pathway_templates.websiteVisible`
     (starts ON for every pathway, so the website shows exactly what it shows today) and `websiteHubIds`;
   - `20261102160000_pathway_pricing_and_enrolment.js` — pathway prices (start at "No price") and a
     `pathway` invoice type (appended to the existing list).
   Check `SHOW COLUMNS FROM pathway_templates LIKE 'pricingMode';` and run Run JS script →
   `db:migrate` if it's missing.
2. **Portal** — `index.html` + `assets.zip` (entry `index-EYE6-Ywt.js`).
3. **Website** (digifunzi.co.ke) — `digifunzi-co-ke-dist.zip`, last: its paid enrolment and prices need the new backend.

No environment variable, no cron, no npm package. Nothing changes for families until a pathway is
given hubs or a price.

### What changed

- **Settings → Pathways shows the pathways your curricula really use**, read-only and always current
  (it's worked out from the curricula each time it opens): In use / Not in use, the curricula using
  each, their courses per developmental stage, learners on it, and "Open in curriculum". Pathways are
  added and changed in the curriculum.
- **On the website** (on each in-use pathway): show it or not, and **the hubs it runs at**. The website
  lists them under "Where it runs" (with Enrol here), and a family's enquiry records the hub they chose.
- **Price**: No price (an enquiry, as before), **Whole pathway** (per child) or **Per course** (each
  course priced; a family pays for the course the learner starts at — by age or diagnostic result).
- **Paid enrolment on the website** for a priced pathway with hubs — "Enrol & pay": choose a hub →
  parent and children (Sign in, + Add another child, each child's starting course and price shown) →
  payment. It creates the logins, links each child to the hub **without a class** at their stage and
  starting course, and one invoice (Billing → **Pathways** tab). Paying switches the children on, and
  the hub's admins are told they need a class.
- **Website prices**: on pathway cards, the pathway page (a Price box), stage pages and every course.
- **Diagnostic age ranges**: from a stage page it's that stage's diagnostic and ages; from the pathway
  page, the whole pathway's range — said up front.
- **"Where to from here"** under a diagnostic report: Enrol opens the hubs, See the full pathway opens
  every course by stage, and the WhatsApp "Talk it through with a mentor" option is gone.

### Verify

1. Settings → Pathways: pathways listed In use / Not in use; open one → its curricula and courses.
2. On a pathway: tick a hub, save; set a whole price, save. On the website its card shows the price,
   its page shows "Where it runs" and "Enrol & pay".
3. Enrol a test child on the website → the payment step and an invoice under Billing → Pathways; the
   child sits at the hub with no class.

---

## This release (2 Nov 2026, late) — Staff can show a child's login password, and set a new one

**Portal and backend** from `curriculum` (branch `modules`) at `25ccfb8`. **Website** rebuilt from
`curriculum-web` (branch `new`) at `0c83b0f` — the same code as "This release (2 Nov 2026,
evening)" below (same `index-…js`), so re-uploading it is optional. Includes all three earlier 2 Nov
releases; if they aren't uploaded yet, upload this one instead and read their notes (database
backup first — this release and the morning one each add something to the database).

### Upload in this order

1. **Portal** — `index.html` + `assets.zip` (entry `index-CaAESk5h.js`).
2. **Backend** — `backend-deploy.zip` (620 files, 153 migrations), then Restart. One new, additive
   migration, `20261102130000_create_learner_login_secrets.js` (a new table,
   `learner_login_secrets`), applied on Restart — check `SHOW TABLES LIKE 'learner_login_secrets';`
   and run Run JS script → `db:migrate` if it's missing.
3. **Website** (digifunzi.co.ke) — `digifunzi-co-ke-dist.zip`, only if the evening release's website isn't up yet.

One optional environment variable, `PASSWORD_VAULT_KEY` (any long random string) — leave it unset to
use a key derived from `JWT_SECRET`. Whichever is used, don't change it later: kept passwords would
become unreadable (sign-in is never affected). No cron, no npm package.

### What changed

- **Learner page → Login** (beside Full form): the child's username, their password on **Show**
  (then Hide / Copy), and **Set a new password**. Every Show is recorded in the Activity log.
  Admins, the hub and staff who manage learners can use it; Account Managers / Training Leads
  (view-only) can't.
- **Only passwords set from now on can be shown.** Until now passwords were stored only as a one-way
  hash, so an existing password can't be recovered — the window says so, and a new one set there
  (or on the Full form, a website sign-up, or by the learner) can be shown from then on.
- **Children's own logins only**, encrypted (AES-256-GCM) in a table of their own. A parent's,
  staff's or admin's password is never kept this way.

### Verify

1. Open a learner → **Login**: the username shows; Show says the password can't be shown (an older
   one); set a new password, and Show now shows it.
2. Sign in as that learner with the new password.
3. Activity: "Viewed the learner's login password" for that learner.

---

## This release (2 Nov 2026, evening) — Learners never see the answers; siblings in one bootcamp enrolment; parents sign in once; the Parents tab shows parents only

**Portal and backend** from `curriculum` (branch `modules`) at `81e711c`. **Website** from
`curriculum-web` (branch `new`) at `0c83b0f`. Includes everything in "This release (2 Nov 2026,
afternoon)" and "This release (2 Nov 2026)" below — if those aren't uploaded yet, upload this one
instead (database backup first: the morning release adds one column).

### Upload in this order

1. **Portal first** — `index.html` + `assets.zip` (entry `index-DfqlZXZI.js`), unzip into the portal's folder,
   replacing `assets/`. (A new backend with the old portal leaves matching questions with empty
   choice lists, so the portal goes first; the new portal works with either backend.)
2. **Backend** — `backend-deploy.zip` (618 files, 152 migrations), then Restart. No new migration in
   this one (the morning release's `20261102100000` is the last — check
   `SHOW COLUMNS FROM classes LIKE 'meetingLink';` if that release wasn't uploaded).
3. **Website** (digifunzi.co.ke) — `digifunzi-co-ke-dist.zip`, **after** the backend: the new enrolment form sends its
   children in a shape only the new backend reads.

No environment variable, no cron, no npm package. Learners refresh the page (or sign in again) to get
the new portal.

### What changed

- **Learners never see the answers.** A course session's Assessments tab showed learners the staff
  view of an assessment — the answer key (correct options ticked, "Model answer" under written
  questions, accepted fill-in answers, matching pairs, the right order). Learners and parents now see
  its name, type, instructions and an **Open assessment** button (Continue / View my answers / See my
  results) to their own assessment page. The server also no longer sends learners the answers at all:
  correct answers removed, fill-in answers blanked, ordering steps and matching choices shuffled (an
  ordering question used to start in the correct order). Marking still uses the answers set on the
  admin side, on the server — auto-marked questions mark on submit as before, written ones go to the
  educator. Every assessment already issued takes this at once (they read the assessment live).
- **Several children in one bootcamp enrolment.** The website form has **+ Add another child** (up to
  6): each child gets their own login, all under the one parent login, on **one invoice** with a line
  per child; paying it switches every child on. A taken username refuses the whole enrolment, so a
  family is never half signed up.
- **Parents type their password once.** "Already have a Digifunzi account? Sign in" on the form fills
  the parent's details and skips their password; after enrolling, **Enrol another child** starts again
  signed in. Both use a 2-hour code the server hands back, tied to that email and never usable to sign
  in to the portal. The parent's field now says "Your name (parent or guardian)".
- **Learners → Parents shows parents only** — name, contact and login (and the CSV the same); the
  name opens the child's page, where the parent's details are edited.

### Verify

1. As a learner, open a course session's Assessments tab: no answers, an Open assessment button; on
   the assessment page an ordering question starts shuffled; submit and the auto-marked questions
   are marked.
2. On the website, enrol two children in a bootcamp: one invoice for both, a login card each, and
   Enrol another child opens signed in.
3. Learners → Parents: three columns (Parent, Contact, Login).

---

## This release (2 Nov 2026, afternoon) — Every module of a course open

**Portal only**, from `curriculum` (branch `modules`) at `7ab5e3a`. The backend and the website
are the same as "This release (2 Nov 2026)" below — if that one isn't uploaded yet, upload its
backend (database backup first, one new column) and website first, then this portal instead of its
portal.

### What changed

- **No more module locks.** A learner no longer has to finish one module before opening the next:
  every session of every module opens, in any order. "This session is locked — finish … first" is
  gone, including from the course card, which used to reopen a locked session saved as the last
  one opened.
- The course page still lists sessions under their modules, ticks finished ones and marks the first
  unfinished one **Start here** / **Up next** — as a guide only. Next / Previous inside a session
  follow the module order.

### Upload

The portal: `index.html` + `assets.zip` (entry `index-DOG35ZxQ.js`), unzip into the portal's folder, replacing
`assets/`. No migration, no environment variable, no cron, no npm package.

### Verify

1. As a learner, open a course with several modules: every session in every module opens.
2. Click the course card on My Courses: it opens where the learner last was, with no lock message.

---

## This release (2 Nov 2026) — A meeting link per online class; the course page grouped by module; show / hide passwords on the website

**Portal and backend** from `curriculum` (branch `modules`) at `371435d`. **Website** from
`curriculum-web` (branch `new`) at `0dc34ae`. Take a database backup first (one new column),
**upload the backend first**, then the portal and the website. If "This release (30 Oct 2026,
night)" below isn't uploaded yet, read its notes first (families will be invoiced) — this backend
includes it.

### What changed

- **Each class of an online hub can have its own meeting link.** Edit class → **Meeting link**
  (shown only when the class's hub is Online or Hybrid; a Google Meet link needs its meeting code,
  like on the hub form). That class's educators, learners and parents get it on every Join button
  (timetable, session pop-up, dashboards, My Courses, course pages, My Class, the parent's next
  session). A class left blank uses the hub's link, now called **Default meeting link** on the hub
  form; the class page shows which link a class uses. Make one recurring Google Calendar event with
  Meet per class — its link stays the same every week — and paste it on the class.
- **The learner's course page lists sessions under their modules.** It used to list every session
  in one list, so a course with four modules showed "Session 1" four times, and a learner who
  picked a later module's landed on "This session is locked — finish … first". Now each module is a
  heading in order; for the learner, later modules show as locked before they click ("Unlocks after
  …"), finished sessions are ticked, and the session to open is marked **Start here** / **Up next**.
  The unlocking rule hasn't changed (a module opens once every tab of every session in the modules
  before it has been opened). A parent watching a child sees the grouped list only.
- **Website: show / hide on every password box.** Bootcamp enrolment and the shop checkout's
  password boxes get the eye button the Home Learning and Tech Club sign-ups already had.

### Upload

1. Backend: `backend-deploy.zip` (615 files, 152 migrations), then Restart. One new migration,
   `20261102100000_add_meeting_link_to_classes.js` (`classes.meetingLink`, nullable — every existing
   class keeps using its hub's link). Check `SHOW COLUMNS FROM classes LIKE 'meetingLink';` and run
   Run JS script → `db:migrate` if it's missing.
2. Portal: `index.html` + `assets.zip` (entry `index-B-GOBPJb.js`), unzip into the portal's folder,
   replacing `assets/`.
3. Website (digifunzi.co.ke): `digifunzi-co-ke-dist.zip`.

No environment variable, no cron, no npm package.

### Verify

1. Edit a class of an online / hybrid hub: the Meeting link field is there; save a link and the
   class page shows it; a learner of that class gets it on their timetable's Join.
2. As a learner, open a course with several modules: sessions sit under "Module 1: …", "Module 2:
   …"; the first session is marked Start here and later modules show the lock.
3. On the website, start a bootcamp enrolment: the password boxes have the eye button.

---

## This release (31 Oct 2026) — What's left to unlock the next level; a pathway's courses on the learner page; drafts cleared on save

**Portal and backend** from `curriculum` (branch `modules`) at `2874c05`. Only the portal changed:
the backend code is the same as "This release (30 Oct 2026, night)" below (`backend-deploy.zip`
rebuilt today, same 614 files, 151 migrations). If that release isn't uploaded yet, upload this
backend first, then the portal, and follow its notes (families will be invoiced). The website is
unchanged (its zip is still the 30 Oct one).

### What changed

- **Progress Arc says what's left to unlock the next level.** A learner on Explorer now reads
  "27% left to unlock Builder" (it used to say "…to unlock Explorer", the level they're already on).
  Finished levels read **Completed**, the badge "0 of 5 completed", and the learner's level on the
  profile and dashboard is the one in progress on the arc. On the last level it says what's left to
  complete it.
- **Staff learner page → Pathway tab: click a pathway to see its courses** — in order, the learner's
  current course marked ("Current", or "Starts here" while a diagnostic is awaited), earlier ones
  faded, the one after it "Next". Click again to close; **Remove** still only removes.
- **Drafts cleared on save.** Saving a course, a course session or an assessment now deletes the
  drafts earlier visits left of it (the ones the restore dialog offered and "Not now" passed over), so
  it no longer stays marked "Unsaved draft" after every save. A draft someone else starts while the
  form is open is kept.

### Upload

The portal: `index.html` + `assets.zip` (unzip into the portal's folder, replacing `assets/`).
The backend zip needs uploading only if the 30 Oct (night) one isn't up yet. No migration, no environment variable, no cron, no npm package.

### Verify

1. A learner's profile → Progress Arc: the line under the title names the **next** level
   ("…left to unlock Builder" while on Explorer).
2. Staff learner page → Pathway tab → click a pathway: its courses list opens below it.
3. Edit a course, choose "Not now" on a draft, save: the course no longer shows "Unsaved draft".

---

## This release (30 Oct 2026, night) — Packages billed by day, week, month, quarter or year; a child-friendly learner profile; pathway stage pages on the website

**Portal and backend** from `curriculum` (branch `modules`) at `915cf21`. **Website** from
`curriculum-web` (branch `new`) at `412a442`. Includes everything in "This release (30 Oct 2026,
evening)" below; if that one isn't uploaded yet, upload this one instead (and run its two one-offs).
Take a database backup first, **upload the backend first**, then the portal and the website.

### Read this before uploading — families will be invoiced

From now on Home Learning and Tech Club invoices are **raised and emailed automatically** by the
hourly `billing:process` cron (already set up for part payments). The first run after this backend
is up invoices **every active family for the current period they haven't been invoiced for yet** —
for families on a monthly package that's this month, unless they already have an invoice for it.
Nothing earlier is billed. Before uploading, check Home Learning and Tech Clubs: anyone who shouldn't
be billed should be **paused** (or cancelled) first. Settings → Emails → invoice emails decides
whether the invoices are emailed.

### What changed

- **Package billing periods.** A Home Learning or Tech Club package is billed **daily, weekly,
  monthly, quarterly or annually** (Billing → Packages; the price is per period). A family's periods
  count from the day they join; advance periods are invoiced on their first day, due a week later. A
  **daily** package is invoiced at the end of each month for the days any of the family's children
  was marked present or late (it is never offered on the website). Changing a family's package or
  price takes effect **from their next period**. Paused, cancelled and unpaid sign-ups aren't
  billed; coming back starts afresh. **Invoice what's due now** on the Home Learning and Tech Clubs
  pages runs the same thing for that workspace. Part-payment plans are offered only on a package
  invoice of about a quarter or more.
- **The website** shows each package's period ("per week", "per quarter"…) on cards, the price
  calculator and the sign-up.
- **Learner profile for young learners** (learner portal, UI only — nothing works differently):
  rounder cards, the Nunito font, the system colours, real icons, a "Hi, Name!" greeting, friendlier
  headings and empty states.
- **Website — pathway stages:** a pathway's page shows a **card for each developmental stage**
  (stage number, ages, description, its first courses); each opens the stage's own page
  (`/pathways/<pathway>/<stage>`) with its courses in order, Enroll / Take the diagnostic, and the
  stages either side. Needs this backend (it sends each stage's address and description); with the
  old backend the pathway page shows its course list as before.
- **Website — bootcamp Enroll:** progress steps and a summary of the bootcamp beside the form; after
  the diagnostic report the enrolment form opens straight away (no "Where to from here" panel, no
  "Talk it through with a mentor").
- **Website — diagnostic report:** the on-screen report looks like the downloaded PDF; no coloured
  line on top; the footer is the office, the phone and "Learn better, Live better".
- **Website — forms:** every multi-step form scrolls back to the top on Next / Back.

### One new migration — applied on Restart

`20261031090000_add_package_billing_periods.js`: on `home_learning_packages`, `club_packages`,
`home_learning_households` and `club_memberships` it **renames `monthlyAmount` to `amount`** and adds
`billingPeriod` (existing rows: `monthly`); the two family tables also get `billingAnchor`,
`billedThrough` and `pendingBilling`, filled so existing families carry on by calendar month. After
Restart, check `SHOW COLUMNS FROM home_learning_households LIKE 'billedThrough';` — if it's missing,
Run JS script → `db:migrate`. The public API still also sends `monthlyAmount`, so a website not yet
updated keeps working.

### Backend (`backend-deploy.zip`)

`git archive HEAD:server` at `915cf21` — 614 files, 151 migrations. Same zip in Dev, Live and
Capable. No new cron, environment variable or npm package.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-bLMgjjvj.js` |
| Live | `npm run build:live` | `index-CsWO6OgX.js` |
| Capable | `npm run build:capable` | `index-Cq8O3PT6.js` |

CSS `index-CPf40rDF.css` in all three. 108 entries in each `assets.zip` (the extra ones are the
Nunito font files); each checked to call only its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| africa.digifunzi.com (Dev) | `deploy:build:dev` | `Guide/dev/africa-digifunzi-com-dist.zip` | 36/36 pre-rendered, 33 URLs in the sitemap |
| digifunzi.co.ke (Live) | `deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` | 25/25 pre-rendered, 22 URLs in the sitemap |

Both built against APIs without this release, so the **stage pages aren't pre-rendered yet** — they
work (they load like any page), but aren't in the sitemap. Rebuild the websites once the backends
are up to add them.

### Checked so far

Server tests pass (98, 2 skipped, including the billing-period rules), website tests pass (99),
every build passes. Locally: the pathway and stage pages at computer and phone width, with all 8
pathways showing 5 stages. Not looked at in a browser: the bootcamp Enroll form beside the report
(reaching it means submitting a diagnostic) and the new report footer. Not yet tried on the hosting.

### Deploy order

1. Take a database backup. Pause any Home Learning / Tech Club family that shouldn't be invoiced.
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check the
   query above.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Website:** upload `digifunzi-co-ke-dist.zip` to digifunzi.co.ke's document root and extract.
5. **Verify:** Billing → Packages shows each package's billing period; within the hour (or after
   **Invoice what's due now**) active families have this period's invoice; a pathway on the website
   shows its stage cards and a stage opens its courses; a learner's profile shows the new look.

**Rolling back:** restore the backup, then upload the earlier zips (from commit `fd23422`).

---

## This release (30 Oct 2026, evening) — Learners placed by age, the website diagnostic on the learner's profile, levels per hub, hub warnings

**Portal and backend** from `curriculum` (branch `modules`) at `57afd05`. **The website is unchanged** —
its zip in this folder is the 30 Oct one. Includes everything in "This release (30 Oct 2026)" below; if
that one isn't uploaded yet, upload this one instead. Take a database backup first, **upload the
backend first**, then the portal.

### What changed

- **Every learner is placed from their age** — staff-added or from the website. Their developmental
  stage at each hub comes from the date of birth (or, when that isn't known, an age: older website
  sign-ups, the shop, or staff typing one — **Age (if the date of birth isn't known)** on the learner
  form and the profile's edit window), and the stage's pathway follows. Adding or correcting the date
  of birth or age moves a stage that came from the age; a stage set by a diagnostic or chosen by staff
  stays. The Pathways card says which it was.
- **The profile says why a learner isn't placed** ("Add a date of birth (or age) to place them",
  "Placed once they join a class", "No stage for age 19 in this curriculum") and marks an age
  "given — no date of birth".
- **Staff see more on the learner page:** the date of birth, **Joined via** (website bootcamp / Home
  Learning / Tech Club / shop, or added in the system, by whom), **From the family** (the school or
  grade a parent typed), and **Waiting for payment** instead of "Account inactive" for a website
  sign-up not yet paid (Activate warns that the invoice stays open).
- **The website diagnostic is part of the learner's record.** A website bootcamp enrolment adds the
  diagnostic they took; for a family that enquired instead, staff add it on the learner's Pathway tab
  (**Website diagnostics** — those taken under the guardian's phone). Its marks count towards the
  learner's **competencies, Progress Arc and pathway progress** — and so do diagnostics marked in the
  portal, which counted for nothing before.
- **Diagnostic report** on the profile (Overview and Pathway tabs; learner, parent and staff): the
  score, website or portal, the course it placed them at, and each competency opening to its
  indicators.
- **Levels follow the hub on screen.** A learner at two hubs running the same curriculum (with a
  different stage at each) showed "Not started" when the first hub's stage had no Performance Bands;
  the Current Level Summary, Progress Arc and competency bands now use the selected hub's stage.
- **Warnings before Unlink and Transfer** on a learner's Learning Hubs card — what they leave (class,
  admission number, stage), what's kept, and "This is their only hub".
- **Pathway tab tidied:** the retired stage diagnostic card, the old Progression Ladder ("Pathway
  Placement") and the Pathway Diagnostics list are gone; no coloured side lines. Educators still mark
  diagnostics in their portal's Assessments page.

### Two new migrations — applied on Restart

Both additive: `20261030150000_add_stated_age_and_stage_source.js` (`learners.statedAge`,
`learners.statedAgeOn`, `learner_hub_links.stageSource`) and
`20261030170000_link_website_diagnostics_to_learners.js` (`assessment_issues.publicAttemptId`).
After Restart, check `SHOW COLUMNS FROM learner_hub_links LIKE 'stageSource';` and
`SHOW COLUMNS FROM assessment_issues LIKE 'publicAttemptId';` — if either is missing, Run JS script →
`db:migrate`.

### Two one-offs, after the backend is up

cPanel → Run JS script, each first without arguments (it only **lists** what it would do), then
with `-- --apply` in the arguments box. Both send nothing and are safe to run again.

1. `learners:place-by-age` — gives learners with no date of birth the age from their website enquiry,
   marks stages that already match the age as age-based, and places anyone in a class with no stage.
2. `diagnostics:link-website` — adds the website diagnostic to learners who enrolled in a bootcamp
   after taking one.

### Backend (`backend-deploy.zip`)

`git archive HEAD:server` at `57afd05` — 611 files, 150 migrations. Same zip in Dev, Live and
Capable.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-DAiQuiZN.js` |
| Live | `npm run build:live` | `index-BAN_K71G.js` |
| Capable | `npm run build:capable` | `index-BLHimtZk.js` |

CSS `index-hXTMed0K.css` in all three. 68 entries in each `assets.zip`; each checked to call only
its own API.

### Checked so far

Server tests pass (88, 2 skipped), every build passes. On the local database: a learner placed from
an age alone, the stage moved when the age changed and kept when staff had chosen it; a website
diagnostic added to a learner (once only), its report with placement and competencies, and the
learner's competency marks going from none to six indicators; every learner whose stage has bands
getting their levels (23 enrolments), including one at two hubs. Not looked at in a browser: the new
profile cards, the Unlink / Transfer warnings, the age field. Not yet tried on the hosting.

**Note on levels:** a stage's Performance Bands only gain progress through the indicators linked to
them (Curriculum → Competencies → Progress Arc → Performance Bands). Bands with no indicators stay at
0% however much work is marked — locally 29 of 43 bands had none.

### Deploy order

1. Take a database backup.
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check the
   two queries above.
3. **One-offs:** `learners:place-by-age`, then `diagnostics:link-website` (each listed first, then
   with `-- --apply`). If the 30 Oct release wasn't uploaded before, run its
   `bootcamps:place-learners` first.
4. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
5. **Verify:** a website bootcamp learner's Overview shows a Diagnostic report and their
   Competencies tab has marks; a learner with no date of birth gets a stage once an age is typed on
   the edit window; Unlink on the Learning Hubs card shows the warning; staff see Joined via.

**Rolling back:** restore the backup, then upload the earlier zips (from commit `1d1f7bd`).

---

## This release (30 Oct 2026) — Date of birth on the website, bootcamp learners placed on their pathway, a diagnostic made for children, one diagnostic per learner

**Portal and backend** from `curriculum` (branch `modules`) at `bd1b4ab`; **website** from
`curriculum-web` (branch `new`) at `a50aad3`. Includes everything in "This release (29 Oct 2026)"
(QA, TOT, bootcamp runs, parents' details, projects in the Store) — that one was never uploaded, so
upload this one instead. **Take a database backup first**, **upload the backend first**, then the portal, then the
website.

### What changed — portal and backend

- **Bootcamp learners from the website get their stage and pathway.** A family's website bootcamp
  enrolment now puts the learner on the pathway whose diagnostic they took (at the course their
  score earns), or the bootcamp's pathway for their age, and sets their developmental stage at the
  hub. Learners who enrolled before are placed by a one-off command (below).
- **The learner profile** says **Developmental stage** (was "Developmental Academy") and shows a
  **Pathway** card beside it — staff learner page, the learner's own profile, the parent's view.
- **Bootcamp diagnostics cover every age.** Picking a pathway on a bootcamp now means every stage
  of it; before, only one stage's diagnostic was offered (often none for ages 5–16). The bootcamp
  form shows one tick box per pathway ("6 stages").
- **One diagnostic per learner — the website's or the system's, never both.** A learner placed by
  the website diagnostic gets no system diagnostic (the one issued when they joined the class is
  withdrawn, and the portal doesn't ask for it at first sign-in); a learner who skipped the website
  one takes the system one in their portal as before.
- **Dates of birth are kept** on website enquiries, diagnostics and new learners (bootcamp, shop);
  Enquiries shows "age 9, born 15 Mar 2017".

### What changed — website

- **Every form that needs a child's age asks for the date of birth** (shows "Age N" as it's
  picked): the pathway and bootcamp diagnostics, Enroll, Store enquiries (optional), bootcamp
  enrolment, shop checkout.
- **The diagnostic is made for the child taking it**: a welcome card (their first name, what to
  expect, no timer), one question at a time with big answer cards, a progress bar and numbered dots
  to jump around, then a finish screen that hands over to a grown-up for the name and phone.
  Can-do questions now show (they didn't before). A bootcamp's Enroll page can **skip** the website
  diagnostic — the learner then does the system one after enrolling.
- **The diagnostic "Download PDF" is a proper document**: the Digifunzi logo and report title on
  every page, the website, email, phone and office with page numbers along the bottom; the result
  and what it means, at a glance (doing well / to work on), next steps, then every competency with
  each of its skills. The on-screen report is unchanged.

### One new migration — applied on Restart

`20261030120000_add_learner_dates_of_birth.js` (additive): `leads.learnerDateOfBirth`,
`public_diagnostic_attempts.childDateOfBirth`. With the 29 Oct ones, four in all. After Restart,
check `SHOW COLUMNS FROM leads LIKE 'learnerDateOfBirth';` and `SHOW TABLES LIKE 'qa_visits';` —
if either is missing, Run JS script → `db:migrate`.

### One-off: place earlier bootcamp learners

After the backend is up, cPanel → Run JS script → `bootcamps:place-learners` — it only **lists**
who it would place. Check the list, then run it with `-- --apply` (Run JS script's arguments
box). Sends nothing; safe to run again. Their age stays "Not on record" — the old sign-ups kept
only an age; add the date of birth on the learner page.

### Cron

`npm run qa:process` hourly (from the 29 Oct release) if not added yet. No new environment
variable or npm package.

### Backend (`backend-deploy.zip`)

`git archive HEAD:server` at `bd1b4ab` — 605 files, 148 migrations. Same zip in Dev, Live and
Capable.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-BSuUPeW1.js` |
| Live | `npm run build:live` | `index-BdSrmC1a.js` |
| Capable | `npm run build:capable` | `index-DnaIROqI.js` |

CSS `index-hXTMed0K.css` in all three. 68 entries in each `assets.zip`; each checked to call only
its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://digifunzi.co.ke | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` | 25/25, all with content |

Checked: built site (no dev-server files, entry `index-C_e7DVbg.js`), calling only https://dcf-api.digifunzi.com, `.htaccess`
with the `/projects` redirects.

### Checked so far

Server tests pass (88, 2 skipped), website tests pass (97), every build passes. Locally: the
diagnostic taken with a date of birth (the new child-friendly quiz, on a desktop, a phone and in
light mode) and its PDF downloaded and read page by page; the one-diagnostic rule on a learner
(system diagnostic withdrawn once placed by a diagnostic, back when not); the Enroll form;
the placement checked on the local database (19 earlier learners placed, one confirmed at its stage
and pathway); each bootcamp's website diagnostics now listed for every age. Not looked at in a
browser: the bootcamp Skip button (no mock bootcamp has a diagnostic), the new profile cards, the bootcamp form's pathway list, bootcamp enrolment and checkout
forms. Not yet tried on the hosting.

### Deploy order

1. Take a database backup.
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check the
   two queries above.
3. **Cron:** `npm run qa:process`, hourly, if not there yet.
4. **One-off:** `bootcamps:place-learners` (list), then with `-- --apply`.
5. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
6. **Website:** upload the zip to the `https://digifunzi.co.ke` document root and Extract.
7. **Verify:** a website bootcamp learner's page shows a Developmental stage and a Pathway; a
   bootcamp's Enroll page on the website asks for a date of birth and offers a diagnostic for a
   9-year-old; Download PDF on a diagnostic report has the letterhead; plus the 29 Oct checks.

**Rolling back:** restore the backup, then upload the earlier zips (from commit `5f27830`).

---

## This release (29 Oct 2026) — Quality assurance, training of trainers (TOT), bootcamp runs, parents' details, projects in the Store

**Portal and backend** from `curriculum` (branch `modules`) at `d6db0c0`; **website** from
`curriculum-web` (branch `new`) at `4330a5d`. Includes everything in "This release (28 Oct 2026,
night)" and earlier — if those weren't uploaded yet, upload this one instead. **Take a database
backup first**, **upload the backend first**, then the portal, then the website.

### What changed — portal

- **Quality assurance (QA)** — sidebar **Quality Assurance**. Supervisors (or admins) visit
  educators, announced or by surprise, and review them against a template (yes / no, rubric levels,
  comments; rich-text guidance). Visits are planned one at a time or on a schedule. The educator
  reads the report in their portal (**QA Reviews**) and can reply; the hub sees a summary only (score,
  strengths, areas to improve). Supervisors have **QA Visits**, a page per educator, and **Schedule a
  check-in** on each My Educators card.
- **Supervisors are now managed in Settings → People & sharing → Supervisors** (Billing's
  Supervisors button leads there).
- **Training of trainers (TOT).** A curriculum can be marked **Who it's for → Educators (TOT)**.
  Enrol an educator from their page's **Training (TOT)** card; they learn in the teacher portal's new
  **My learning** while they teach. Their supervisor marks their work (**Work to mark**); admins mark
  for educators with no supervisor (Educators → **Training — work to mark**). Each course
  certificate qualifies them to teach that course; finishing every course raises their level if the
  curriculum sets one. The website TOT sign-up isn't built yet.
- **Bootcamps: Schedule another run** — the same bootcamp at new dates, optionally at the same hubs;
  every run listed on the bootcamp page. Each bootcamp also lists its **Learners & parents** (this run
  or all runs) with contacts, Copy parent emails and a CSV download.
- **Parents' details** — a **Parent** tab on each learner's page (details, their login and last use,
  their children, website sign-ups, their activity) and **Learners → Parents** (every family, with
  search, hub filter, copy emails, CSV).
- **Searching assessments** when choosing a pathway stage's diagnostics in a curriculum.
- Enquiry clean-up (Settings → Enquiries) never removes the details of bootcamp enrolments or sign-ups.

### What changed — website

- **Projects are sold in the Store.** `/store` lists robots, kits and projects together, with
  category tabs, search, sort and **Add to cart** on every card. A project's page is now
  `/store/projects/<name>`; the old `/projects` addresses redirect there (301, in `.htaccess`).
  The Store opens straight onto the products (no banner).
- The same bootcamp run again shows its **next** run on the website.

### Three new migrations — applied on Restart

All additive: `20261029100000_create_qa.js` (QA tables), `20261029120000_add_series_to_bootcamps.js`
(`bootcamps.seriesId`) and `20261030090000_add_tot_trainees.js` (`learners.teacherId`,
`curricula.audience`, `curricula.completionTeacherLevel`). After Restart, check
`SHOW TABLES LIKE 'qa_visits';` and `SHOW COLUMNS FROM learners LIKE 'teacherId';` — if either is
missing, Run JS script → `db:migrate`.

### New cron job — needed

`npm run qa:process` **hourly**, from the app root (cPanel → Cron Jobs), like `checkins:process`.
It puts scheduled QA visits on the calendar and sends "visit coming up" / "visit due" notices.
No new environment variable or npm package.

### Backend (`backend-deploy.zip`)

`git archive HEAD:server` at `d6db0c0` — 602 files, 147 migrations (3 new). Same zip in Dev, Live
and Capable.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-BGXGKRoa.js` |
| Live | `npm run build:live` | `index-gwA7gvYl.js` |
| Capable | `npm run build:capable` | `index-CuSC5oGU.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call only its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://digifunzi.co.ke | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` | 25/25, all with content |

Checked: built site (no dev-server files, entry `index-Py7d7FVk.js`), calling only https://dcf-api.digifunzi.com,
the Store page with its search, `.htaccess` in place with the `/projects` redirects.

### Checked so far

Server tests pass (88, 2 skipped); every build passes. Locally, in a browser and against the local
database: QA as admin, supervisor, educator and hub; TOT as admin, supervisor and educator (My
learning, Work to mark, the Training card; qualifying and level-up tested with temporary
certificates); a bootcamp run scheduled through the page; the Learners & parents and Parents lists;
the website Store on a desktop and a phone. Not yet tried on the hosting — check on Dev first.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check the
   two queries above.
3. **Cron:** add `npm run qa:process`, hourly.
4. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
5. **Website:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract.
6. **Verify:** the sidebar shows **Quality Assurance**; Settings → People & sharing has
   **Supervisors**; Learners has the **Parents** tab; a bootcamp page shows **Schedule another run**
   and **Learners & parents**; an educator's page shows **Training (TOT)**; on the website, `/store`
   lists projects and `/projects` redirects to it.

**Rolling back:** restore the backup, then upload the earlier backend, portal and website zips (from
commit `5f27830`).

---

## This release (28 Oct 2026, night) — System Levels as tiles; one tab bar across the portal; Sign in on the website

**Portal** from `curriculum` (branch `modules`) at `a0372fa`; **website** from `curriculum-web`
(branch `new`) at `d3ff58c`. The backend is unchanged since "This release (28 Oct 2026, late)"
below (same code, rebuilt zip). Includes everything in that release and "This release (28 Oct
2026, evening)" — if those weren't uploaded yet, upload this one instead. **Take a database backup
first**, **upload the backend first**, then the portal, then the website.

### What changed — portal

- **Settings → System Levels takes up far less room.** The levels are small tiles in a grid, read
  left to right (16 levels in 2 rows instead of 16 rows). Click a name to rename it; point at a
  tile (or tab to it) for move earlier ‹, move later › and delete. On a phone the buttons sit on
  their own line under each name. The long explanation is behind the ⓘ beside the title.
- **One tab bar across the portal.** The look Hub Check-ins got earlier today — a white bar with
  icons, the open tab filled; filters inside a tab as a grey switch with counts — now also on:
  - **Activity** — the tabs with their counts (Refused & failed amber when above nought), and the
    Sign-ins / Refused & failed choices inside them;
  - **Billing** — Customers, Invoices, Payments, Orders, To confirm, M-Pesa, Packages, Educator
    Claims;
  - **Learners** — Learners | Parent & learner logins;
  - **Tech Clubs** and **Home Learning** — the status filter (All, Pending, Active, Paused,
    Cancelled), each status keeping its colour dot. A status with nothing in it no longer shows "0".
  Every tab and filter does what it did; links to a tab (e.g. `?tab=mpesa`, `?tab=logins`) still
  open it.

### What changed — website

- **Sign in** in the header, beside Enroll (and a **Sign in** button in the phone menu), opens the
  portal's login page directly — https://dcf.digifunzi.com/login — for families, learners, educators and hubs who
  already have an account.

### No migrations, no new cron job, no new environment variable

Nothing to install.

### Backend (`backend-deploy.zip`)

`git archive HEAD:server` at `a0372fa` — 583 files, 144 migrations (none new); the server code is
the same as `6e7b01c`. Same zip in Dev, Live and Capable.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-BMIWRaoW.js` |
| Live | `npm run build:live` | `index-B5EzzKHR.js` |
| Capable | `npm run build:capable` | `index-BzYL2wfb.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call only its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://digifunzi.co.ke | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` | 25 pages (the same set as last release), all with content |

Checked: built site (no dev-server files, entry `index-DkvoT8ZG.js`), calling its own API, the Sign in
link pointing at https://dcf.digifunzi.com/login, `.htaccess` in place.

### Checked so far

Every build passes; server tests pass (82, 2 skipped). In a browser against the local app:
System Levels on a desktop (2 rows) and a phone (names readable, nothing off the screen), rename
opening in place; Activity, Billing, Learners, Tech Clubs and Home Learning tabs and filters
switching and keeping their links; Hub Check-ins looking as before. On the local website, the
header's Sign in landed on the portal's login page, and the phone menu's points there too.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Website:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract.
5. **Verify:** Settings → System Levels shows tiles; Activity, Billing and Learners show the white
   tab bar; on the website, **Sign in** (desktop and phone menu) opens the portal's login. Do the
   earlier releases' checks too if those weren't uploaded before.

**Rolling back:** restore the backup, then upload the earlier backend, portal and website zips (from
commit `82aec18`).

---

## This release (28 Oct 2026, late) — Multiple Choice (Multiple): every right answer can be ticked

**Backend and portal** from `curriculum` (branch `modules`) at `6e7b01c`. No website change — the
website zip from "This release (28 Oct 2026)" below is still current. Includes everything in
"This release (28 Oct 2026, evening)" below (one login and one password for every role, tidier Hub
Check-ins buttons) — if that wasn't uploaded yet, upload this one instead. **Take a database backup
first**, **upload the backend first**, then the portal.

### What changed — portal and backend

- **Multiple Choice (Multiple): every right option can be ticked.** In the assessment builder, an
  option whose text ended with a space (easy to type or paste without noticing) or contained a
  comma ("Wheels, motors") couldn't be marked correct — its box wouldn't stay ticked, so often only
  one right answer could be set. Learners ticking such an option were marked wrong. Now any
  option text can be marked correct, and is marked right when a learner picks it.
- **Typing into an option already marked correct** no longer loses what was typed.
- Questions saved before keep working as they are: their right answers are read the old way. To
  fix one that had this problem, open the assessment, tick its right options again and save.

### No migrations, no new cron job, no new environment variable

The right options of a new or re-saved Multiple Choice (Multiple) question are stored as a list in
the assessment's existing `items` JSON (they were one comma-joined line); the old form is still
read. Nothing to install.

### Backend (`backend-deploy.zip`)

`git archive HEAD:server` at `6e7b01c` — 583 files, 144 migrations (none new). Same zip in Dev,
Live and Capable.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-DaDiqglQ.js` |
| Live | `npm run build:live` | `index-BEqn4BHl.js` |
| Capable | `npm run build:capable` | `index-9OukhRIJ.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call only its own API.

### Checked so far

Server tests pass (82, 2 skipped — 6 new for marking: the list and the old text, any order, too
few / too many / wrong options, an option with a comma, one with a space at the end). In a browser
against the local app, with a throwaway admin deleted afterwards: before the fix, options
`Alpha ` and `Beta, Gamma` wouldn't tick; after it, both tick, and typing into a ticked option keeps
the text and the tick. The learner's answer screen sends every ticked option. The server accepts
the new list and the old text.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Verify:**
   - Assessments → new Quiz → Multiple Choice (Multiple) with options `Wheels, motors`, `Battery `
     (space at the end) and `Paper`; tick the first two → both stay ticked; save.
   - Issue it to a test learner, answer with those two → marked right; with one of them → wrong.
   - Do the evening release's checks too if that wasn't uploaded before (Staff invite of an
     educator's email with no password; Hub Check-ins buttons).

**Rolling back:** restore the backup, then upload the earlier backend and portal zips (from commit
`1bebe6d`).

---

## This release (28 Oct 2026, evening) — one login and one password for every role (staff and supervisors too); tidier Hub Check-ins buttons

**Backend and portal** from `curriculum` (branch `modules`) at `ca7d20a`. No website change — the
website zip from "This release (28 Oct 2026)" below is still current. Includes everything in
"This release (28 Oct 2026)" below — if that wasn't uploaded yet, upload this one instead.
**Take a database backup first**, **upload the backend first**, then the portal.

### What changed — portal and backend

- **One person, one login, one password.** Someone who already signs in (as an educator, a hub, a
  parent, staff or a supervisor) keeps that one login when given another role:
  - **Staff and Supervisors can now be added to an existing login.** Settings → People & sharing →
    Staff → Invite, and Educator Claims → Supervisors → Add, used to refuse an email that already
    signed in ("staff need an email of their own"). Now that login simply gains the role, and the
    password field can be left blank — it's needed only for a brand-new login. The person picks
    the role at sign-in, or switches from the top bar.
  - **A password set anywhere is the password for every role.** Setting it on the educator, hub,
    parent, staff or supervisor form — or the person changing it in their profile or by a reset
    link — changes it for all their roles. (Before, a password typed on the educator form for
    someone who was also staff was quietly ignored.) The one exception: an **admin's or curriculum
    admin's** own password is never changed from someone else's form — only in their My profile.
  - **Removing someone from Staff or Supervisors takes only that role away.** Their login stays for
    their other roles, with the same password; it's deleted only when it has no role left.
  - Admins and curriculum admins can't be made staff or a supervisor (they already run the
    workspace), and a login is staff / supervisor of **one workspace only**.
  - Settings → Users shows every role a login holds here, e.g. "Educator · Staff".
- **Hub Check-ins buttons tidied.** The main tabs (My check-ins, My tasks, All check-ins, All tasks,
  Schedules) sit in one bar with icons; the filters under them (Report due / Upcoming / Reported /
  All, To do / Done, Active / Ended) are a lighter switch with counts as badges, the hub and person
  filters on the right. Buttons come in two sizes — page and dialog actions, and a smaller one in
  list rows (Edit / End / Remove, with icons; End and Remove in red). On a check-in, **Correct the
  report** sits beside the Report heading, Send / Cancel in one row under the form, and earlier
  reports open with an arrow. Previous / Next have arrows; the sign-in pop-up's two buttons match.
  Everything wraps or scrolls sideways on a phone.

### No migrations, no new cron job, no new environment variable

Roles are kept in the existing `users.role` / `users.extraRoles` / `users.invitedByAdminId`
columns. Nothing to install.

**Existing accounts change nothing by themselves.** A login that is staff and also an educator
(like one where the educator was added after the staff invite) carries on as it is; removing it from
Staff after this upload leaves a plain educator login, so no SQL is needed for that any more.

### Backend (`backend-deploy.zip`)

`git archive HEAD:server` at `ca7d20a` — 583 files, 144 migrations (none new). Same zip in Dev,
Live and Capable.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-DfDnnhRm.js` |
| Live | `npm run build:live` | `index-DJpdPzBU.js` |
| Capable | `npm run build:capable` | `index-Bq40vWs6.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call only its own API.

### Checked so far

Server tests pass (76, 2 skipped); every build passes. Against the local database, with a throwaway
account deleted afterwards: an educator invited as staff and as a supervisor with no password keeps
their password and is offered all three roles at sign-in; another workspace can't make them staff;
a password set on the educator form, and one changed from Supervisors, works for every role;
removing staff, then the supervisor, leaves a plain educator login; a brand-new staff login needs a
password; staff first then educator also shares one password; an admin's password is left alone. The
Hub Check-ins screens haven't been looked at in a browser yet.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Verify:**
   - Staff → Invite an educator's email with the password blank → "already had a login — it now
     has the Staff role too"; signing in as them offers Educator and Staff; their password is
     unchanged.
   - Set a new password on that educator's form → it works for both roles.
   - Staff → remove them → they still sign in as the educator.
   - Hub Check-ins: the tab bar, the filter switch and the row buttons look even, on a desktop and on
     a phone.

**Rolling back:** restore the backup, then upload the earlier backend and portal zips (from commit
`90ec41f`).

---

## This release (28 Oct 2026) — online hubs: Join buttons for educators, learners and parents; Google Meet links checked on the hub form

**Backend and portal** from `curriculum` (branch `modules`) at `b965c95`; **website** from
`curriculum-web` (branch `new`) at `333af5a` — no website code change, both websites re-rendered.
Includes everything in "This release (27 Oct 2026)" below — if that wasn't uploaded yet, upload
this one instead. **Take a database backup first**, **upload the backend first**, then the portal,
then the website.

### What changed — portal

- **Online hubs get Join buttons.** A hub set to **Online** or **Hybrid** with a **Meeting link**
  (Google Meet, Zoom…, on the hub form) now shows that link to the people in its classes — it used
  to sit only on the staff hub page:
  - **Educator:** a "Next online class" card on the dashboard (**Start online class**), **Join** on
    each online session in My Timetable and in the session pop-up, an "Online · Next: …" line with
    **Start** on each class card in Course Content, and a strip under the class name in My Class
    and on each course page.
  - **Learner:** a "Next online class" card on the dashboard, an "Online class" strip on My Courses
    and on each course page (**Join online class**), **Join** on the timetable, and an **Online** /
    **Hybrid** tag beside the hub in the side panel.
  - **Parent:** **Join online class** under each child's "Next session" on My family, Join on the
    family timetable, and the same card and strips on each child's pages.
  - The button turns **green ("Live now") from 15 minutes before a session until it ends**; it works
    at any time. Meet opens in a new tab (Google doesn't allow it inside the portal). The link is
    never shown on the website.
- **The hub form checks Google Meet links.** A `meet.google.com` link must carry the meeting code
  (`https://meet.google.com/abc-defg-hij`); one without (e.g. a placeholder like
  `https://meet.google.com/demo-link`) is refused with a message saying so, because it opens Meet's
  "Invalid video call name" page. Zoom, Teams and other links are accepted as any web address.
- **Clean-up:** unused files, imports and packages removed — nothing changes on screen.

### Before you verify — replace placeholder meeting links

Hubs saved earlier may still hold a placeholder link. In phpMyAdmin:

```sql
SELECT id, name, deliveryMode, meetingLink FROM learning_hubs
WHERE deliveryMode IN ('virtual', 'hybrid') OR (meetingLink IS NOT NULL AND meetingLink <> '');
```

For each online hub, create a meeting (meet.google.com → New meeting → Create a meeting for later,
from the account that will host the classes — preferably a Google Workspace account, so learners
without Google accounts can ask to join and calls aren't cut at 60 minutes), then paste its link in
the hub's **Edit → Meeting link** and save. A hub with a placeholder link can't be saved until it's
replaced.

### No migrations, no new cron job, no new environment variable

The backend reads the existing `learning_hubs.deliveryMode` / `meetingLink`. One unused npm package
(`uuid`) dropped from `package.json` — nothing to install.

### Backend (`backend-deploy.zip`)

`git archive HEAD:server` at `b965c95` — 583 files, 144 migrations (none new). Same zip in Dev, Live
and Capable.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-3vgxpPdq.js` |
| Live | `npm run build:live` | `index-Das_mdSZ.js` |
| Capable | `npm run build:capable` | `index-B41FvXK3.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call only its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://digifunzi.co.ke | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` (2803 KB) | 25 pages (the same set as last release), all with content |

Checked: built site (no dev-server files, entry `index-CwdYXsrY.js`), calling its own API, `.htaccess` in place.

### Checked so far

Server tests pass (72, 2 skipped); every build passes. Against the local database: the hub link
reaches calendar events only for online / hybrid hubs; the Meet-link check refuses
`meet.google.com/demo-link` and accepts a real code (with or without `?authuser=0`), a Zoom link and
an empty field. The local online hubs have no timetable, so the Join buttons haven't yet been seen
on a real session — follow "Verify" below.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Website:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract.
5. **Replace placeholder meeting links** (see above).
6. **Verify:** give a class of an online hub a timetable slot today and a course start date, then:
   - the educator's dashboard shows "Next online class" with **Start online class**; Course Content's
     class card and My Class show the Online line; the timetable card has **Join**;
   - the learner's dashboard, My Courses and the course page show the strip; **Join online class**
     opens the meeting in a new tab; the hub in the side panel is tagged **Online**;
   - a parent of that learner sees **Join online class** under "Next session";
   - within 15 minutes of the start time the buttons turn green;
   - an in-person hub's pages look exactly as before.

**Rolling back:** restore the backup, then upload the earlier backend, portal and website zips (from
commit `207b47c`).

---

## This release (27 Oct 2026) — one learner page for staff; Learners by hub; check-in reports in rich text, read by the hub, with tasks; surveys built freely; a safer bulk import; part payments; no duplicate notification emails; enquiry housekeeping

**Backend and portal** from `curriculum` (branch `modules`) at `e884959`; **website** from
`curriculum-web` (branch `new`) at `333af5a` — both websites rebuilt. Includes everything in
"This release (26 Oct 2026, afternoon)" below — if that wasn't uploaded yet, upload this one
instead. **Take a database backup first**, **upload the backend first**, then the portal, then the
website.

### What changed — portal

- **One page per learner for staff.** Learners → a learner opens the learner's own profile (as
  they see it) with everything staff do on it: a bar with Account active/inactive, **Preview as
  learner**, **Activate / Deactivate** (admins), **Full form** (the old Edit page) and **Remove**
  (a hub: Remove from hub). Edit the learner's details and the guardian's in place (the pencils on
  the photo and the Guardian card — passwords too). Hub enrolments (class, status, transfer,
  unlink, enrol at another hub) sit in the side panel; stage, pathways, diagnostics and placement
  on the **Pathway** tab; the activity log on a **History** tab. Old `/learners/:id/view` and
  `/profile` links lead there.
- **Learners opens on the hubs** — a tile per hub with its learner count, plus "Not in a hub yet"
  and "All learners"; a learner at two hubs is listed under both. Enroll Learner and Bulk Import
  sit side by side.
- **Hub check-ins:** Highs, Lows and Resolutions are **rich text** (old reports still read); a
  hub's own login gets **Check-ins** in its sidebar to read its check-ins and reports (read only);
  the check-in page fills the screen. **Tasks from the resolutions** — what, who (the check-in's
  Account Manager, Training Lead or an admin) and a deadline, written in rich text; the person is
  notified and reminded on the deadline and ticks it done; **My tasks** / **All tasks** tabs. Account
  Managers / Training Leads can now add pictures to reports.
- **Surveys built freely** — Structured Questions (Rating Scale worded your way, Single Choice,
  Multiple Choice, Short Text, Can-do) and Open Questions (Open-ended, Long Text, Reflection); the
  Structured / Unstructured / Mixed setting picks which; sections allowed and shown to learners;
  no right answers, nothing marked; teachers see the responses read only.
- **A safer learner bulk import** — dates of birth read in common forms (2015-03-12, 12/03/2015,
  12 Mar 2015, Excel dates) and checked; phones saved as +2547…; M/F/Boy/Girl; nationality and
  languages matched to the lists; the template's example row refused; a learner already on record
  (or twice in the file) isn't added again; **a parent who already has a login keeps their own
  password**; preview warnings and a downloadable CSV of rows to fix.
- **Part payments.** Any invoice can carry a **payment schedule** (invoice page → Payment schedule
  → Split into payments: one of your plans, equal monthly payments, or typed by hand); payments
  count towards the earliest part first. **Any payment switches a website sign-up's accounts on.**
  Payers are reminded before each part, on the day, the day after and when the grace days run out;
  after the grace days a **family's** learners see a "Payment overdue" screen with Pay by M-Pesa
  until it's paid (hubs are reminded, never paused). **Settings → Payments → Part payments**: the
  share that switches a sign-up on, the plans families can choose, reminder and grace days,
  pausing on/off. Settings → Emails has a new "payment reminder" switch. Receipts show the
  invoice's balance.
- **No more duplicate notification emails.** A website enquiry now reaches the admins of its own
  workspace once each (an organisation's other admins used to get every enquiry twice, and other
  workspaces got it too); Home Learning / Tech Club "Your account is active" reaches a parent once
  per family, not once per child; a personal notice to someone who is also an admin (a parent or
  educator with an admin login) reaches only them, not every admin.
- **Enquiry housekeeping** (Settings → Enquiries, owner only; nothing is ever deleted): a daily
  reminder about enquiries still **New** after 2 days; a New or Contacted enquiry untouched for 60
  days is **Closed automatically** (with a note; reopen it by changing its status; enquiries that
  led to a sign-up, invoice or payment are left alone); and — **off** until switched on — a Closed
  enquiry untouched for 12 months has its **personal details removed** (data protection). Each
  switchable, the days and months adjustable.

### What changed — website

- **Pay in full or in parts** on the Payment step after a Home Learning, Tech Club or Bootcamp
  sign-up, and on `/pay/…`: the plans you offer are listed ("KSh 6,000 now, then KSh 6,000 on
  27 Nov"); the M-Pesa prompt, the instructions and "I've paid" use the amount due now.

### Three new migrations, applied on Restart — all additive

- `20261027100000_create_checkin_tasks.js` — `checkin_tasks`.
- `20261028090000_create_billing_instalments.js` — `billing_invoice_instalments`,
  `billing_access_pauses` and `billing_invoices.paymentPlanKey`.
- `20261028100000_add_enquiry_housekeeping.js` — `leads.autoClosedAt`, `leads.anonymisedAt` and
  `enquiry_settings`.

No new environment variable, no new npm package. New endpoints: `PUT /api/billing/:id/instalments`,
`POST /api/public/payments/:token/plan`, `/api/checkins/tasks…`, `GET`/`PUT /api/leads/settings`.

### Two new cron jobs (needed)

From the backend's application root (cPanel → Cron Jobs, the same way as `checkins:process`):

- `npm run billing:process`, **hourly** — marks invoices overdue, sends payment reminders, and
  pauses / switches back on families who are late. **Without it no reminders go out and nobody is
  paused** — it deliberately doesn't run when someone opens Billing, because it sends emails.
- `npm run enquiries:process`, **once a day, in the morning** (e.g. 7:00) — the "enquiries still
  New" reminder, auto-closing, and (if switched on) removing old personal details. The first run
  reports today's backlog of New enquiries.

### Backend (`backend-deploy.zip`)

From `e884959`, byte-identical in Dev, Live and Capable; 584 entries, 144 migrations, the newest
`20261028100000_add_enquiry_housekeeping.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-blUEaYSL.js` |
| Live | `npm run build:live` | `index-C9P8QIm4.js` |
| Capable | `npm run build:capable` | `index-BdOi2ye6.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call only its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://africa.digifunzi.com (Dev) | `npm run deploy:build:dev` | `Guide/dev/africa-digifunzi-com-dist.zip` (2933 KB) | 40 of 40 pre-rendered with content |
| https://digifunzi.co.ke (Live) | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` (2803 KB) | 26 of 26 pre-rendered with content |

Both checked: built site (no dev-server files), each calling its own API, `.htaccess` sending
`/pay/…` to the app. Live has no projects or competitions to list (its API returns none), so their
detail pages aren't in its sitemap.

### Checked so far

Server tests pass, every build passes, website lint and tests (97) pass. Against the local
database, with emails and notifications captured rather than sent: check-in tasks (22 checks —
who may set, tick and see them, reminders once per deadline), the bulk import (9 — tidying,
duplicates, the template row, an existing parent's password kept), part payments (15 — a plan
chosen, a part payment switching a sign-up on, reminders, overdue, pause and switch back on, staff
schedules), the payment-link plan flow, enquiry alerts (each admin of the workspace once) and
enquiry housekeeping (an untouched plain enquiry closed with a note, one with a sign-up left alone,
an old closed one's details removed, recent ones untouched, the reminder counting what's still
New). **Not yet clicked through in a browser, and nothing tried on the hosting** — follow "Verify"
below.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check
   `SHOW TABLES LIKE 'billing_invoice_instalments';` and `SHOW TABLES LIKE 'checkin_tasks';` each
   return one row. If not, Run JS script → `db:migrate`.
3. **Cron:** add `npm run billing:process` hourly and `npm run enquiries:process` daily (see above).
4. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
5. **Website:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract.
6. **Verify:**
   - Learners: the hub tiles; open a learner — the bar, edit the guardian with the pencil,
     Preview as learner, the Pathway and History tabs.
   - A survey with a Single Choice and an Open-ended question in two sections: a learner answers it;
     the teacher sees the responses, no marks.
   - Bulk import a small CSV with `12/03/2015`, `0712345678`, `M` and the template's example row: the
     example row is refused, the rest imported as 2015-03-12 / +254712345678 / male.
   - A check-in report in rich text; a task for the Training Lead with a deadline; the hub's own
     login reads the report under Check-ins.
   - Settings → Payments → Part payments shows the two default plans. On a sign-up's invoice, Split
     into payments → save; pay the first part — the sign-up switches on.
   - The website's Payment step after a sign-up lists Pay in full and the plans.
   - Settings → Enquiries shows the three switches (removing details off). Send a test enquiry from
     the website: each admin gets one notification, not two.

**Rolling back:** restore the backup, then upload the earlier backend, portal and website zips (from
commit `252c57d`).

---

## This release (26 Oct 2026, afternoon) — parent portal; hub check-ins simplified; no deleting what's in use; bootcamp diagnostics from the curriculum; Business / Families billing

**Backend and portal** from `curriculum` (branch `modules`) at `3cd016d`. **No website change** —
the website zips in this folder from 23 Oct are still the current ones. Includes everything in
"This release (26 Oct 2026, morning)" below, which was never uploaded on its own — upload this one
instead. **Take a database backup first** (one migration drops the old check-in tables), **upload
the backend first**, then the portal.

### What changed — portal

- **Parent portal.** A parent (an email login with children linked to it) now has their own portal
  at `/parent` instead of sharing the learner portal:
  - **My family** — every child on one page (hub and class, work to do, latest result, next
    session, attendance, latest report, certificates), what needs the parent ("Needs your
    attention": overdue work, a placement test not taken, a child with no login, the next invoice),
    and totals (children, work to do, money to pay).
  - **Each child** in the sidebar opens that child's learner profile exactly as the learner sees it
    — the parent switches child from the sidebar, no password prompt. Parents **watch, children do
    the work**: assessments open read-only ("Waiting for Amani to start"), and the server refuses a
    parent starting, saving or submitting a child's work.
  - **Login** (from each child's card) — the child's username, and a new password when they forget
    theirs; a child with no login yet gets a username and password set up here.
  - **Timetable** — every child's sessions in one calendar, labelled with whose they are.
  - **Payments** — every child's invoices together (they used to show only the child picked), plus
    Home Learning and Tech Club bills. **Packages** and **My account** (photo, name, phone,
    password, emails).
  - A child's own username login keeps the learner portal, unchanged. Old links (bookmarks,
    notification emails) into the learner portal take a parent to the same thing in theirs.
- **Setting a learner's password never changes their username.** On the learner's Edit Profile, a
  learner who has a username sees it, not as a box (the browser used to fill that box in from saved
  logins and rename the child's login on save).
- **Hub check-ins, simplified** — notification → check-in → report. The hub form names the hub's
  **Account Manager** and **Training Lead** (an educator with a login, or an admin); the admin sets
  up a schedule per hub (weekly / monthly / every 6 months / yearly, first date, online or in
  person). A check-in is due on its day; a pop-up on sign-in reminds the pair until the report —
  **Highs, Lows, Resolutions** — is in. An educator named on a hub signs in to the hub portal for
  check-ins (every hub of the workspace, view only). Rescheduling, cancelling, the A–G report and
  the issues/actions tracker are gone (see the migration below — nothing written is lost).
- **Learners → Logins**: parent and learner logins are on the Learners page now; Settings → Users
  lists the other logins.
- **No deleting what's still in use.** Deleting a curriculum, hub, course (module, session),
  assessment, class, class group, educator, learner, competency, a curriculum's competencies /
  pathways / stages / bands, system level, item, room, access role, bootcamp, game, supervisor or
  package first checks what uses it. In use: the dialog lists what (e.g. "9 classes — Grade 4
  Blue, …; 2 educators; 6 invoices") and offers to deactivate / archive instead where that exists
  (hub, class, educator, learner account, course, room, packages); the delete itself is refused.
  Messages that promised a delete would quietly unlink things are reworded.
- **Bootcamp diagnostics come from the curriculum.** Curriculum → Competencies → Pathways: each
  stage has two diagnostics — **For learners** (issued once enrolled, any type except Teacher
  Observation) and **On the website** (visitors and bootcamp sign-ups; only assessments marked
  automatically can be picked). The bootcamp form no longer picks diagnostics; it lists its
  curriculum's, with a link there. The website's bootcamp Enroll offers the website diagnostics of
  the bootcamp's pathways — what it offers today doesn't change (see the migration).
- **Billing — Business (B2B) and Families (B2C).** Customers, Invoices and Payments share an
  **All customers | Business (B2B) | Families (B2C)** switch. Business = invoices billed to a
  learning hub/school; Families = billed to a person (parents, households, website buyers).
  Customers now lists families too (grouped by the email billed); each invoice and payment carries
  a B2B / B2C label.

### Three new migrations, applied on Restart

- `20261026110000_simplify_hub_checkins.js` — **drops columns and tables**: each check-in report
  becomes `{ highs, lows, resolutions }` (an old report is carried over under those three headings,
  issues and follow-ups included, so nothing written is lost); a cancelled check-in with nothing
  written is deleted, any other unreported one is open again; drops the time / length / link /
  venue / agenda columns and the `checkin_actions` and `checkin_action_updates` tables.
- `20261026120000_add_checkin_people_to_learning_hubs.js` — `learning_hubs.accountManagerId` /
  `trainingLeadId`, filled in from each hub's current check-in schedule.
- `20261026130000_curriculum_owns_bootcamp_diagnostics.js` — a pathway stage offering its learner
  diagnostic on the website gets it as its own website diagnostic (so the website offers the same
  thing as before); a website diagnostic that was switched off is cleared; drops
  `bootcamps.pathwayDiagnostics` (its picks never reached the website or the learners).

No new npm package, no new environment variable, cron unchanged (`npm run checkins:process`
hourly). New endpoints: `/api/parent/*` (overview, timetable, children's logins); every guarded
delete also answers `?check=1` with what uses the record (nothing deleted).

### Backend (`backend-deploy.zip`)

From `3cd016d`, byte-identical in Dev, Live and Capable; 574 entries, 141 migrations, the newest
`20261026130000_curriculum_owns_bootcamp_diagnostics.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-DrySHEm4.js` |
| Live | `npm run build:live` | `index-C099zgW-.js` |
| Capable | `npm run build:capable` | `index-Cc75JqXF.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call only its own API.

### Checked so far

Server tests (58) pass and every build passes. Against the running local API: every delete check
answers what uses the record and deletes nothing; an in-use curriculum or hub is refused (409) and
still there; a parent's family overview, timetable and billing cover all their children; a parent
starting, saving or submitting a child's work is refused and creates nothing; another family's
child can't be reached; a parent sets up and resets a child's login (old password refused, new one
works, username unchanged); a teacher-marked assessment is refused as a website diagnostic;
Business/Families totals per customer. **Not yet clicked through in a browser, and nothing tried on
the hosting** — follow "Verify" below.

### Deploy order

1. **Take a database backup** — the check-in migration drops tables.
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check
   `SHOW COLUMNS FROM learning_hubs LIKE 'accountManagerId';` returns one row and
   `SHOW COLUMNS FROM bootcamps LIKE 'pathwayDiagnostics';` returns none. If not, Run JS script →
   `db:migrate`.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Verify:**
   - Sign in as a parent with two children: My family shows both; each child in the sidebar opens
     their profile; an assessment opens read-only; Payments lists both children's invoices; a
     child's **Login** shows their username.
   - Sign in with a child's username: the learner portal as before.
   - A hub's form: Account Manager and Training Lead; Hub Check-ins → set up a schedule; on the due
     day the pair get the pop-up and write Highs / Lows / Resolutions. Old reports read under the
     three headings.
   - Try deleting a curriculum with classes: the dialog lists them and Delete is off. Delete
     something unused (a new room): it goes.
   - Curriculum → Competencies → Pathways: a stage's **For learners** / **On the website**; the
     website's bootcamp Enroll still offers the diagnostic it did.
   - Billing: the Business / Families switch; Customers lists families.

**Rolling back:** restore the backup, then upload the earlier backend and portal zips (from commit
`8b3d109`).

---

## This release (26 Oct 2026, morning — superseded by the afternoon build above) — the learner's profile as staff see it; pathways added by hand; marked observation notes; Direct marks or Rubric

**Backend and portal** from `curriculum` (branch `modules`) at `e1573d6`. **No website change** —
the website zips in this folder from 23 Oct are still the current ones. Includes everything in
"This release (23 Oct 2026)" below. **Upload the backend first**, then the portal.

### What changed — portal

- **Learner → View Profile** (admins, collaborators and hubs): the learner's own profile as they
  and their family see it in the learner portal — identity, Progress Arc, guardian, share link,
  portfolio, hubs and teachers, certificates and what's next, and the Overview, Competencies,
  Pathway, Assessments and Reports tabs, with a hub picker for a learner at several hubs. The edit
  buttons open the learner's Edit page; password and email settings aren't shown. Only data from
  your own hubs.
- **Pathways added by hand.** The learner page's **Pathways** card lists every pathway the learner
  is on — the automatic one for their Developmental Stage (*Automatic · stage*, "Awaiting
  diagnostic" until its diagnostic is graded) and any added by staff (*Added by staff*). **Add a
  pathway…** puts the learner on another pathway of their class's curriculum, at its first course;
  they move up its ladder like any other. Only a hand-added pathway can be removed (collaborators
  can add, not remove). The automatic placement works exactly as before.
- **My Courses** (and the learner dashboard, Progress and profile) lists the class grade's courses
  **plus the courses of every pathway the learner is on**. The learner's Pathways tab shows them
  all, with "Added by your hub" on hand-added ones. The learner page and the public share page show
  only the learner's own pathways (they used to list every pathway as "Default placement").
- **Teacher Observation notes are marked.** A Note takes competency indicators and marks like
  Checklist, Rating, Practical skill and Behaviour, and is marked under "Needs grading". Existing
  notes are set to 0 marks (see the migrations), so no observation's total changes.
- **Direct marks or Rubric, never both.** A question tagged to indicators has a **Direct marks /
  Rubric** switch. Direct: type each indicator's marks. Rubric: each criterion marks one indicator
  ("Which indicator does this mark?"), and the indicator's marks are the sum of its criteria; the
  direct boxes show those sums, greyed out. Switching to Rubric starts one criterion per indicator
  at its current marks. Same on the Grading Rubric tab. Existing rubrics on questions with several
  indicators keep sharing their marks evenly until each criterion is given an indicator (a red note
  says so).
- **Grading:** a ticked rubric criterion credits its own indicator; direct marks are shared in
  proportion to each indicator's marks (1 + 0.5 scored 1.5 gives 1 and 0.5) — they used to be
  split evenly, which could credit an indicator more than it is worth. Grades already saved don't
  change.
- **Curriculum → Competencies** counts indicators assessed by Teacher Observations as in use, so
  they show on Performance Bands and pathway course ladders without "show all".

### Two new migrations, applied on Restart

- `20261026090000_add_source_to_learner_pathways.js` — `learner_pathways.source` (`auto` |
  `manual`, default `auto`).
- `20261026100000_zero_marks_on_observation_notes.js` — data only: every observation Note not tagged
  to an indicator is set to 0 marks (they all carried a hidden 1). Submissions keep the total they
  were created with.

Both additive. No new npm package, no new environment variable. New endpoints:
`GET /api/assessment-submissions/learner/:learnerId/issued`, `GET /api/reports/learner/:learnerId`,
`GET /api/certificates/learner/:learnerId/progress`, and
`POST`/`DELETE /api/curricula/:id/competencies/learner-pathways/:learnerId[/:pathwayId]`.

### Backend (`backend-deploy.zip`)

From `e1573d6`, byte-identical in Dev, Live and Capable; 563 entries, 138 migrations, the newest
`20261026100000_zero_marks_on_observation_notes.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-D-PHT76t.js` |
| Live | `npm run build:live` | `index-CwA2YCOP.js` |
| Capable | `npm run build:capable` | `index-DAEJpEh1.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call only its own API.

### Checked so far

Server tests (58) pass and every build passes. Against a local database: a pathway added by hand
lands at its first course, adding it twice is refused, the automatic one can't be removed, and
removing the hand-added one restores the learner as before; the notes migration set 6 notes to 0
marks with every observation's total unchanged; the marks split worked through on sample numbers
(direct 1 + 0.5, rubric criteria per indicator, untagging an indicator). **Not yet clicked through
in a browser, and nothing tried on the hosting** — follow "Verify" below.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check
   `SHOW COLUMNS FROM learner_pathways LIKE 'source';` returns one row. If not, Run JS script →
   `db:migrate`.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Verify:**
   - A learner → **View Profile**: their cards and tabs load, Assessments and Reports show their work.
   - The learner's **Pathways** card: **Add a pathway…**, then sign in as the learner (or a parent)
     — its courses are in My Courses and it shows on the Pathways tab. Remove it again.
   - A Teacher Observation: give a Note an indicator and marks; switch a question to **Rubric** and
     give each criterion an indicator; grade it and check the learner's competency scores.

**Rolling back:** restore the backup, then upload the earlier backend and portal zips (from commit
`8b3d109`).

---

## This release (23 Oct 2026) — buying on the website (cart, checkout, orders); a payment step after sign-ups; admin My profile; a profile photo editor; advance course coverage; Base plus's own session rate; gender Male/Female only; one login, several roles

**Backend, portal and website** from `curriculum` (branch `modules`) at `8d1f805` and
`curriculum-web` (branch `new`) at `231977c` (last rebuilt in the evening of 23 Oct). Since the
first build that day: Store item descriptions no longer show raw `<p>` tags, the Store and Projects
pages no longer say "online checkout is coming soon", gender is Male or Female only, and Base plus
has its own session rate. Includes
everything in "This release (22 Oct 2026, evening)" below and "one login, several roles"
(`451e662`), which wasn't in this folder before. **Upload the backend first**, then the portal,
then the website.

### What changed — website

- **Buying online.** Store items and Projects have **Buy now** and **Add to cart** (a quantity for
  Store items; "Add the materials kit" for a project that has one). A cart icon with a count shows
  in the header. **/cart** changes quantities and kits. **/checkout** asks for:
  - the buyer's details;
  - for projects, a parent account password and the child (a new one, or one who already has a
    login);
  - pickup at a hub or delivery, when there's something physical;
  - a review;
  - then the **Payment step** below.
  Each order is emailed to the buyer with a link to **/pay/…**, where they can pay any time in the
  next 14 days.
- **Payment step after sign-ups.** Home Schooling, Tech Club and Bootcamp sign-ups now end on a
  Payment step that shows the ways to pay switched on in the portal: M-Pesa Paybill, M-Pesa Send
  Money, bank transfer, cheque, cash. The family pays, then types in the M-Pesa code, bank
  reference or cheque number (or says cash is coming). The M-Pesa phone prompt shows
  "Coming soon" until Daraja is set up.
- **Bootcamp Enroll** asks for the child's date of birth instead of their age, and the enrolment
  form creates the parent's own login too (an email that already has an account must give its
  password).
- **Photos:** Store items and Projects show a gallery (arrows, thumbnails, swipe, full screen);
  listing cards show how many photos there are.
- The "Indicative price — final pricing confirmed at enquiry" line is gone, and product pages give
  search engines the real price. The Store and Projects pages no longer say "Prices shown are
  indicative. Online checkout is coming soon".
- **Store item descriptions** written in the portal's editor show as clean paragraphs, not raw
  `<p>` tags (fixed in the backend, so it needs the new backend). Descriptions everywhere on the
  website keep a blank line between paragraphs.

### What changed — portal

- **Billing → Orders:** website orders with their items, customer, pickup or delivery, and
  payment. **Start preparing**, **Ready for pickup** / **Mark dispatched** (with a note for the
  family), **Mark completed**, **Cancel**, and a printable packing slip. The family is emailed when
  it's ready, dispatched or cancelled. A paid order with projects gives them to the child by itself.
- **Billing → To confirm:** payments families report from the Payment step. **Confirm received**
  records the payment (and switches a fully paid sign-up or order on); **Reject** tells the family
  why.
- **Settings → Payments:** **How families can pay** (switch each way on, with its details) and
  **Delivery & pickup (website store)** (pickup at your in-person hubs; delivery for a flat fee).
  The M-Pesa (Daraja) connection is underneath.
- **Settings → Items → Goods** and a project's **Selling** panel: up to 12 photos each (crop, drag to
  reorder, the first is the cover). Projects have a **Materials Kit Price**.
- **Admin My profile:** the avatar in the header opens **My profile** / **Sign out**. My profile
  has the photo, name, job title, phone, password, the emails you receive and your organisation's
  admins.
- **Profile photo editor** wherever a profile photo is set (admin, educator, hub, learner, parent,
  supervisor, and the educator and learner forms): round crop, zoom, rotate, flip, brightness,
  contrast, and **Adjust** for a photo already uploaded. Supervisors can now upload a photo.
- **Settings → Educator pay:** a minimum course coverage before an advance — a % of the course's
  sessions **or** a number of sessions, whichever comes first (empty = no minimum, as before). The
  page is simpler, and Certificates and Payments use the same layout, full width.
- **Learner profile:** only the pathway the learner is placed in shows (Up next and the Pathway
  tab). The Progress Arc and Current Level Summary say what's left to unlock the next level in
  one line.
- **Settings → People & sharing → Users** is paginated (20 a page).
- **Settings → Educator pay → Base plus** has its own **Session rate** next to the commission, instead
  of riding on the Per session rate. Base plus is offered when both are set. A workspace already
  offering Base plus has its Per session rate copied in on Restart, so pay is unchanged.
- **Gender is Male or Female only** wherever it's asked: the learner form, the learner's profile,
  the Family page, the Home Learning household form, bulk import, and the website's Home Schooling
  and Tech Club sign-ups (which said Girl / Boy / Prefer not to say). Bootcamp enrolments and project
  orders, which don't ask, leave it blank instead of "other". A learner already saved as "other"
  keeps it until edited, when it must be chosen again.
- **One login, several roles** (from `451e662`): the same email saved as an educator, hub or parent
  can sign in as each; the login page asks which, and the header switches.

### Six new migrations, applied on Restart

- `20261022140000_add_user_extra_roles.js` — `users.extraRoles`.
- `20261023090000_create_payment_options_and_notices.js` — `payment_options`, `payment_notices`.
- `20261023100000_add_advance_coverage_to_claim_settings.js` — `claim_settings.advanceCoveragePercent`
  and `advanceCoverageSessions` (0 = no minimum).
- `20261023110000_add_phone_and_job_title_to_users.js` — `users.phone`, `users.jobTitle`.
- `20261023120000_create_store_orders.js` — `orders`, `order_items`, `assessments.gallery` and
  `kitPriceAmount`, invoice type `store_order`, number sequence `order`.
- `20261023130000_add_base_plus_session_rate.js` — `claim_settings.basePlusSessionRate`; copies the
  Per session rate into it where Base plus (a commission) is already set.

All additive (two widen an ENUM). No new npm package. **No new environment variable**, but the
order emails link to the website: the API uses `MAIL_WEBSITE_URL`, or else the first `https`
address in `PUBLIC_SITE_URL` — check that's `https://digifunzi.co.ke`.

### Backend (`backend-deploy.zip`)

From `8d1f805`, byte-identical in Dev, Live and Capable; 561 entries, 136 migrations, the newest
`20261023130000_add_base_plus_session_rate.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-DEoAHgau.js` |
| Live | `npm run build:live` | `index-QDY0DkD_.js` |
| Capable | `npm run build:capable` | `index-B_6znmJw.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call only its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://africa.digifunzi.com (Dev) | `npm run deploy:build:dev` | `Guide/dev/africa-digifunzi-com-dist.zip` (2932 KB) | 40 of 40 pre-rendered with content |
| https://digifunzi.co.ke (Live) | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` (2802 KB) | 26 of 26 pre-rendered with content |

Both checked: built site (no dev-server files), each calling its own API, `.htaccess` sending
`/cart`, `/checkout` and `/pay/…` to the app, and no "checkout is coming soon" note. The pages are
saved with text from the API at build time, and the hosted APIs don't have the description fix yet:
a Store item page may flash the old text until the page loads. **After the backend is deployed,
ask for the websites to be rebuilt once more** so the saved pages (and what search engines read)
are clean too.

### Checked so far

Server tests (57) and website tests (97) pass, and every build passes. Against a local database:
orders end to end through the service (19 checks: pickup, delivery fee, project + kit with a new
child, payment switching the order and the child on, every status step, cancelling an unpaid
order cancels its invoice), payment notices (21 checks), advance coverage (6 tests). In a browser
against the local API: the website from a Store item through the cart and checkout to the Payment
step (placing the order answered by a stand-in, so no emails went out); Billing → Orders with a
real test order; My profile; the photo editor (pick, rotate, zoom, save, Adjust); the Settings
pages. **Nothing is tried on the hosting yet, and no real order has been paid on a server** —
follow "Verify" below.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check
   `SHOW TABLES LIKE 'orders';` and `SHOW COLUMNS FROM users LIKE 'jobTitle';` each return one row.
   If not, Run JS script → `db:migrate`.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Settings → Payments** (as the website's admin): switch on the ways families can pay and set
   **Delivery & pickup** — until then only cash is offered and orders are collected from a hub.
   Give projects a **Materials Kit Price** if kits are sold.
5. **Website:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract.
6. **Verify:**
   - A Store item on the website: **Add to cart**, the cart icon, **/cart**, **/checkout** through
     to the Payment step. Place one small real order; it shows in **Billing → Orders** as Awaiting
     payment, and the buyer gets the order email with its pay link.
   - Report a payment from the Payment step (e.g. cash); confirm it in **Billing → To confirm** —
     the order turns **Paid**. Mark it **Ready for pickup** and **Completed**.
   - A project order with a new child: after payment, the child signs in and finds the project
     under Assessments.
   - A Home Schooling or Tech Club sign-up ends on the Payment step.
   - The header avatar → **My profile**; change the photo with **Adjust**.

**Rolling back:** restore the backup, then upload the earlier backend, portal and website zips
(from commit `7f44b6b`).

---

## This release (22 Oct 2026, evening) — website only: the bootcamp description sits under the name

**Website only**, from `curriculum-web` (branch `new`) at `8a8f28c`. The backend and portal in this
folder are unchanged — still the "22 Oct 2026, afternoon" ones below, which should go up first if
they aren't already.

- **Bootcamp pages:** the description now sits in the header, under the name and tagline; the
  separate "About this bootcamp" section is gone. A long description is still cut short with
  **Read more**.

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://digifunzi.co.ke | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` (2769 KB) | 25 of 25 pre-rendered with content |

Checked: built site (no dev-server files), calling its own API.

**Deploy:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract. **Verify:** open a
bootcamp — its description is under the tagline, with no "About this bootcamp" heading.

**Not in this folder yet:** one login holding several roles (curriculum `451e662`) is committed but
the backend and portal haven't been rebuilt with it.

---

## This release (22 Oct 2026, afternoon) — can-do checks in assessments; Base plus educator pay; Hub check-ins; bootcamp Enroll goes through an age-based diagnostic; home page programme buttons and a header Enroll page

**Backend, portal and website**, from `curriculum` (branch `modules`) at `3b5bee1` and
`curriculum-web` (branch `new`) at `aab635e`. Includes everything in "This release (22 Oct 2026)"
below — if that one isn't up yet, follow its notes too. **Upload the backend first**, then the
portal, then the website.

### What changed — portal

- **Can-do checks in assessments.** A new structured item, **Can-do check**, in every assessment
  type: the learner picks *I can do it independently*, *I can do it with help* or *I can't do it
  yet*. It marks itself — full marks, half marks, none (no marks in a survey). The three labels
  can be renamed on each item.
- **Base plus pay plan.** A third way of paying a part-time educator: each session pays the
  session rate (the base) plus the class's enrolled learners × a **commission rate**. Set the
  commission in **Settings → Educator pay**, then tick **Base plus** on an educator. A claim keeps
  the learner count and commission it was worked out on; the review dialog and the invoice PDF
  show the sum.
- **Hub check-ins** (sidebar **Hub Check-ins**). Customer Service check-ins with learning hubs:
  - A **schedule** per hub (one-off, weekly, monthly, quarterly, every 6 months or yearly; in person or online) with an
    Account Manager and a Training Lead. Check-ins are put on the calendar 90 days ahead.
  - **My Check-ins**: today, upcoming, overdue. One shared report per check-in, saved as a draft
    and submitted by either of the two. Issues and actions, each with an owner, a due date and an
    update history; they stay open until done, even after the report is submitted.
  - A check-in whose day passes with no report started becomes **Missed**; one with a draft
    becomes **Pending submission**. Reminders the day before and on the day, and for overdue
    actions, in the bell and by email.
  - **Who sees what:** the workspace owner sees everything. Staff need **Hub check-ins (Account
    Managers & Training Leads)** ticked in their access role (Settings → Staff roles), and then see
    only hubs they're assigned to. Tick **Hub check-ins: schedules & oversight** as well for the
    people who add schedules, see every hub and the overview, and cancel or reopen check-ins.
  - A reminder card on the dashboard when someone has a check-in today or a report overdue.

### What changed — website

- **Bootcamp Enroll goes through a diagnostic.** A bootcamp page has an **Enroll** button: the
  parent enters the child's age, the child takes a short diagnostic, the report shows, then the
  enrolment form. The diagnostic comes from the first of the bootcamp's pathways whose
  developmental stage covers that age — the parent never picks a pathway, and none is named. With
  no diagnostic for that age, the parent goes straight to the enrolment form.
- **Bootcamp page:** the "Pathways in this bootcamp" section is gone; price, dates, place, ages and
  **Enroll** sit in one booking card on the right. The "Prices shown are indicative" note is gone
  from the bootcamps list.
- **Home page:** the hero's buttons are now **Bootcamps**, **Home Schooling** and **Tech Clubs**;
  **Browse pathways** sits under the Vision, Mission and 2030 Goal cards.
- **The header's Enroll** (and the phone menu's) opens a new page, **/get-started**: one card per
  programme a family can join themselves, each into its own sign-up, and an **Ask us** link to the
  enquiry form. The footer's Enroll and the "Enroll a learner" banners still open the enquiry form.

### Two new migrations, applied on Restart

- `20261022120000_add_base_plus_educator_pay.js` — `claim_settings.commissionRate`;
  `teacher_claims.learnerCount` and `commissionRate`.
- `20261022130000_create_hub_checkins.js` — `checkin_schedules`, `checkin_sessions`,
  `checkin_actions`, `checkin_action_updates`.

Both additive. No new environment variable; no new npm package.

### One new cron job (recommended)

`npm run checkins:process`, **hourly**, from the backend's application root (cPanel → Cron Jobs,
the same way as `mail:process`). It puts check-ins on the calendar, marks them Missed / Pending
submission and sends the reminders. Without it the same happens whenever someone opens Hub
Check-ins, but reminders then only go out when the page is opened.

### Backend (`backend-deploy.zip`)

From `3b5bee1`, byte-identical in Dev, Live and Capable; 542 entries, 130 migrations, the newest
`20261022130000_create_hub_checkins.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-DoGFY4Pj.js` |
| Live | `npm run build:live` | `index-DeDFBvm8.js` |
| Capable | `npm run build:capable` | `index-EkKkmPhP.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://africa.digifunzi.com (Dev) | `npm run deploy:build:dev` | `Guide/dev/africa-digifunzi-com-dist.zip` (2907 KB) | 40 of 40 pre-rendered with content |
| https://digifunzi.co.ke (Live) | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` (2768 KB) | 25 of 25 pre-rendered with content |

One page more than last time in each: `/get-started`. Both checked: built site (no dev-server
files), each calling its own API. Live has no projects, store items or competitions listed, so
none are pre-rendered — that is the data, not a failed build.

### Checked so far

Server tests (46) and website tests (95) pass, and every build passes. Against a local database
and API: Hub check-ins through the service (32 checks) and over HTTP with real staff logins and
roles (14 checks — who may see, change, cancel); the bootcamp API returns each pathway's ages and
the diagnostic loads by age. The bootcamp booking card, home page buttons and **/get-started**
looked at in a browser on desktop and phone. **The Enroll → diagnostic → enrolment flow, Base
plus claims and can-do checks were not clicked through end to end, and nothing is tried on the
hosting yet** — follow "Verify" below.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check
   `SHOW TABLES LIKE 'checkin_sessions';` returns one row and
   `SHOW COLUMNS FROM claim_settings LIKE 'commissionRate';` returns one row. If not, Run JS
   script → `db:migrate`.
3. **Cron:** add `npm run checkins:process` hourly (see above).
4. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
5. **Website:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract.
6. **Verify:**
   - An assessment: add a **Can-do check** from Structured items, take it as a learner, and see
     it marked (half marks for "with help").
   - Settings → Educator pay: set a commission rate; an educator with **Base plus** sees it on a
     claim as session rate + learners × commission.
   - Hub Check-ins: add a schedule for a hub; the Account Manager (a staff login whose role has
     **Hub check-ins (Account Managers & Training Leads)**) sees it under My Check-ins, saves a draft and submits the report.
   - A bootcamp page on the website: the booking card with **Enroll**; Enroll asks the age, then
     shows the diagnostic (or the enrolment form when no pathway's stage covers that age). For a
     diagnostic, the bootcamp's pathways need **Public diagnostic** switched on and a stage age
     range that covers the child.
   - The website header's **Enroll** opens the page with Bootcamps, Home Schooling and Tech Clubs.

**Rolling back:** restore the backup, then upload the earlier backend, portal and website zips
(from commit `f98711a`).

---

## This release (22 Oct 2026) — assessment folders; full indicator lists on Performance Bands; pathway course arrows fixed; bootcamp page without "Enquire to book"; M-Pesa code included, switched off

**Backend, portal and website**, from `curriculum` (branch `modules`) at `c12fa9b` and
`curriculum-web` (branch `new`) at `c1b5229`. Includes everything in "This release (19 Oct 2026,
afternoon)" below — if that one isn't up yet, follow its notes too. **Upload the backend first**,
then the portal, then the website.

### What changed — portal

- **Assessment folders.** The Assessments page groups assessments into folders, the same way the
  Courses page does: **New Folder** (name, description, image, colour), folder cards with their
  colour on hover, **Add assessments**, **Edit folder**, **Delete folder** (its assessments stay,
  outside any folder), and **Add to / Move to folder** on each assessment's menu. Search looks
  through every assessment wherever it's filed, and shows each result's folder. Staff need the
  Assessments permission, as for any other change to assessments.
- **Performance Bands list every indicator.** A competency on a band — Progress Arc bands in every
  developmental stage, and a pathway's course ladder — now shows all the indicators it has in
  Settings → Competencies. Before, it showed only the indicators the curriculum's assessments had
  tagged (e.g. 6 of Computational Thinking's 10). Weights already set are unchanged; the newly
  shown indicators start at 0%.
- **Pathway course arrows work.** The up/down arrows on a pathway's courses (Curriculum →
  Competency Framework → Pathways) now reorder them; before, they saved nothing. The order shown
  is the order learners advance along.
- **M-Pesa — included, but off.** The M-Pesa code (paused, not tested against Safaricom) is in
  this release. With no `MPESA_*` keys in `.env` — none are needed — no Pay with M-Pesa
  button, Paybill number or payment prompt appears anywhere. What does change:
  - **Billing → M-Pesa** tab and **Settings → Payments** (owner only) appear; both say M-Pesa
    isn't set up.
  - **A bootcamp enrolment from the website now raises its invoice at sign-up** and emails it to
    the parent. **Mark paid** on the enquiry records the cash against that invoice instead of
    creating one.
  - **Recording a full payment** in Billing on a Home Learning, Tech Club or bootcamp website
    sign-up's first invoice now switches the sign-up on by itself, as Approve / Mark paid do.

### What changed — website

- **Bootcamp pages:** the two **Enquire to book** buttons and the price panel beside the details
  are gone. The price still shows in the header; any notes on what it includes appear as an
  "Included in the price" section; the details use the full width; a hub's preview opens under the
  "Running at" list.
- **Pay now with M-Pesa** after a sign-up is in the website too, but only shows when the API
  offers it — never while M-Pesa is off.

### Four new migrations, applied on Restart

- `20261021090000_create_mpesa_tables.js` — `mpesa_stk_requests`, `mpesa_transactions`,
  `leads.invoiceId`.
- `20261022090000_mpesa_accounts_links_operations.js` — `mpesa_accounts`, `payment_links`,
  `mpesa_operations`, `accountId` on the two M-Pesa tables.
- `20261022100000_create_assessment_folders.js` — `assessment_folders`, `assessments.folderId`.
- `20261022110000_align_pathway_course_order.js` — **data only**: lines each pathway's saved
  course list up with the order the Pathways tab already showed, and renumbers its course bands
  to match. Nothing visibly moves.

All additive (the last one rewrites course order only). No new environment variable is needed
(the `MPESA_*` ones are all optional); no new npm package.

### Backend (`backend-deploy.zip`)

From `c12fa9b`, byte-identical in Dev, Live and Capable; 528 entries, 128 migrations, the newest
`20261022110000_align_pathway_course_order.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-DczvbW6p.js` |
| Live | `npm run build:live` | `index-DLEjIx3n.js` |
| Capable | `npm run build:capable` | `index-CpageW8Y.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://africa.digifunzi.com (Dev) | `npm run deploy:build:dev` | `Guide/dev/africa-digifunzi-com-dist.zip` (2895 KB) | 39 of 39 pre-rendered with content |
| https://digifunzi.co.ke (Live) | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` (2756 KB) | 24 of 24 pre-rendered with content |

Both checked: built site (no dev-server files), each calling its own API, no "Enquire to book" on
any bootcamp page.

### Checked so far

Against a local database: assessment folders created, filled, renamed, emptied and deleted (a
duplicate name and another workspace's assessments refused); course folders unchanged; every local
pathway's course list and band order agree after the migration, and a reorder moves both. Server
tests, website tests and all builds pass. **Not yet clicked through in a browser, and not yet tried
on the hosting** — follow "Verify" below.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check
   `SHOW TABLES LIKE 'assessment_folders';` and `SHOW TABLES LIKE 'mpesa_accounts';` each return
   one row. If not, Run JS script → `db:migrate`.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Website:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract.
5. **Verify:**
   - Assessments: New Folder, add two assessments, open it, move one out from its card menu,
     delete the folder — both assessments are still listed.
   - A curriculum's Progress Arc → Performance Bands: a competency lists as many indicators as in
     Settings → Competencies.
   - Pathways: the arrows move a course, and the order stays after a page reload.
   - A bootcamp page on the website: no "Enquire to book", no price panel; the price is in the
     header.
   - Billing → M-Pesa says M-Pesa isn't set up, and no invoice shows a Paybill number.

**Rolling back:** restore the backup, then upload the earlier backend, portal and website zips
(from commit `fa6121d`).

---

## This release (19 Oct 2026, afternoon) — Estate Tech Club pages rebuilt for parents; club details in the hub form; a skeleton screen while the website starts

**Backend, portal and website**, from `curriculum` (branch `modules`) at `694c6e3` and
`curriculum-web` (branch `new`) at `0049c06`. Includes everything in "This release (19 Oct 2026)"
below — if that one isn't up yet, this replaces it (follow its notes too: database backup, three
more migrations, setting up a club package). **Upload the backend first**, then the portal, then the
website.

### What changed — portal

- **Learning Hubs → a non-school hub's form** has a new **Club details for parents** section:
  youngest and oldest age, children per class, **session times** (day, start, end — when the club
  meets, separate from the venue's opening hours), an "About the club, for parents" description,
  and **FAQs**. All optional; whatever is left blank is simply not shown on the website. School
  hubs don't have the section.

### What changed — website

- **Estate Tech Club pages** are rebuilt around what a parent needs to decide:
  - the header shows the location and **"From KSh … / month"**, with four tiles under the name —
    ages, club sessions (or opening hours when no sessions are set), class size, in person / online;
  - the card beside the photos stays in view and shows the price, the session times and **Join
    this club** above the contact details;
  - **Membership & prices** comes straight after the photos (two cards a row; the "add more
    children" line only on the biggest package that allows it; "Save … per child" only on family
    packages), then **How joining works** (four steps), **About the club** (the parent description
    when set), amenities — **desk pricing is no longer shown** on club pages — a shorter map, and
    **Questions parents ask** (the club's FAQs plus payment / start / adding a child);
  - one closing banner (Join now · See all clubs).
  The bootcamp hub page and Home Schooling look exactly as before.
- **Skeleton screen while the site starts.** Pages used to show raw, unstyled HTML for a moment
  (the pre-rendered pages carry their text but not their styles). Now grey placeholder shapes of
  the header, title and cards show until the page is ready (6 seconds at most; the page shows
  after 15 seconds even if the scripts never load). Search engines still read the full page.

### One new migration, applied on Restart

`20261019120000_add_club_details_to_learning_hubs.js` — `learning_hubs.clubDetails` (JSON, empty
until a club's details are filled in). Additive. No new environment variable; no new npm package.

### Backend (`backend-deploy.zip`)

From `694c6e3`, byte-identical in Dev, Live and Capable; 501 entries, 124 migrations, the newest
`20261019120000_add_club_details_to_learning_hubs.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-CtT1p5TE.js` |
| Live | `npm run build:live` | `index-00CrxKSq.js` |
| Capable | `npm run build:capable` | `index-Cizzw49C.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://africa.digifunzi.com (Dev) | `npm run deploy:build:dev` | `Guide/dev/africa-digifunzi-com-dist.zip` (2895 KB) | 39 of 39 pre-rendered with content |
| https://digifunzi.co.ke (Live) | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` (2735 KB) | 24 of 24 pre-rendered with content |

Both checked: built site (no dev-server files), the skeleton in every page, every page saved
visible, each calling its own API.

### Checked so far

Locally against a local database: the club page at desktop and phone widths with sample club
details and packages (since removed); the skeleton on a throttled connection (skeleton first, then
the page), with JavaScript off (the page, no skeleton) and in dark mode. The hub form's new section
was checked by building, not yet clicked through in a browser. Server tests and website tests pass;
all builds succeed. **Not yet tried on the hosting** — follow "Verify" below.

### Deploy order

1. **Take a database backup.**
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check
   `SHOW COLUMNS FROM learning_hubs LIKE 'clubDetails';` returns one row (and, if the morning
   release wasn't up yet, `SHOW TABLES LIKE 'club_memberships';`). If not, Run JS script →
   `db:migrate`.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Website:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract.
5. **Fill in each club's details:** Learning Hubs → the club → Edit → Club details for parents
   (ages, session times, class size, parent description, FAQs). Check each club package's
   "Children included" in Billing → Packages → Tech Club packages.
6. **Verify:**
   - Open the website on a phone: grey shapes appear first, then the page (no unstyled flash).
   - A club page shows the price in the header and side card, the quick-fact tiles, prices before
     About, no desk pricing, and the FAQs you entered.
   - The bootcamp hub page (from a bootcamp's "Running at" list) still shows its spaces and hours.

**Rolling back:** restore the backup, then upload the earlier backend, portal and website zips
(from commit `c990e68`, or `efac4a8` if the morning release wasn't up either).

---

## This release (19 Oct 2026) — Estate Tech Clubs sign-up from the website; course folders; assessment marks to one decimal place

**Backend, portal and website**, from `curriculum` (branch `modules`) at `ed08bc8` and
`curriculum-web` (branch `new`) at `dd6c254`. **Upload the backend first**, then the portal, then
the website — the website's club pages read new API addresses.

### What changed — Estate Tech Clubs

Parents can now join a club themselves, the same way families sign up for Home Schooling.

- **Website:** each club page has a **Membership & prices** section and a **Join this club**
  button (it replaces "Enquire about this club"; a club with no package on the website still shows
  the enquiry button). Joining is four steps at `/estate-tech-clubs/<club>/join` — package, parent,
  children, review — and creates the parent's login, a login per child and the first month's
  invoice. Club cards on `/estate-tech-clubs` show "From KSh … / month".
- **Until the payment is approved** both logins show "payment pending" with the amount.
- **Admin → Tech Clubs** (new in the sidebar): the families who joined, filtered by club and status.
  **Approve payment** (records the cash payment and unlocks the logins) or **Decline** (cancels the
  invoice and removes the accounts); **Place child** in one of the club's classes — from then on
  attendance, assessments and reports work as usual; pause or cancel a membership (children leave
  their class); remove or add back a child; **Invoice month** per family or for everyone.
- **Billing → Packages** has a second panel, **Tech Club packages**: price, children included,
  which clubs it's offered at (none ticked = every club), "Show on the website".
- **Parents** see the club under **My Family** (and can add children into paid places) and its
  invoices in their portal. Each sign-up also arrives in **Enquiries** ("Open membership") and as a
  notification.
- **Staff roles** get a new **Tech Clubs** permission (off for existing roles until ticked);
  approving needs Billing → Edit, invoicing Billing → Add.

### What changed — courses and assessments

- **Course folders.** Courses → **New Folder** (name, description, image, colour). Folder cards
  sit above the courses, the same size as a course card, and show the folder's colour on hover.
  Inside a folder: **Add courses**, **Edit folder**, **Delete folder** (its courses stay, outside
  any folder). Each course's ⋮ menu has **Add to / Move to folder**. Search looks through every
  course wherever it's filed. A course shared with another admin arrives outside any folder.
- **Assessment marks to one decimal place.** Points and indicator marks round to one decimal as
  they're typed (30.123 → 30.1) and on save, so totals no longer show long decimals. Even splits
  across indicators add up exactly (10 across 3 → 3.3 + 3.3 + 3.4). An existing assessment is
  rounded the next time it's saved, keeping each question's total.

### What changed — website

- Six unused images removed from the site (about 2 MB smaller).

### Three new migrations, applied on Restart

- `20261019090000_create_tech_club_memberships.js` — new tables `club_packages`,
  `club_memberships`, `club_membership_children`; `billing_invoices.clubMembershipId`;
  `leads.clubMembershipId`; and **`billing_invoices.invoiceType` gains `tech_club`** (the column's
  list of values is altered — hence the backup).
- `20261019100000_create_course_folders.js` — new table `course_folders`; `courses.folderId`.
- `20261019110000_add_description_and_image_to_course_folders.js` — `course_folders.description`,
  `course_folders.coverImage`.

All additive: no existing row changes. No new environment variable (club sign-ups use the existing
`PUBLIC_CONTENT_ADMIN_ID` — the admin whose clubs the website shows); no new npm package.

### Backend (`backend-deploy.zip`)

From `ed08bc8`, byte-identical in Dev, Live and Capable; 500 entries, 123 migrations, the newest
`20261019110000_add_description_and_image_to_course_folders.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-BrwzlmDt.js` |
| Live | `npm run build:live` | `index-BHOWISmR.js` |
| Capable | `npm run build:capable` | `index-CRMt_1rI.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://africa.digifunzi.com (Dev) | `npm run deploy:build:dev` | `Guide/dev/africa-digifunzi-com-dist.zip` (2836 KB) | 39 of 39 pre-rendered with content |
| https://digifunzi.co.ke (Live) | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` (2700 KB) | 24 of 24 pre-rendered with content |

Both checked to load the built site (no dev-server files). The club pages' packages are fetched in
the browser, so they appear once the backend is up and a package is on the website.

### Checked so far

Locally, against a local database with email switched off: the whole Tech Club flow (sign-up,
payment pending, placing a child, approval, the parent's invoices and My Family, monthly invoices,
pause and reactivate, remove and add back, decline, a refused sign-up leaving nothing behind) — 47
checks; course folders (create, duplicate name refused, add, another workspace's course refused,
remove, edit, delete keeping the courses, description and image); marks rounding on save. Server
tests and website tests pass; all builds succeed. **Not yet clicked through in a browser or tried on
the hosting** — follow "Verify" below.

### Deploy order

1. **Take a database backup** (tables are added and `billing_invoices.invoiceType` is altered).
2. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check
   `SHOW TABLES LIKE 'club_memberships';` and `SHOW COLUMNS FROM course_folders LIKE 'coverImage';`
   each return one row. If not, Run JS script → `db:migrate`.
3. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
4. **Website:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract.
5. **Set up a club for sign-ups:** Billing → Packages → Tech Club packages → New package, tick "Show
   on the website"; make sure the club has at least one class (Classes) to place children in.
6. **Verify:**
   - The website: a club page shows its packages and "Join this club"; joining with a test family
     shows the confirmation with the amount and logins; signing in as that parent shows "payment
     pending".
   - As the admin: Tech Clubs shows the sign-up; Place child, then Approve payment; the child's
     login opens the learner portal; Decline a second test sign-up to remove it.
   - Courses: create a folder with an image, add courses, hover it, open it, delete it.
   - An assessment: type 30.123 in a points box → it becomes 30.1.
   - **Email:** sign-up and invoice emails go through Brevo; until the three Brevo DNS records for
     digifunzi.com are back (TXT `brevo-code:…`, CNAMEs `brevo1._domainkey`, `brevo2._domainkey`),
     they may land in spam.

**Rolling back:** restore the backup, then upload the earlier backend, portal and website zips
(from commit `efac4a8`). Restore the backup first — the older backend stops on start-up if the
database lists migrations it doesn't have.

---

## This release (16 Oct 2026, afternoon) — Educator pay types and two invoices per claim; Payments in the educator portal; claims as pages; supervisors by school; where each billing invoice came from; clearer website images

**Backend, portal and website**, from `curriculum` (branch `modules`) at `d412a41` and
`curriculum-web` (branch `new`) at `cbf5dd6`. Upload the backend and portal together; the website
can go up at the same time.

### What changed — educator pay and claims

- **Rates are set once for everyone**, in **Settings → Educator pay**: part-time rates per
  session, per hour and per day, and the advance %. Leave a rate empty and that way of paying isn't
  offered. Billing → Educator Claims → "Session rates" and each educator's own rate are gone.
- **Each educator is tagged Full time or Part time** on the educator form. Full-time educators are
  paid outside the portal and **can't claim** (their claims page says so). Part-time educators get
  one or more ways of being paid (per session, hourly, daily) and **pick one per claim**; once a
  course has a claim, it stays on that way.
- **Every claim carries two invoices, both required:** the claim invoice the system generates from
  the claim's figures, and the educator's eTIMS PDF.
- **Request payment is one screen**: how the educator is paid (each choice shows what it comes to),
  the amount and how it's worked out, advance or full payment only when both are open, the two
  invoices as a checklist (the claim invoice previews inside the pop-up), and Send naming what's
  still missing.
- **Changing a rate only affects claims sent afterwards.** A claim keeps the figures it was sent
  with, and so does its invoice.
- **Educator portal:** one **Payments** item in the menu with **Claims | Invoices** tabs. Payments
  follows the hub picked at the top (Home Learning counts as a hub): the list and its totals are
  that hub's, Invoices shows that hub's claims, and picking a hub on a course's claim page goes to
  that hub's claims. An invoice opens **beside the list**, with Download and Open in new tab. The
  educator's hub picker now also lists hubs where they teach a class without being linked to them.
- **Supervisor portal:** a claim opens as **a page of its own** (not a pop-up), its claim invoice and
  eTIMS invoice opening beside it. **My Educators** has a **School** picker and, for all schools,
  groups educators under each school; **Claims** has School first, then that school's educators.
  The coloured strip on claim and educator cards is gone.
- **Admin:** a claim from Billing → Educator Claims opens as a page too (`/billing/claims/…`), and
  **Claim invoices** (a button on that tab) lists every invoice generated from a claim as **Pending
  payment** or **Paid**, with totals that filter, a school filter, search, and the invoice beside
  the list. Declined claims aren't listed (their invoices are void). Links in older notifications
  and emails open the new pages.

### What changed — billing

- **Every invoice says where it came from.** Billing → Invoices has tabs per source — All,
  Subscriptions, Hub usage, Home Learning, Bootcamps (and Learner fees when there are any) — each
  with how many and what's still owed, a **school** filter, and a **From** line on every row that
  links to the bootcamp, household, hub, customer or learner behind it ("From Workplace Bootcamp ·
  Bobby · made automatically ↗"). The invoice page shows **Created from**. Worked out from what each
  invoice already records, so older invoices show it too. Invoice numbers are unchanged.
- The © year in footers and sidebars is the current year.

### What changed — website

- **Clearer images:** the browser tab and phone home-screen icon are the "d" mark; the home page's
  hero is the same picture, now sharp; the "Ready to get started?" banner shows the boy at the left
  and the girl at the right (large screens); link previews on WhatsApp, Facebook and LinkedIn show
  the brand banner with both children and the wordmark (`og-default.png`, 1200×630).
- **Page polish** from `235f9bf`: detail pages (bootcamp, competition, pathway, project, store item,
  hub, Estate Tech Club) share one header, section and button layout; each item in the home hero's
  list opens its page; the "No club near you yet?" banner is gone from Estate Tech Clubs.

### One new migration, applied on Restart

`20261016110000_add_educator_pay_types.js`:
- `claim_settings`: adds `hourlyRate` and `dailyRate` (both empty — **only per-session claims are
  possible until those rates are set** in Settings → Educator pay); `sessionRate` may now be empty.
- `teachers`: adds `payRateTypes`; every educator starts on "session" (plus hourly or daily if
  their old payment-terms field said so). `teachers.sessionRate` is kept but no longer read.
- `teacher_claims`: adds `rateType`, `rate`, `unitsTotal`, `unitsDelivered`, `teacherEmail`,
  `teacherPhone`; existing claims are filled in as per-session.

No new environment variable; no new npm package.

**Check who is tagged full time before uploading** — after this release they can no longer claim:
`SELECT firstName, lastName, email FROM teachers WHERE employmentType = 'full_time';`
For anyone listed who should claim, switch them to Part time on their educator form after uploading.

### Backend (`backend-deploy.zip`)

From `d412a41`, byte-identical in Dev, Live and Capable; 488 entries, 120 migrations, the newest
`20261016110000_add_educator_pay_types.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-bR3WOfVW.js` |
| Live | `npm run build:live` | `index-Bten5EwK.js` |
| Capable | `npm run build:capable` | `index-BumvquxU.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`; each checked
to call its own API.

### Website

| Site | Build | Zip | Pages |
|---|---|---|---|
| https://africa.digifunzi.com (Dev) | `npm run deploy:build:dev` | `Guide/dev/africa-digifunzi-com-dist.zip` (4621 KB) | 39 of 39 pre-rendered with content |
| https://digifunzi.co.ke (Live) | `npm run deploy:build` | `Guide/live/digifunzi-co-ke-dist.zip` (4485 KB) | 24 of 24 pre-rendered with content |

Both checked to load the built site, call their own API and carry the new icons and preview image.

### Checked so far

Locally, in a browser against a local database: the educator's Payments (switching hubs, the
course claim page, invoices beside the list), the one-screen Request payment, a claim sent,
approved by the supervisor and paid, the supervisor's claim page and school pickers, the admin's
claim page and Claim invoices, and Billing's source tabs, school filter and links. The server tests
pass and all builds succeed. **Not yet tried on the hosting** — follow "Verify" below.

### Deploy order

1. **Take a database backup** (columns are added and `claim_settings.sessionRate` is altered).
2. Run the full-time check above.
3. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check
   `SHOW COLUMNS FROM teachers LIKE 'payRateTypes';` returns one row. If not, Run JS script →
   `db:migrate`.
4. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
5. **Website:** upload `digifunzi-co-ke-dist.zip` to the `https://digifunzi.co.ke` document root and Extract.
6. **Settings → Educator pay:** check the per-session rate and the advance %, and add hourly or daily
   rates if any educator is paid that way.
7. **Verify:**
   - As an educator: Payments shows Claims | Invoices; switching the hub at the top changes the
     list; Request payment shows the amount and the two invoices; View opens the claim invoice
     inside the pop-up.
   - As a supervisor: a claim opens as a page; Claim invoice and eTIMS invoice open beside it;
     My Educators' School picker groups educators.
   - As the admin: Billing → Invoices shows the source tabs and From lines; Billing → Educator
     Claims → Claim invoices lists the claim invoices.
   - The website (https://digifunzi.co.ke): the tab shows the "d" icon; the closing banner shows both children.

**Rolling back:** restore the backup, then upload the earlier backend, portal and website zips
(from commit `e11b1fe`). Restore the backup first — the older backend stops on start-up if the
database lists migrations it doesn't have.

---

## This release (16 Oct 2026) — Unsaved assessments, courses and sessions kept in the workspace and shown as draft cards; bootcamp images, hub photo limit, crop on upload, exact map pins

**Backend and portal**, from `curriculum` (branch `modules`) at `4d01f50`. Upload them together.
The website is unchanged — the 15 Oct website zip in this folder stays as it is.

### What changed

- **Unsaved work is kept in the workspace, not in one browser.** Many people work under one
  account, so the assessment builder, Add Course, Edit Course and the course session editor now
  save what is being typed as a **draft** on the server, a few seconds after typing stops (at most
  every 10 seconds) and straight away when the tab is switched, closed or left. A line beside
  Save shows "Draft saved · 10:42". Each new assessment or course, and each editing visit, gets a
  draft of its own, so people building at the same time never overwrite each other; if two people
  carry on the same draft at once, the second person's work is kept as a separate draft and they
  are told so.
- **Drafts show as cards.** On the Assessments and Courses pages each draft is a card at the front
  of the grid — dashed amber border, an **UNSAVED DRAFT** label, the name typed so far, what it is
  ("New course, not saved yet", "Changes to …", "Session changes in …") and who last edited it
  and when. **Continue** opens the form with the draft in it; the bin deletes it (for everyone).
  Search covers drafts, and both filter menus have **Unsaved drafts**. On a course's page, a
  session with a draft has a dashed amber row with the label (click it to carry on), and the label
  sits beside the course's status when its details have unsaved changes.
- **Opening something with a draft waiting** (editing an assessment, a course or a session) asks
  "Pick up where you left off?" — **Restore**, **Discard** (deletes it for everyone) or **Not now**
  (opens the saved version and leaves the draft).
- **Saving** deletes the draft. Deleting an assessment, a course or a session deletes its drafts.
  Draft saves are not written to the Activity log (the Save that follows is). Staff need Add or
  Edit on Assessments (or Courses) to keep drafts.
- **Bootcamp images:** up to 3 more images after the cover, shown on the website's bootcamp page.
- **Hub photos are limited to 3** (the website shows them as the club's gallery).
- **Crop on upload** for bootcamp and hub images.
- **Exact map pins on the website:** a club's page pins the spot its Google Maps link points to
  (short `maps.app.goo.gl` links included) instead of searching for the typed address. The
  backend follows the link to Google itself — it needs outbound HTTPS, which it already uses for
  email.

The 15 Oct website already asks for the bootcamp images and the map pin; with this backend they
appear.

**Three new migrations**, applied on Restart:

- `20261015100000_add_images_to_bootcamps.js` — `bootcamps.images` (JSON, nullable). Additive.
- `20261016090000_create_assessment_drafts.js` — a table for assessment drafts.
- `20261016100000_create_drafts.js` — the `drafts` table for all three kinds; moves any rows from
  `assessment_drafts` into it, then drops `assessment_drafts`.

No new environment variable; no new npm package. The old browser-only drafts (never released) are
gone; nothing to clean up.

**Hubs with more than 3 photos can't be saved until some are removed.** Check before uploading:
`SELECT name, JSON_LENGTH(photos) AS photos FROM learning_hubs WHERE JSON_LENGTH(photos) > 3;`
— for any listed, remove photos down to 3 when next editing the hub.

### Backend (`backend-deploy.zip`)

From `4d01f50`, byte-identical in Dev, Live and Capable; 487 entries, 119 migrations, the newest
`20261016100000_create_drafts.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-Oq2jfLOc.js` |
| Live | `npm run build:live` | `index-B9Tl3z56.js` |
| Capable | `npm run build:capable` | `index-qtbSkMdV.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`.

### Checked so far

The drafts API was checked against a local database for all three kinds (start, update, a stale
write refused, one workspace never seeing another's drafts, delete, drafts of deleted records
removed, nothing in the Activity log), and the portal builds. **Not yet tried in a browser or on
the hosting** — follow "Verify" below on Dev first.

### Deploy order

1. **Take a database backup** (tables are added and one is dropped).
2. Run the hub photo check above.
3. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check
   `SHOW TABLES LIKE 'drafts';` returns one row, `SHOW TABLES LIKE 'assessment_drafts';` none, and
   `SHOW COLUMNS FROM bootcamps LIKE 'images';` one row. If not, Run JS script → `db:migrate`.
4. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root (Ctrl+F5).
5. **Verify:**
   - Start a new quiz, type a name, wait about 10 seconds: "Draft saved" shows by Save. Go back
     to Assessments: an amber **UNSAVED DRAFT** card is first. Continue opens it; Save removes the
     card.
   - Do the same with Add Course, and with a session (type, then Next): the course page shows the
     session's amber row until the save goes through.
   - Signed in to the same account on another computer, the draft cards show there too.
   - Add an extra image to a bootcamp: it shows on the website's bootcamp page
     (https://digifunzi.co.ke/bootcamps/…). A club with a Google Maps link shows its exact pin.

**Rolling back:** restore the backup, then upload the 15 Oct backend and portal zips (from commit
`5436597`). Restore the backup first — the older backend stops on start-up if the database lists
migrations it doesn't have.

---

## This release (15 Oct 2026, website) — Estate Tech Clubs, new header and footer, bootcamp and club pages redesigned

**Website only in this folder's zip**, from `curriculum-web` (branch `new`) at `1550c04`. The
backend and portal were **not** rebuilt this time (their code is committed at `583653e`, see
"Backend and portal, not yet bundled" below).

### What changed

- **Estate Tech Clubs** (`/estate-tech-clubs/`): every active, non-school learning hub, with its
  own page per club (`/estate-tech-clubs/<club-name>/`) — photos, about, amenities, days and
  hours, an Enquire button and a **Location** map. Each club page is in the sitemap and marked to
  search engines as a local place. A club added in the portal shows on the list straight away;
  its own page is saved for search engines at the next website rebuild.
- **Header:** Bootcamps · Home Schooling · Estate Tech Clubs · Schools · Pathways, then Enroll.
  The logo is the "digifunzi" wordmark only. **Footer:** Programmes and More columns; the
  separate "Chat on WhatsApp" link is gone (the floating button stays).
- **Home page** "Ways to learn with us": Bootcamps, Home Schooling, Estate Tech Clubs, Schools,
  Pathways, Store.
- **Bootcamp page:** facts (dates, where, price) and Enquire up front; the images on the right,
  each shown whole, with arrows, thumbnails and a full-screen view; the curriculum description
  has Read more.
- **Cards** (bootcamps, clubs): a clean image with the name below, the same size with or
  without an image.
- **Privacy page:** one line saying the club pages show a Google map.

### Works with the current backend

Uploaded with today's backend, everything above works except two extras that need the new
backend: a bootcamp's **extra images** (only the cover shows) and the map's **exact pin** (the
map uses the typed address instead).

### Website (this folder's zip)

`NODE_OPTIONS="--network-family-autoselection-attempt-timeout=5000" npm run deploy:build` (Live,
`digifunzi-co-ke-dist.zip`): **24/24 routes**, 20 URLs in `sitemap.xml` including the 5 club
pages. Dev (`africa-digifunzi-com-dist.zip`, `deploy:build:dev`): **39/39 routes**, 37 URLs, the
noindex header in `.htaccess`.

### Deploy order

1. Upload the website zip to its document root and Extract, replacing the existing files (keep
   `.well-known`, `cgi-bin`, `.user.ini`, `php.ini` and the Google verification file).
2. **Verify** (Ctrl+F5): the header shows the five links and Enroll; `/estate-tech-clubs/` lists
   the clubs and each opens with its map; a bootcamp page shows its image on the right.
3. Search Console (Live): URL Inspection → Request indexing on `/estate-tech-clubs/`.

### Backend and portal, not yet bundled (bundled in the 16 Oct release above)

Committed at `583653e` (curriculum, `modules`), for a later release: unsaved assessments,
courses and sessions kept as drafts and offered back; up to 3 extra images per bootcamp
(migration `20261015100000_add_images_to_bootcamps.js`, additive); hub photos capped at 3; a
crop step when uploading bootcamp and hub images; the map pin for the website.

---

## This release (15 Oct 2026) — Website pages reach search engines with their content; enquiries show how the family found the website

**Website, backend and portal.** Website from `curriculum-web` (branch `new`) at `ce26f35`;
backend and portal from `curriculum` (branch `modules`) at `09bb3d9`. The website can go up on
its own and first; the backend and portal go up together.

### What changed

- **The fault this fixes.** The 14 Oct `digifunzi.co.ke` zip was built while the dcf-api app's
  `PUBLIC_SITE_URL` lacked `http://localhost:4199`, the address the build's page-capture step
  uses. So eight pages were saved without their content — Pathways, Bootcamps, Projects, Store,
  Competitions and Home Schooling showed "We couldn't load this: Network Error", and the pathway
  and bootcamp pages "not found", marked for search engines to ignore. Visitors saw the real pages
  (the browser reloads the content), but Google read the saved copies. **The setting is now
  `PUBLIC_SITE_URL=https://digifunzi.co.ke,https://www.digifunzi.co.ke,http://localhost:4199`**
  (checked on 15 Oct). The website build now stops with an error naming the pages if this happens
  again, instead of producing a zip.
- **Search details on the website:** the home page heading is now "Robotics, AI & coding for kids
  in Kenya"; Store and Projects are kept out of search results while they have nothing in them;
  `sitemap.xml` lists page addresses only and leaves out pages kept out of search; the
  organisation is described to search engines as an educational organisation and a local business
  in Thika.
- **Enquiries show how the family found the website:** the website remembers the first page a
  visitor opened, the site that sent them (Google, Facebook…) and any campaign tag, for 30 days,
  and sends it with any form. Each new enquiry on the Enquiries page shows a line like
  "Found us: **Google search** → /bootcamps/". Enquiries from before this release have no such
  line. The website's privacy page says so (updated 15 Oct 2026).

**One new migration**, `20261015090000_add_visit_source_to_leads.js`: adds `leads.visitSource`
(JSON, nullable). Additive. No new environment variable; no new npm package. Until the backend
is updated, the website's new information is simply ignored — nothing fails.

### Website (`digifunzi-co-ke-dist.zip`)

`NODE_OPTIONS="--network-family-autoselection-attempt-timeout=5000" npm run deploy:build` in
`digifunzi-landing/`, against the Live API: **16/16 routes**, every list and detail page with its
content; 12 URLs in `sitemap.xml` (Projects and Store left out — nothing is for sale on Live yet;
they return by themselves once something is, after a rebuild). 171 files.

### Backend (`backend-deploy.zip`)

From `09bb3d9`, byte-identical in Dev, Live and Capable; 476 entries, 116 migrations, the newest
`20261015090000_add_visit_source_to_leads.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-DH7EJzqp.js` |
| Live | `npm run build:live` | `index-DNPrJ7QE.js` |
| Capable | `npm run build:capable` | `index-D1P6e-en.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`.

### Deploy order

1. **Website:** upload `digifunzi-co-ke-dist.zip` to the `digifunzi.co.ke` document root and
   Extract, replacing the existing files (keep `.well-known`, `cgi-bin`, `.user.ini`, `php.ini`).
2. **Verify the website** (Ctrl+F5, then View source):
   `https://digifunzi.co.ke/pathways/digital-exploration/` has the title "Digital Exploration
   Pathway | Digifunzi" and no `noindex`; `https://digifunzi.co.ke/sitemap.xml` lists 12 addresses.
3. **Take a database backup** (one column is added).
4. **Backend:** upload `backend-deploy.zip` to the dcf-api app folder, Extract, Restart. Check the
   column exists (`SHOW COLUMNS FROM leads LIKE 'visitSource';`); if it doesn't, Run JS script →
   `db:migrate`.
5. **Portal:** upload `assets.zip` + `index.html` to the `dcf.digifunzi.com` document root.
6. **Verify the portal:** send a test enquiry from `https://digifunzi.co.ke/contact/`; in the
   Live portal's Enquiries it shows "Found us: …".
7. In **Google Search Console**, submit `https://digifunzi.co.ke/sitemap.xml` and use URL
   Inspection → Request indexing on `/bootcamps/` and the bootcamp's page.

**Rolling back:** restore the backup, then upload the 14 Oct backend and portal zips. Don't roll
the website back: the 14 Oct website zip is the faulty one.

---

## This release (14 Oct 2026, website) — Two websites: digifunzi.co.ke for Live, africa.digifunzi.com for Dev; the "digifunzi" wordmark in the logo

**Website only**, from the `curriculum-web` repo (branch `new`). Nothing for the portal or
Capable. The website is now built **twice**, one per system:

| Website | Data from | Build | Zip | In |
|---|---|---|---|---|
| **`https://digifunzi.co.ke`** | **Live** — `dcf-api.digifunzi.com` (learners sign in at `dcf.digifunzi.com`) | `npm run deploy:build` (`.env.production`) | `digifunzi-co-ke-dist.zip` | `Guide/live/` |
| `https://africa.digifunzi.com` | Dev — `nodeapp.digifunzi.com` (learners sign in at `curriculum.digifunzi.com`) | `npm run deploy:build:dev` (`.env.dev`) | `africa-digifunzi-com-dist.zip` | `Guide/dev/` |

Both carry the new logo: the mascot plus the "digifunzi" wordmark image instead of the typed name
(white on dark backgrounds: the footer, and dark mode). The settings for each build are listed in
`digifunzi-landing/.env.example`.

### digifunzi.co.ke (this folder's zip)

`NODE_OPTIONS="--network-family-autoselection-attempt-timeout=5000" npm run deploy:build` in
`digifunzi-landing/`, against the Live API: **16/16 routes** pre-rendered — the 12 main pages,
**1 pathway and 1 bootcamp** (all Live had published), `200.html`, `404.html`; 14 URLs in
`sitemap.xml`. Every canonical address, share link, `sitemap.xml` and `robots.txt` say
`https://digifunzi.co.ke`. Rebuild and re-upload whenever more is published on Live, so each item
gets its own page and its place in the sitemap (the lists themselves update on their own).

**Live API setting** (already in place on 14 Oct — the site's forms were checked to be accepted):
`PUBLIC_SITE_URL=https://digifunzi.co.ke,https://www.digifunzi.co.ke` on the dcf-api app. The
site lists only what belongs to the admin in the Live app's `PUBLIC_CONTENT_ADMIN_ID`, which since
the merge is the organisation key `ce824ad7-4e94-4ce1-a83a-81aaca6f4d94`; a bootcamp also needs
"List on the website" ticked.

### Deploy order

1. Upload `digifunzi-co-ke-dist.zip` to **the `digifunzi.co.ke` document root** and Extract,
   replacing the existing files (keep `.well-known`, `cgi-bin`, `.user.ini`, `php.ini`).
2. **Verify** (Ctrl+F5): `https://digifunzi.co.ke/bootcamps/` lists the bootcamp and its page
   opens; `https://digifunzi.co.ke/pathways/` lists the pathway; a test enquiry from Contact
   appears in the **Live** portal's Enquiries; the header shows the wordmark.

---

## This release (14 Oct 2026) — One organisation for all admins; invites reuse deleted people's emails; hover sidebar

**Backend and portal rebuilt for Live and Capable** from commit `55897b9` (curriculum, branch
`modules`; the code is `a4a4253` and `55897b9`) — the same code Dev received earlier on 14 Oct,
where the admin merge was rehearsed and checked (two admins, both then saw the same data). The
website has not changed. Upload the backend and the portal together.

**One new migration**, `20261013110000_add_organisation_to_users.js`: adds `users.organisationId`
and `curricula.mergedFromAdminId`, both nullable. Additive. No new npm package (`package.json`
only gained two scripts), so Run NPM Install is not needed. **On Dev the migration did not apply
on Restart** — it took Run JS script → `db:migrate`; step 4 below covers that.

**One new, optional environment variable**, `ORG_BASE_EMAIL` — only for the merge: the email of
the admin whose data stays as it is and whom the others join. On Live: `admin@digifunzi.com`.

### What changed

**One organisation, equal admins.** Until now every admin had a separate workspace. Admins now
share one pool: every admin of the organisation sees, adds, changes and deletes the same content,
with the same rights.

- **Settings → People & sharing → Admins → Add Admin** puts the new admin in your organisation
  (it used to give them an empty workspace of their own).
- Admins who already have separate workspaces are joined by the **merge** below — until it runs,
  nothing changes for them.
- Notifications meant for "the admin" go to every admin. The activity log, Settings → Emails and
  the Users list cover the whole organisation; Users shows each admin as "The whole organisation".
- **Sharing** is hidden once there are two or more admins; the Admins card shows how many there
  are.
- The website keeps showing what it showed before, and nothing of another admin's is published by
  the merge.

**Invites no longer fail for deleted people.** Deleting an educator, hub or learner left its
login behind, still holding the email, so inviting that email as staff (or adding it as an
educator, hub, learner or supervisor) failed with "already registered". Such a leftover login is
now removed and the email reused. A real clash says what the email is used by.

**Sidebar opens on hover.** The desktop sidebar is a row of icons that opens to full width while
the pointer is over it and closes when it leaves, sliding over the page. The Collapse button is
gone. Phones are unchanged.

### The merge on Live

Joins every admin into `admin@digifunzi.com`'s organisation; `admin@digifunzi.com`'s data stays
exactly as it is. After the 14 Oct clean-up, the admins it folds in are
`tabithakimani@digifunzi.com` (her remaining courses, assessments and competencies move in) and
`kenmaina@digifunzi.com` **if his login still exists** — he would become an admin with full access,
so delete his login first if he should not have it. For each folded-in admin: a competency,
pathway, system level, item or staff role with the same name as `admin@digifunzi.com`'s is
**combined** with it; a curriculum, course, assessment, bootcamp or competition with the same name
is **kept and renamed** with their first name in brackets, e.g. "Robotics 1 (Tabitha)"; anything
of theirs for sale goes back to internal.

Both runs are in **Setup Node.js App → dcf-api app → Run JS script**: **`org:merge:report`**
(changes nothing) and **`org:merge:apply`**.

### Deploy order (Live) — one step at a time

1. **Database backup** (phpMyAdmin → Export → Quick → SQL).
2. **Backend**: upload `backend-deploy.zip` to the app root, Extract **into the app root itself**
   (`package.json`, `knexfile.js` and `src/` must sit directly in it — on Dev a wrong location gave
   "package.json file is required"), **Restart**.
3. **Portal**: upload `assets.zip` and `index.html` to the `dcf.digifunzi.com` document root;
   extract `assets.zip`, replacing the `assets` folder.
4. **Run JS script → `db:migrate`**. Expect `Batch … run: 1 migrations` or `Already up to date`.
   Check in phpMyAdmin: `SHOW COLUMNS FROM users LIKE 'organisationId';` returns one row.
5. **Environment variables**: add `ORG_BASE_EMAIL` = `admin@digifunzi.com` → Save → **Restart**.
   Open `https://dcf-api.digifunzi.com/health` — `{"status":"ok"}`.
6. **Run JS script → `org:merge:report`**. Read the output: base `admin@digifunzi.com`, the admins
   to fold in, what is combined, renamed and moved, ending `REPORT ONLY — nothing was changed.`
7. **Run JS script → `org:merge:apply`** — same lines, ending `APPLIED.` Then **Restart**.
8. **Verify:**
   - Sign in as Tabitha: `admin@digifunzi.com`'s hubs, curricula and courses are there, and her
     own courses and assessments.
   - Sign in as `admin@digifunzi.com`: Tabitha's courses and assessments are there; any with a
     name both had shows "(Tabitha)".
   - Settings → People & sharing: no Sharing card; Admins says how many admins; Users lists them
     as "The whole organisation".
   - The website shows the same pathways as before.
   - Hover over the sidebar: it opens; move away: it closes.

**Rolling back:** restore the step 1 backup, then upload the 13 Oct `backend-deploy.zip`,
`assets.zip` and `index.html`.

### Backend (`backend-deploy.zip`)

From `55897b9`, byte-identical in Dev, Live and Capable; 474 entries, 115 migrations, the newest
`20261013110000_add_organisation_to_users.js`.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-DG2ipVCp.js` |
| Live | `npm run build:live` | `index-CGC9RNAE.js` |
| Capable | `npm run build:capable` | `index-CO2HB_2k.js` |

CSS `index-hXTMed0K.css` in all three (unchanged). 68 entries in each `assets.zip`.

---

## This release (13 Oct 2026) — Pathways across developmental stages; duplicate a curriculum; Users list with deactivate; classes in curriculum order

**Backend, portal and website.** Rebuilt from commit `f5ba9c7` (curriculum, branch `modules`) and
`c2c8154` (curriculum-web, branch `new`). Upload the backend and the portal together; the website
after them.

**Two new migrations**, each adding one nullable column: `20261013090000_add_copied_from_to_curricula.js`
(`curricula.copiedFromId`) and `20261013100000_add_deactivated_at_to_users.js`
(`users.deactivatedAt`). Additive, applied on Restart. No environment variable. No new npm
package, so Run NPM Install is not needed for this release on its own.

None of this has been tried in a browser or on the hosting. What was run: the pathway save rules
the curriculum copy and the Users list and deactivate switch against a local database, the public pathway and diagnostic data against
local data, the server tests, and the website tests. Follow "Verify" on Dev first.

### What changed

**Pathways (Curriculum → Competencies → Pathways).** A pathway now runs across developmental
stages. The tab has a pathway dropdown; under the chosen pathway every developmental stage of the
curriculum is listed with its own courses, course order and advancement rules, and its own
diagnostic. "Import Template" is gone: **+ Add Pathway** starts from scratch or from a pathway in
Settings. A pathway set up before this release, which has no stage, appears under "No stage yet"
with a "Move to stage…" dropdown — nothing is moved automatically. Each stage of a pathway is its
own record and the records are tied together by the pathway's name; renaming or recolouring a
pathway carries across its stages.

Two things stay as they were and are worth knowing: a learner is still issued only **one**
diagnostic for their stage (the first pathway set up for it), and the bootcamp pathway picker,
course pricing and the learner profile still list each stage's record on its own line.

**Website pathways and diagnostics.** A pathway page groups its courses under each developmental
stage with the age range. "Take the diagnostic" asks only for the learner's age and gives the
diagnostic of the stage that age falls in; an age with no diagnostic says so on the age field, and
the questions step has a "Change age" button. The website's age field still accepts 3 to 19 only.

**Duplicate a curriculum.** The card menu has **Duplicate**. It makes an independent copy in the
same workspace named "<name> (Copy)" with its own stages, pathways, bands, levels, assessment and
evidence types, adopted competencies, versions and academic years. The courses and assessments are
shared, not copied — editing a course changes it in both. Classes, learners, hub links and the
curriculum admin are not carried over, and each copied pathway's "offer on the public website"
switch starts off. A copy shows a green **Copy** pill next to its type. The website keeps showing
the original's pathways when a copy carries the same names.

**Classes.** A hub's classes are listed in the order their grades appear on the curriculum, then
newest academic year, then stream — not newest created first. The curriculum page uses the same
order, and a grade with no System Level now keeps its place instead of dropping to the end. A
class whose grade is no longer on its curriculum goes last.

**Set Up Year.** It no longer says "no published academic year" when the published year's name has
no four-digit year in it (for example "Academic year sample"); the year is then taken from the
academic year's start date.

**Hub description.** The hub page showed the description with its `<p>` tags. It now shows
formatted text; an empty description no longer leaves an empty box; the website receives it as
plain text; the form reports a description over 10,000 characters.

**Users (Settings → People & sharing → Users).** A new, owner-only section listing every login
in the workspace — owner, staff, supervisors, curriculum admins, hubs, educators, learners and
parents — with the account type, the staff access role, what it is attached to, its status, last
activity and date created. The counts at the top filter by type; there is a search, a status
filter and Export CSV. Status is Active, Inactive (no activity for 30 days), No sign-in recorded,
or Deactivated. **Deactivate** signs the account out at once and stops it signing in until
**Activate** is pressed; nothing is deleted, the owner can't deactivate themself, and only accounts
in the owner's own workspace can be changed. This is separate from suspending a hub, educator or
learner, which still lets them sign in to a read-only portal. Last activity comes from the
activity log, which began on 2 Oct 2026, so an account not used since then shows "No sign-in
recorded".

**Curriculum code.** Any characters are accepted (for example `DCF1.1 -2026`), up to 20.

### Backend (`backend-deploy.zip`)

From HEAD (`f5ba9c7`): `git archive --format=zip HEAD:server src knexfile.js package.json
package-lock.json`. The same file is in `Guide/dev/`, `Guide/live/` and `Guide/capable/`. 114
migrations, the newest `20261013100000_add_deactivated_at_to_users.js`. New routes:
`POST /api/curricula/:id/duplicate` (admin only), and `GET /api/admin-tools/users` and
`PATCH /api/admin-tools/users/:id` (workspace owner only). Sign-in answers 403 "This account has
been deactivated" for a deactivated account, after the password has matched. `GET /api/public/pathways/:idOrSlug` gains a
`stages` array; its `courses` and `diagnostic` fields are still there.

### Portal (`assets.zip` + `index.html`)

| Environment | Build | Entry |
|---|---|---|
| Dev | `npm run build` | `index-DBWZBDI2.js` |
| Live | `npm run build:live` | `index-DvRbNeBh.js` |
| Capable | `npm run build:capable` | `index-BlRbG6Sp.js` |

CSS `index-hXTMed0K.css` in all three (unchanged).

### Website (`africa-digifunzi-com-dist.zip`)

`NODE_OPTIONS="--network-family-autoselection-attempt-timeout=5000" npm run deploy:build` in
`digifunzi-landing/`, against the Dev API: **36/36 routes** pre-rendered, 34 URLs in
`sitemap.xml`; 210 entries. The same file is in `Guide/dev/` and `Guide/live/`. It was
pre-rendered against the backend as deployed today, so the pathway pages in the zip carry the
single course list; the stage grouping appears in the browser once the new backend is up.

### Deploy order

1. **Database backup** (two columns are added).
2. **Backend**: upload `backend-deploy.zip` to the app root, Extract, **Restart** (the migrations
   run on Restart).
3. **Portal**: upload `assets.zip` and `index.html` to the portal document root; extract
   `assets.zip`, replacing the `assets` folder.
4. **Website** (Dev and Live only): upload `africa-digifunzi-com-dist.zip` to the
   `africa.digifunzi.com` document root and Extract, replacing the existing files.
5. **Verify:**
   - Curriculum → a curriculum → Competencies → Pathways: the dropdown lists each pathway once;
     the stages are listed under it; add courses to a stage and assign a diagnostic.
   - A pathway from before this release shows "No stage yet"; move it to a stage.
   - Curriculum list → card menu → Duplicate: "<name> (Copy)" appears with a green Copy pill;
     open it and check its stages and pathways; the original is unchanged.
   - Sign in as a hub: Classes are in the curriculum's grade order.
   - Set Up Year on a hub whose curriculum has a published academic year.
   - A hub with a description shows it without tags.
   - Settings → People & sharing → Users: the list loads with counts by type; deactivate a test
     account, confirm it is signed out and can't sign in, then activate it again.
   - Website: a pathway page shows its stages; "Take the diagnostic" with an age inside a stage
     loads that stage's questions.

---

## This release (12 Oct 2026, website clients) — Client logos on the website

**Website only.** Rebuilt from commit `5a6fe55` (curriculum-web, branch `new`). The backend and
portal files are the ones from the "12 Oct 2026, hardening" release below — nothing new to upload
for them, and nothing for Capable, which has no website. This zip also carries the "12 Oct 2026,
website" release further down, so if that one isn't deployed yet this upload covers it.

No migration. No environment variable. Nothing to restart.

### What changed

"Some of our clients" on Home, Schools and About: Braeburn Schools, Rosslyn Academy, Woodcreek
School and Arya Vedic Academy now show their own logos (taken from each school's website) on a
white plate, with the name underneath. Nation, Parklands Sports Club, GrandStart and Foresight
Academy show an icon until their logo files are supplied — add each file to
`digifunzi-landing/public/clients/` and its `logo` in `src/content/organisation.js`.

### Website (`africa-digifunzi-com-dist.zip`)

`NODE_OPTIONS="--network-family-autoselection-attempt-timeout=5000" npm run deploy:build` in
`digifunzi-landing/`, against the Dev API: **36/36 routes** pre-rendered, 34 URLs in
`sitemap.xml`; 210 entries, including the four files under `clients/`. The same file is in
`Guide/dev/` and `Guide/live/`.

### Deploy order

1. **Website**: upload `africa-digifunzi-com-dist.zip` to the `africa.digifunzi.com` document
   root and Extract, replacing the existing files.
2. **Verify:** on the home page, "Some of our clients" shows four logos and four icons, in light
   and dark mode; the same on `/schools` and `/about`.

---

## This release (12 Oct 2026, hardening) — Sign-in, submissions and uploads hold up under load

**Backend and portal rebuilt for Dev, Live and Capable** — from commit `edb5524` (curriculum,
branch `modules`; the code is commits `58c3a32` and `e9d2c49`). The website zip is unchanged from
the "12 Oct 2026, website" release below. Cumulative: this carries every release below, so if
those aren't deployed yet their steps (database backup, environment variables) still apply.
Verify on Dev first.

No migration. No new required environment variable. **Run NPM Install is required this time** —
package versions changed.

### What changed

Nothing changes in how the system is used. These are fixes for what happens when many people use
it at once, plus security fixes.

1. **A class signing in together no longer slows everyone down.** Checking a password is heavy
   work; it used to hold up every other request while it ran. It now runs on two background
   threads. Passwords themselves are stored exactly as before, so every existing login works.
2. **One school no longer shares one request allowance.** The general limit (3,000 requests per
   15 minutes) was counted per internet address, so every learner behind a school's connection
   drew on the same allowance — about 40 learners in an assessment could use it up. A signed-in
   request is now counted against its own account. Requests that are not signed in (the
   website, the login form) are still counted per address.
3. **Submitting an assessment twice does nothing the second time.** A double tap, a retry after a
   dropped connection, or a second tab used to be marked twice and send the notifications twice.
   Only the first Submit is accepted now; the rest get "This assessment has already been
   submitted". A draft save that arrives after Submit can no longer replace the marked answers.
   Opening the same assessment in two tabs at the same moment no longer shows an error.
4. **Uploaded web pages download instead of opening.** An uploaded `.html`, `.svg` or `.xml`
   file (a learner's code upload, for example) used to open as a live page from the API's own
   address when its link was clicked. It now downloads. Photos, videos, PDFs, documents and
   every other kind of file are served exactly as before.
5. **Lesson and assessment content is cleaned before display.** Everything the editor produces
   is kept; scripts hidden in content are removed.
6. **`/health`** on the API answers `{"status":"ok"}` when it can reach its database and 503
   when it cannot — the address to give an uptime monitor.
7. **A Restart finishes requests in progress** (up to 10 seconds) before stopping.
8. **A busy database answers sooner.** A request now waits up to 20 seconds for a free database
   connection, not 60; the portal itself gives up after 15.
9. **Security updates** to packages on both sides (non-breaking versions only).

### Optional environment variables

| Name | Value |
|---|---|
| `TRUST_PROXY` | **Leave unset for now.** It makes the login and password-reset limits (still counted per address) see each person's real address behind the hosting's own web server. A wrong value makes those limits wrong, so it is to be tried on Dev first — see "Still open". |
| `PASSWORD_WORKERS` | How many background threads check passwords. Default 2. No need to set. |

### What has and hasn't been checked

Checked on a development machine: the backend's unit tests (7 pass); the API started and a real
sign-in, wrong password, sign-out, image upload and document upload all worked; an `.html` file
came back as a download and a `.txt` file did not; editor content (headings, links, images,
video, tables, code) came through the cleaning unchanged in a browser; the three portal builds
completed and each calls its own API.

**Not checked:** the submission fixes under real simultaneous requests — that test needs a spare
database the development machine's database user could not create; they were checked by reading
the code. The orderly Restart. Anything on the hosting itself. The portal's screens were not
clicked through after the package updates. So verify on Dev before Live, using the list below.

### Still open (not in this release)

- **Public sign-up** (the Register link) lets anyone create a school, educator or learner account
  with any email address, unverified — to be turned off or given email verification.
- **Enquiries** are visible to every admin account.
- **`TRUST_PROXY`**, the session cookie setting, and `NODE_ENV` (listed as `development` in the
  settings table below) need checking on the hosting.
- Backups of the database and the `uploads/` folder, and a load test.

### Backend (`backend-deploy.zip`)

From `edb5524`, identical in Dev, Live and Capable; 466 entries. New files:
`src/shared/utils/password.js`, `src/shared/utils/password.worker.js`,
`src/shared/middleware/rate-limit.middleware.js`, `src/modules/uploads/upload.static.js`.
Changed: `src/app.js`, `src/server.js`, `src/config/env.js`, `knexfile.js`,
`src/modules/auth/auth.service.js`, the two assessment-submission files, `package.json` and
`package-lock.json` (updated: multer 2.4.0, morgan 1.12.1, qs, proxy-addr, ip-address and
others). All migrations up to `20261010090000_create_certificates.js` — nothing new to apply.

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-fD4DkMTP.js`** / CSS `index-hXTMed0K.css` (unchanged).
Live build (`npm run build:live`): **`index-DXQhx1dU.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-BAlmUjG5.js`** / same CSS — in `Guide/capable/`.
Dev's from `Guide/dev/`, Live's from `Guide/live/` — different JS hash (different API), don't
cross them. 68 entries in each `assets.zip`.

### Website (`africa-digifunzi-com-dist.zip`)

Not rebuilt — the file from the "12 Oct 2026, website" release below.

### Deploy order

1. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart** (after a database backup
   if the 8 Oct release is not deployed yet). Leave `uploads/` alone as always.
2. **Portal** `assets.zip` + `index.html`, straight after.
3. **Verify, on Dev:**
   - Open `https://nodeapp.digifunzi.com/health` (Live: `https://dcf-api.digifunzi.com/health`) — it shows `{"status":"ok"}`.
   - Sign in as an admin, an educator and a learner (an existing password each). Sign out.
   - As a learner, open the same assessment in two browser tabs, answer, and Submit in one. It
     is marked once and one notification arrives. Press Submit in the other tab: it says the
     assessment has already been submitted.
   - Upload a photo, and a video of 100 MB or more to a course session; both show and play.
   - Open a lesson with a video, a table and an image in it: it looks as it did before.
   - Have several people on the same wifi use the portal at once; nobody sees "Too many
     requests".
4. Then the same on **Live** and **Capable**, each with its own `assets.zip` + `index.html`.

**Rolling back:** upload the previous `backend-deploy.zip`, Run NPM Install, Restart, and the
previous `assets.zip` + `index.html`. Nothing in the database changes in this release, so there
is nothing to undo there.

---

## This release (12 Oct 2026, website) — Who we are, a Schools page, real contact details and a WhatsApp button

**Website only.** Rebuilt from commit `3677f8b` (curriculum-web, branch `new`). The backend and
the portal have not changed since the 12 Oct release below — their files in `Guide/dev/`,
`Guide/live/` and `Guide/capable/` are the ones built for it (from `38e0ffc`), so there is
nothing new to upload for them and nothing at all for Capable, which has no website.

No migration. No new environment variable. Nothing to restart.

### What changed

1. **Who Digifunzi is.** The home page opens with the organisation's own description (an
   impact-driven digital literacy programme for kids aged 5–17), with the vision, mission and
   2030 goal as three cards beside it and the two students faded behind.
2. **New Schools page** at `/schools` — the Robotics, AI & Coding for Schools programme: key
   features and offerings, the implementation approach, and Quarky. Linked from the header,
   the footer and a "For schools" band on the home page, and listed in `sitemap.xml`.
3. **Some of our clients** on Home, Schools and About — shown by name; logos can be added in
   `src/content/organisation.js` once the files are in `public/clients/`.
4. **About** rewritten around the same material, with the vision, mission and goal cards.
5. **Real contact details**: `info@digifunzi.com`, +254 790 252 523, Thika Gateway Plaza
   4th Floor, and Facebook, LinkedIn, YouTube, Instagram and TikTok icons in the footer.
6. **WhatsApp button** fixed to the bottom-right corner of every page. It opens a chat with
   +254 790 252 523, as do "Chat on WhatsApp" in the footer and on the Contact page and "Speak
   to a mentor" on the diagnostic report, which were hidden until a number was set.
7. The header menu collapses to the menu button below 1280px wide (was 1100px), to fit the
   extra Schools link.

**Still to confirm.** That +254 790 252 523 is on WhatsApp; that the office is in Thika town
(the footer now says "Thika, KE"); and the privacy policy, which still says "based in Nairobi,
Kenya". The home page's "6+ / 1:6 / 100%" figures are older and unverified.

### Website (`africa-digifunzi-com-dist.zip`)

`NODE_OPTIONS="--network-family-autoselection-attempt-timeout=5000" npm run deploy:build` in
`digifunzi-landing/`, against the Dev API: **36/36 routes** pre-rendered, 34 URLs in
`sitemap.xml`; 205 entries. The same file is in `Guide/dev/` and `Guide/live/`.

### Deploy order

1. **Website**: upload `africa-digifunzi-com-dist.zip` to the `africa.digifunzi.com` document
   root and Extract, replacing the existing files.
2. **Verify:**
   - Home: the new heading, the three cards on the right, and the green WhatsApp button bottom
     right. Click it: WhatsApp opens a chat with +254 790 252 523.
   - `/schools` opens (also after a reload), and "Schools" is in the menu.
   - Footer: the email, phone and address are right and the five social icons open the right
     profiles.

---

## This release (12 Oct 2026) — Large uploads (videos) go up in pieces, with progress and resume

**Backend and portal rebuilt for Dev, Live and Capable this pass** — from commit `38e0ffc`
(curriculum, branch `modules`). **Upload the backend and the portal together**: the new portal
sends large files to routes only the new backend has. The website has not changed — its zip is
the 9 Oct one. Cumulative: this carries the 9 Oct, 8 Oct, 7 Oct, 6 Oct and 5 Oct releases below,
so if those aren't deployed yet their steps (database backup, environment variables) still
apply. Verify on Dev first as usual.

No migration. No new environment variable. No new npm package.

### What changed

Uploading a video to a course or an assessment kept timing out. The whole file went up as one
request, and that request had to finish inside every time limit between the browser and the
server — the portal's 10 minutes, the server's own 5 minutes, and the hosting's. On an ordinary
connection a large video cannot do that, whatever the 500 MB size limit says.

1. **Large files go up in pieces.** Any file over 5 MB is sent as a series of 5 MB requests,
   each of which takes seconds, not minutes. Files of 5 MB or less upload in one request exactly
   as before. The size limit is still 500 MB and the accepted file types are the same.
2. **A dropped connection no longer loses the upload.** A piece that fails is sent again
   automatically (up to six times in a row, waiting longer each time). If the upload still
   stops, choosing the same file again carries on from where it got to — also after the page
   was closed, on the same browser.
3. **Progress bar and Cancel.** The video button in the course and assessment editors, a
   session's attached resources, and a learner's file upload in an assessment show the file
   name, percent, MB sent, and a Cancel button.
4. **Refused early.** The wrong kind of file, or one over 500 MB, is refused before anything is
   sent, not after the whole file has gone up.
5. **Learners see the real reason** an upload failed. It used to say "Upload failed — try
   again" whatever happened.
6. **A long upload does not sign the user out** for being idle, and the browser asks before the
   page is closed while a file is going up.

Image uploads (photos, logos, covers) and the invoice upload on an educator's payment request
are unchanged.

**Where unfinished uploads live.** In `uploads/.incoming/` on the server, next to the uploaded
files — two files per upload, removed when the upload completes or is cancelled. An upload
nobody has added to for 24 hours is removed the next time someone starts a large upload. The
folder is created on Restart; it is inside `uploads/`, so the usual "leave `uploads/` alone"
rule covers it. Nothing in it is reachable from the web.

**What has and hasn't been checked.** The new routes and the portal's uploader were run against
each other on a development machine, over a connection made to drop pieces and lose replies: a
42 MB file arrived byte for byte, and cancel and resume worked. **It has not been tried in a
browser or on the hosting.** The pieces are a kind of request the hosting has not carried
before (5 MB of raw file data, sent from the portal's address to the API's), so the Dev test
below is the real check — do it before uploading to Live.

### Backend (`backend-deploy.zip`)

From `38e0ffc`, identical in Dev, Live and Capable; 462 entries. New file:
`src/modules/uploads/upload.service.js`; changed: the other three files in that folder. All
migrations up to `20261010090000_create_certificates.js` — nothing new to apply.

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-un8-cGZK.js`** / CSS `index-hXTMed0K.css` (unchanged).
Live build (`npm run build:live`): **`index-DEzZzsZW.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-B4g_Z5zW.js`** / same CSS — in `Guide/capable/`.
Dev's from `Guide/dev/`, Live's from `Guide/live/` — different JS hash (different API), don't
cross them. 69 files in each `assets.zip`. Includes the 9 Oct phone layout.

### Website (`africa-digifunzi-com-dist.zip`)

Not rebuilt — the 9 Oct file. Nothing in this release touches the website.

### Deploy order

1. **Backend** `backend-deploy.zip`, then Restart (after a database backup if 8 Oct is not
   deployed yet).
2. **Portal** `assets.zip` + `index.html`, straight after.
3. **Verify, on Dev:**
   - Open a course session, click the video button in the editor and choose a video of 100 MB
     or more. A bar appears and the percent climbs; when it finishes the video is in the editor
     and plays. Save the session and reload: the video is still there.
   - Start another large video and click **Cancel**: the bar goes away and nothing is added.
   - Start another, turn the wifi off for ten seconds partway, turn it back on: the bar pauses
     and then carries on.
   - Start another, close the tab partway (the browser asks first), open the page again and
     choose the same file: the bar starts partway along, not at 0%.
   - Attach a PDF of under 5 MB to a session's resources: it uploads as before.
   - As a learner, upload a video to an assessment that asks for one, and submit it; as the
     educator, open the submission and play it.
   - Upload a profile photo: unchanged.

   **If a large upload fails straight away at 0%** while small files still work, the hosting is
   refusing the pieces. Note the message shown and stop there — do not upload to Live. The
   likely cause is a request-size limit below 5 MB on the hosting; the piece size is one
   setting in the backend (`CHUNK_BYTES` in `src/modules/uploads/upload.service.js`) and can be
   made smaller.

---

## This release (9 Oct 2026) — The portal fits a phone screen

**Portal rebuilt for Dev, Live and Capable this pass** — from commit `db32b00` (curriculum, branch
`modules`) plus one build setting in `client/vite.config.mjs` (see "Portal frontend" below). **The
backend has not changed** since the 8 Oct release: `backend-deploy.zip` is the same file as
before and does not need uploading again if 8 Oct is already deployed. The website was rebuilt
from the same code as 8 Oct (`681b86e`, digifunzi-landing, branch `new`) to pick up current
content. Cumulative: this carries the 8 Oct, 7 Oct, 6 Oct and 5 Oct releases below, so if those
aren't deployed yet their steps (database backup, environment variables, deploy backend and
portal together) still apply. Verify on Dev first as usual.

No migration. No new environment variable. No new npm package.

### What changed — portal

On a phone, pages were cut off at the edges, page titles were squeezed into a narrow column
beside their buttons, and stat cards and forms ran off the screen.

1. **Every page fits the screen.** Page headers put their buttons under the title. Side-by-side
   columns, form field pairs and card grids stack into one column. Invoice, customer, receipt
   and enquiry rows put their figures under the name. Large paddings are smaller.
2. **No more zoomed-in pages on iPhone.** Safari zooms the page in when a field with small text
   is tapped (the sign-in form) and stays zoomed. Fields are now 16px on phones, which stops it.
3. **Dialogs scroll** when they are taller than the screen.
4. **Dashboard** stat cards show two across. **Settings** tabs and the **timetable** week view
   scroll sideways instead of being cut off.
5. **The top bar shows the section name** (Billing, Events, Courses, Enquiries, Home Learning and
   the portal pages) where it used to say "Dashboard", and a long title is shortened with "…"
   instead of pushing the bell and photo off the screen.

Desktop layout is unchanged, apart from the Curriculum page's stat tiles, which now wrap when
the window is narrow.

**What has and hasn't been checked.** Every main page of the admin, educator, hub, learner and
supervisor portals, plus sign-in, was opened in a phone-sized browser at 320px and 375px wide,
with nothing running off the screen. That browser had **no records in it**, so lists, detail
pages (a learner, a class, an invoice) and dialogs filled with real content have not been seen
on a phone, and the iPhone zoom fix has not been tried on a real iPhone. **Check those on Dev
before uploading to Live** — see "Verify" below.

### Backend (`backend-deploy.zip`)

Unchanged — the 8 Oct file (`06964f4`), identical in Dev, Live and Capable. Upload it only if
the 8 Oct release is not deployed yet.

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-DntDNDWJ.js`** / CSS **`index-hXTMed0K.css`** (new CSS).
Live build (`npm run build:live`): **`index-Bq7_g0dk.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-D-oQ1rEH.js`** / same CSS — in `Guide/capable/`.
Dev's from `Guide/dev/`, Live's from `Guide/live/` — different JS hash (different API), don't
cross them. 69 files in each `assets.zip`.

**Build setting.** `client/vite.config.mjs` now sets `build.cssTarget` to older Safari. Without
it the build rewrites the phone rules into a newer form that iPhones on iOS older than 16.4
ignore, and those phones would show the old, broken layout.

### Website (`africa-digifunzi-com-dist.zip`)

`npm run deploy:build` — 35/35 pages prerendered, 33 sitemap URLs (11 pathways, 2 projects, 1
store item, 5 bootcamps, 3 competitions); 201 entries. Same zip in `Guide/dev/` and
`Guide/live/`; still talks to the Dev backend (`nodeapp.digifunzi.com`). **No code change since
8 Oct** — upload it only if the 8 Oct website is not up yet, or to refresh the pre-rendered
pages. The phone fixes in this release are in the portal, not the website.

### Deploy order

1. **Portal** `assets.zip` + `index.html` (with the backend first, after a database backup, if
   8 Oct is not deployed yet).
2. **Website** `africa-digifunzi-com-dist.zip` — optional this time.
3. **Verify, on a phone:**
   - Sign in on an iPhone. After typing in the sign-in form, the dashboard is not zoomed in or
     cut off at the edges.
   - Dashboard: the greeting is on one or two lines with **+ New Curriculum** and **+ Add
     School** under it; stat cards are two across.
   - Learning Hubs, Learners, Educators, Classes: the page header reads normally and the cards
     are one per row. Open one of each and scroll the whole page: nothing runs off the right
     edge.
   - Billing: open an invoice and a customer; the amounts sit under the names.
   - Open a dialog (for example, log a hub visit or add a competency): it scrolls and its
     buttons can be reached.
   - Timetable, week view: it scrolls sideways.
   - Sign in as an educator and as a parent and look at the dashboard, a class, a report and an
     invoice.
   - On a computer: pages look as they did before.

   Anything that still runs off the screen: note the page and send a screenshot.

---

## This release (8 Oct 2026) — Certificates of completion; image uploads to 10 MB with resizing; website redesign, privacy and terms pages

**Rebuilt for Dev, Live and Capable this pass** — backend and portal from commit `06964f4`
(curriculum, branch `modules`). The website was rebuilt from `681b86e` (digifunzi-landing, branch
`new`) and, unlike the last few releases, **its code has changed a great deal** — see "Website"
below. Cumulative: this carries the 7 Oct, 6 Oct and 5 Oct releases below, so if those aren't
deployed yet their steps (database backup, environment variables, deploy backend and portal
together) still apply. Verify on Dev first as usual.

**Deploy the backend and the portal together** — the portal calls the new `/api/certificates`
routes and the new image-upload limit; an old portal against the new backend simply doesn't show
certificates, but a new portal against the old backend shows errors on the learner profile, the
Reports page's certificates list and Settings → Certificates. The website can be uploaded at any
point; it does not depend on this release.

No new environment variable. No new npm package, so **Run NPM Install can be skipped** if the app
already has its modules.

### New migration (auto-applies on Restart)

| Migration | What it does |
|---|---|
| `20261010090000_create_certificates.js` | Creates two new tables: `certificates` and `certificate_settings`. Additive — it changes no existing table |

Take the usual database backup before the Restart.

### What changed — portal and backend

1. **Certificates of completion.** A learner earns a certificate when their **final course
   report is published**. Nobody marks a course as finished by hand; publishing the final report
   is the moment. Withdrawing the report revokes the certificate, and publishing it again brings
   back the same one, with the same number and link.
2. **Pathway and bootcamp certificates.** A pathway certificate is issued once the learner holds
   a certificate for every course in the pathway; a bootcamp certificate once they hold one for
   every course their bootcamp class runs. Adding a course to a pathway later does not take away
   certificates already earned.
3. **Each certificate has a number and a public check.** Numbers look like `DF-2026-000123`. The
   QR code on the certificate opens `/certificates/verify/<token>` on the portal, with no
   sign-in: it says whether the certificate is genuine or has been withdrawn, and shows only what
   is printed on it.
4. **Learner profile: "My achievements".** The latest certificate shown large, the rest as a
   collection, milestones (first certificate, 3, 5, 10, 20), and what they can earn next with
   real progress (sessions done in a course, courses done in a pathway). Clicking a certificate
   opens a preview with **Download PDF** (one landscape A4 page) and the verification link.
5. **Staff.** A learner's page lists their certificates. **Reports → Certificates issued**
   (admin and school) lists every certificate with search and filters, and lets staff **Revoke**
   one by hand (a reason is required, kept on record, never shown publicly) or **Reinstate** it.
   Uses the Reports permission for staff roles; revoking needs Reports → Edit.
6. **Settings → Certificates** (owner only). The signatory's name, title and signature image,
   with a live preview. A certificate keeps the signatory it was issued with. Left empty,
   certificates carry the QR code alone.
7. **"Certificate earned" notification and email** to the learner and parent. It is a new entry
   under Settings → Emails, on by default, and each person can switch it off for themselves.
8. **Certificates on the shared public profile** (the page a learner's QR code opens).
9. **Image uploads: 10 MB, resized before upload.** The image limit goes from 5 MB to 10 MB. A
   photo larger than 2000 pixels on its longer side is scaled down in the browser before it is
   sent, so a phone photo of several MB uploads as a few hundred KB. Images with transparency
   stay PNG; GIFs are not altered. Every image field now shows the rules, and an oversized image
   is refused with the right limit (it used to say 500MB).

**What happens to existing learners.** Certificates for final reports that were **already
published** are created the first time certificates are viewed (a learner's profile, a learner's
page, or Reports → Certificates issued). They are dated to when the report was published and
**nobody is notified or emailed** about them. Only certificates earned after this deploy send the
"Certificate earned" notification and email.

**Two things to know.**
- A course whose sessions have no assessments can never have a final report, so it can never
  produce a certificate — and neither can a pathway or bootcamp that contains it. Bootcamps
  advertise "Certificate on completion", so each bootcamp course needs at least one assessed
  session.
- The 10 MB image limit is the application's. If the hosting has its own upload limit below
  that, images near 10 MB will still be refused — worth one test upload after deploying (see
  Verify).

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD `06964f4` (`git archive` of `server/`: `src/`, `knexfile.js`, `package.json`,
`package-lock.json`; **461 entries / 410 files**) — identical in Dev, Live and Capable. New
`src/modules/certificates/` and the migration above.

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-CUbx9Kh8.js`** / CSS `index-CPRP9smp.css` (unchanged CSS).
Live build (`npm run build:live`): **`index-YcMIMvdG.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-j1lzLUJy.js`** / same CSS — in `Guide/capable/`.
Dev's from `Guide/dev/`, Live's from `Guide/live/` — different JS hash (different API), don't
cross them.

### Website (`africa-digifunzi-com-dist.zip`)

`npm run deploy:build` — 35/35 pages prerendered, 33 sitemap URLs (11 pathways, 2 projects, 1
store item, 5 bootcamps, 3 competitions); 201 entries. Same zip in `Guide/dev/` and
`Guide/live/`; still talks to the Dev backend (`nodeapp.digifunzi.com`). Upload the whole zip,
including `.htaccess`, `200.html` and `404.html` — **the `.htaccess` has changed** (it now serves
`/privacy` and `/terms`), so it must be replaced, not kept.

What changed on the website:

1. **Layout.** Content sits in one centred frame while backgrounds run edge to edge. The header
   has the logo on the left, the links centred and Enroll on the right, on one line down to
   1100px wide. Card grids show four across on large screens. Detail pages (pathway, project,
   store item, competition) have a side panel with the price or key facts and the main button
   that stays in view, and end with a "Keep exploring" row.
2. **Home page.** A "Coming up" row of the next bootcamps, an FAQ, and a larger hero. The
   mascot now shows on phones.
3. **Trust fixes.** Bootcamps and competitions past their last day say "Ended" and sort last.
   The placeholder phone number and the "placeholders" note are gone from Contact. The stand-in
   testimonials and the hero's made-up "live" figures are removed.
4. **New pages: `/privacy` and `/terms`**, linked from the footer, with a privacy link under
   every form. **The wording is a draft and has not been reviewed by a lawyer** — read both
   before the site goes live. It names `hello@digifunzi.com` as the contact for privacy requests
   and says the site uses no analytics.
5. **Enroll form** offers "A learning pathway" and "A competition"; those arrive as a general
   enquiry with the choice written in the note.

**Still to supply before this is a finished public site** (none of it blocks the upload): the
real phone number, WhatsApp number, street address and social links in
`digifunzi-landing/src/config/site.js` (phone and WhatsApp links appear on their own once set);
real testimonials; and the test records the Dev backend still serves (the "Sample…" bootcamps,
competition and project).

**Building the website on this machine.** The pre-render step fetches the page list from the
Dev API with Node. On this network Node gave up on the connection too quickly and the first
build shipped only 7 pages. Building with a longer connection window fixes it — if a build ever
reports "API unreachable" while the API opens fine in a browser, run it as:

```bash
NODE_OPTIONS="--network-family-autoselection-attempt-timeout=5000" npm run deploy:build
```

A good build ends with `prerender done — 35/35 routes written` (the number grows with content).

### Deploy order

1. **Database backup.**
2. **Backend** `backend-deploy.zip` → **Restart** (the migration applies on start).
3. **Portal** `assets.zip` + `index.html` — straight after the backend.
4. **Website** `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root,
   replacing `.htaccess` too.
5. **Verify:**
   - Open `<backend address>/api/public/certificates/test` in a browser: a "couldn't find a
     certificate" message (not "route not found") means the new backend is running.
   - As an admin, open **Reports → Certificates issued**: a certificate appears for every final
     course report already published. Open one: the page says "This certificate is genuine".
   - **Settings → Certificates**: enter a name and title, upload a signature, Save. The preview
     shows them.
   - As a teacher, publish a learner's final course report. The learner (or parent) gets a
     "Certificate earned" notification and email; their **Profile** shows it under "My
     achievements"; **Download PDF** gives one landscape page.
   - Unpublish that report: the certificate shows **Revoked** in the list and its link says it
     has been withdrawn. Publish it again: it returns with the same number.
   - Upload a phone photo of 6–9 MB as a profile picture: it is accepted. This is the test that
     shows whether the hosting has a lower upload limit of its own.
   - Website: open `/privacy` and `/terms`; open Bootcamps and check that past ones say
     "Ended"; open a pathway on a wide screen and check the side panel stays in view while
     scrolling.

---

## This release (7 Oct 2026) — Shared learner profile as a full page, per hub; designed emails

**Rebuilt for Dev, Live and Capable this pass** — backend and portal from commit `e653116`
(curriculum, branch `modules`). The website was rebuilt too, from the same `ca9a713`
(digifunzi-landing, branch `new`): its code has not changed, only the pre-rendered pages were
refreshed. Cumulative: this carries the 6 Oct and 5 Oct releases below, so if those aren't
deployed yet their steps (database backup, migrations, deploy backend and portal together) still
apply. Verify on Dev first as usual.

**Deploy the backend and the portal together** — the shared-profile page reads a new response
shape from `/api/public/learners/:token`; an old portal against the new backend (or the reverse)
shows that page empty. The website can be uploaded at any point; it does not depend on this
release.

No new migration. No new npm package, so **Run NPM Install can be skipped** if the app already
has its modules.

### Environment variables

| Variable | Needed? | What it does |
|---|---|---|
| `API_PUBLIC_URL` | **Set it on every backend** (Dev `https://nodeapp.digifunzi.com`, Live `https://dcf-api.digifunzi.com`, Capable `https://lms-api.capable.co.ke`) | Emails load the header logo, hub logos and learner photos from this address. Without it emails still send, with the brand name as text and initials in place of photos |
| `MAIL_BRAND_NAME` | Capable only: `Capable` | Picks the Capable logo and signs emails as Capable. Default is Digifunzi |
| `MAIL_REPLY_TO` | Check the value | Now shown in every email's footer as "Questions? … write to …" — make sure it is the address parents should see |
| `MAIL_WEBSITE_URL` | Optional | Footer link to the website. Default: the first `https` address in `PUBLIC_SITE_URL` |
| `MAIL_SOCIAL_LINKS` | Optional | Footer links, e.g. `Facebook=https://facebook.com/…,Instagram=https://instagram.com/…` |
| `MAIL_LOGO_URL` | Optional | A different header logo image than the built-in one |

### What changed

1. **Shared learner profile is a full page.** The page a learner's QR code opens
   (`/public/learners/<token>`) is no longer a small card. Existing QR codes and links keep
   working.
2. **One section per hub.** A learner enrolled at several hubs gets a tab per hub; each shows
   that hub's class, teachers, level, competencies, pathways, courses and attendance.
   Competency scores and levels are tracked per curriculum, so two hubs on the same curriculum
   show the same scores.
3. **More on the page.** Guardian's name (never phone, email or fees), teachers with their
   photos, attendance rate, the class's courses, and every competency — those not yet assessed
   are shown greyed instead of left out. The Pathways section, which never appeared before, now
   shows each pathway's current course and the learner's place on it.
4. **Download QR / Print badge.** The Share Profile card (learner portal Profile page, and a
   learner's page for admins and schools) can save the QR as an image or print it as a badge with
   the learner's name and registration number.
5. **Emails have a designed layout.** Logo in the header (a hub's own logo and name on invoices
   and receipts it sends), a colour, icon and label per kind of email, the key figure highlighted
   (amount due, amount paid, new level), the learner's photo and name, a preview line beside the
   subject, a fuller footer, and a button that is full-width on phones.
6. **Website enquiry emails use the same layout** — the automatic acknowledgement and staff
   replies from the Enquiries page — and are signed with `MAIL_BRAND_NAME`.

Who receives which email, the email switches (Settings → Emails, each person's preferences) and
the subjects of account emails are unchanged.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD `e653116` (`git archive` of `server/`: `src/`, `knexfile.js`, `package.json`,
`package-lock.json`; **452 entries / 407 files**) — identical in Dev, Live and Capable. New
`src/shared/mail/assets/` (the two email logos, served at `/email-assets/…`).

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-DE-Ug8pb.js`** / CSS `index-CPRP9smp.css` (unchanged CSS).
Live build (`npm run build:live`): **`index-tNFn6mXM.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-06GUWIgJ.js`** / same CSS — in `Guide/capable/`.
Dev's from `Guide/dev/`, Live's from `Guide/live/` — different JS hash (different API), don't
cross them.

### Website (`africa-digifunzi-com-dist.zip`)

`npm run deploy:build` — 33/33 pages prerendered, 31 sitemap URLs (5 bootcamps). Same zip in
`Guide/dev/` and `Guide/live/`; still talks to the Dev backend (`nodeapp.digifunzi.com`). No
website code changed in this release — this is the 2 Oct website with its pages re-rendered from
the Dev API as it is today. Upload the whole zip, including `.htaccess`, `200.html` and
`404.html`.

### Deploy order

1. **Database backup** (only matters if an earlier release with migrations is still undeployed).
2. **Environment variables** — set `API_PUBLIC_URL` (and `MAIL_BRAND_NAME=Capable` on Capable).
3. **Backend** `backend-deploy.zip` → **Restart**.
4. **Portal** `assets.zip` + `index.html` — straight after the backend.
5. **Website** `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root.
6. **Verify:**
   - Open `<backend address>/email-assets/digifunzi-logo.png` (Capable: `capable-logo.png`) in a
     browser: the logo shows.
   - Open a learner → **Share Profile → Show QR** → open the link in a private window: a full
     page with the learner's hubs; switching hub changes the teachers, level and competencies.
     **Download QR** saves an image and **Print badge** opens the print dialog.
   - Use "Forgot password?" for an account you own: the email arrives with the logo, an
     "Account security" label and a working button.
   - On an issued invoice press **Email invoice**: the email shows the hub's name and logo, the
     amount due in a highlighted panel and the learner's photo.

---

## This release (6 Oct 2026, follow-on) — Email preferences (recipient + workspace); Activity tabs; shorter Request payment dialog

**Rebuilt for Dev, Live and Capable this pass** — backend and portal from commit `03cf187`
(curriculum, branch `modules`). The website was rebuilt too, from the same `ca9a713`
(digifunzi-landing, branch `new`): its code has not changed, only the pre-rendered pages were
refreshed. Cumulative: this carries the 6 Oct connection-pool fix and the 5 Oct release below, so
if those aren't deployed yet their steps (database backup, deploy backend and portal together)
still apply. Verify on Dev first as usual.

**Deploy the backend and the portal together** — the portal calls new endpoints
(`/api/email-settings`, `/api/public/email-preferences/…`, `/api/audit/counts`). The website can
be uploaded at any point; it does not depend on this release.

### New migration (auto-applies on Restart)

| Migration | Does | Existing rows |
|---|---|---|
| `20261009090000_create_email_settings.js` | Creates `email_settings` (one row per workspace: which email types the admin has switched off) | none changed — additive only; a workspace with no row sends everything, as before |

No new environment variable. No new npm package, so **Run NPM Install can be skipped** if the app
already has its modules. The link in each email's footer is built from `CLIENT_URL`, as the
password-reset link already is — confirm it is the portal's own address on each environment.

### What changed

1. **Recipients choose their emails without signing in.** Every notification email's footer now
   has a link, "Choose which emails you get, or stop them". It opens a page in the portal
   (`/email-preferences`) with one switch for all notification emails and one per type. The link
   is tied to that one account, opens nothing else, and cannot be used to sign in.
2. **The same switches on profile pages.** Educator, supervisor and learner/parent profile pages
   show an **Email notifications** card, as well as the notifications bell's "Email settings".
3. **Admins choose what the workspace sends.** New **Settings → Emails** tab (workspace owner
   only; staff do not see it). Every email the workspace sends is listed by who receives it, each
   with a switch. A type switched off there is sent to nobody in the workspace, whatever each
   person chose; the person sees it greyed out with "switched off by your organisation".
4. **Invoice and receipt emails can be switched off there too.** The "Email invoice" button on an
   invoice still sends when the automatic one is off. Password emails always send. Website
   enquiry emails are not affected.
5. **Activity page in tabs.** All activity · Sign-ins · Added · Edited · Deleted · Refused &
   failed, each with its count. Search, person, period (Today / Last 7 days / Last 30 days /
   chosen dates) and area narrow whichever tab is open, and the counts follow them. Export
   downloads the open tab. Nothing about what is recorded has changed.
6. **Activity log entries.** Changes to Settings → Emails are logged in plain words; changes made
   from an email's footer link are not logged (the address carries that person's link).
7. **Shorter Request payment dialog** (educator → Claims → a course). One line of figures, the
   two options as single rows, a compact invoice upload, the note behind a link, and the amount
   on the button ("Request KSh 1,900"). What is submitted is unchanged.
8. **Fix:** the notifications bell no longer throws an error when the window is resized while it
   is open.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD `03cf187` (`git archive` of `server/`: `src/`, `knexfile.js`, `package.json`,
`package-lock.json`; **449 entries / 405 files**) — identical in Dev, Live and Capable. New
`src/modules/notifications/email-settings.model.js`, `email-settings.routes.js` and
`email-workspace.js`.

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-BvSRPD6w.js`** / CSS `index-CPRP9smp.css` (unchanged CSS).
Live build (`npm run build:live`): **`index-DYdRdRae.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-CQEa2PW0.js`** / same CSS — in `Guide/capable/`.
Dev's from `Guide/dev/`, Live's from `Guide/live/` — different JS hash (different API), don't
cross them.

### Website (`africa-digifunzi-com-dist.zip`)

`npm run deploy:build` — 33/33 pages prerendered, 31 sitemap URLs (5 bootcamps), no failed
requests. Same zip in `Guide/dev/` and `Guide/live/`; still talks to the Dev backend
(`nodeapp.digifunzi.com`). No website code changed in this release — this is the 2 Oct website
with its pages re-rendered from the Dev API as it is today. Upload the whole zip, including
`.htaccess`, `200.html` and `404.html`.

### Deploy order

1. **Database backup.**
2. **Backend** `backend-deploy.zip` → **Restart**. The app log should show the migration above
   applied (plus any from the releases below not yet deployed).
3. **Portal** `assets.zip` + `index.html` — straight after the backend.
4. **Website** `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root.
5. **Verify:**
   - **Settings → Emails** lists the workspace's emails. Switch "A new level is unlocked" off,
     reload: it is still off.
   - Sign in as a parent → bell → **Email settings**: that type is greyed out with "switched off
     by your organisation". Switch it back on as the admin afterwards.
   - Trigger a notification email (e.g. publish a session report for a learner whose parent has
     an email) → the email's footer link opens the preferences page without signing in; switching
     a type off there shows as off under the bell too.
   - **Activity** shows six tabs with counts; **Sign-ins → Failed attempts** lists only failed
     sign-ins; choosing "Today" changes every tab's count.
   - As an educator: Claims → a course → **Request payment** opens the shorter dialog.

---

## This release (6 Oct 2026) — Fix: pages failing with "max_user_connections" (database connection pool)

**Backend only, rebuilt for Dev, Live and Capable.** The portal (`assets.zip` + `index.html`) and
the website zip are unchanged from the 5 Oct release below — no need to re-upload them.
Cumulative: if the 5 Oct release isn't deployed yet, this backend zip carries it too and its
steps (database backup, migrations, deploy backend and portal together) still apply.

### What was wrong

Pages stopped loading with *"User … already has more than 'max_user_connections' active
connections"*. The backend kept up to 30 database connections open (2 permanently), which is
more than the hosting allows one MySQL user.

### What changed

`knexfile.js`: the pool now holds at most **8** connections and closes idle ones after 30
seconds. A page that needs more at once waits its turn instead of failing. No migration, no new
npm package — **Run NPM Install can be skipped**.

New optional environment variable **`DB_POOL_MAX`** (default 8). Leave it unset unless the
host's limit is known: keep it under `max_user_connections` for the app's MySQL user
(phpMyAdmin → `SHOW VARIABLES LIKE 'max_user_connections';`). If the limit is 10 or less, set
`DB_POOL_MAX` to about half of it.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD `175eec4` plus the uncommitted `knexfile.js` change (`git archive` of
`server/`, same contents as before, **445 entries**) — identical in Dev, Live and Capable.

### Deploy order

1. **Backend** `backend-deploy.zip` → **Restart**. The restart itself drops every connection the
   old code was holding.
2. **Verify:** open several pages in a row, including an educator's Claims → a course. In
   phpMyAdmin, `SHOW PROCESSLIST;` should show no more than 8 connections for the app's user,
   falling away when the app is idle.
3. **Each environment needs its own MySQL user.** If Dev, Live or Capable share one, they share
   one limit — give each its own user, or lower `DB_POOL_MAX` on each.

---

## This release (5 Oct 2026) — Educator claims (mentor → supervisor → admin pays); supervisor portal; activity log

**Rebuilt for Dev, Live and Capable this pass** — backend and portal from commit `175eec4`
(curriculum, branch `modules`). The website was rebuilt too, from the same `ca9a713`
(digifunzi-landing, branch `new`) as last time: its code has not changed, only the pre-rendered
pages were refreshed. Cumulative: if the 2 Oct and 1 Oct releases below aren't deployed yet, these
zips carry them too and their steps (database backup, environment variables, everyone signs in
again once) still apply. Verify on Dev first as usual.

**Deploy the backend and the portal together** — the portal calls new endpoints (`/api/claims`,
`/api/audit`) and the backend must know the new "supervisor" sign-in role before anyone uses it.
The website can be uploaded at any point; it does not depend on this release.

### New migrations (auto-apply on Restart)

| Migration | Does | Existing rows |
|---|---|---|
| `20261006090000_create_audit_log.js` | Creates `audit_log` (the activity log: who did what, to which record, when, and what changed) | none changed — additive only |
| `20261007090000_create_teacher_claims.js` | Creates `teacher_claims` (an educator's payment request for a course) and `claim_settings` (per workspace: session rate, advance %); adds nullable `teachers.sessionRate` | none changed — every educator starts on the workspace rate |
| `20261008090000_add_claim_supervisors.js` | Adds `supervisor` to the allowed values of `users.role`; adds nullable `teachers.supervisorId` | none changed — every educator starts with no supervisor. (It also moves any claim a supervisor had approved under an earlier two-approval flow to "to pay"; a first deploy has no such claims.) |

**Take a database backup before the Restart** — the third migration alters the `users.role`
column. No new environment variable. No new npm package, so **Run NPM Install can be skipped** if
the app already has its modules.

### What changed

1. **Educator claims — how an educator gets paid for a course.** In the educator portal,
   **Claims** lists every course the educator teaches with what it pays (sessions × the session
   rate), sessions delivered, and where its claim stands; filters by status, hub and home/hub,
   search and sort. Opening a course shows each session with every student's attendance, whether
   their assignment was graded and whether their report is done. **Request payment** asks for an
   **advance** (30% of the course's value, once, while the course is running) or the **full
   payment** (the course's value less any advance, once every session is delivered), with the
   educator's invoice attached as a PDF.
2. **Supervisor accounts.** Billing → Educator Claims → **Supervisors** creates accounts that
   exist only to review claims (name, email, password; the email must not already be used by
   another account). An educator is given a supervisor on the educator form's new, optional
   **Claims supervisor** field.
3. **The flow.** An educator's claim goes to their supervisor, who **approves** it — it then goes
   straight to the admin's **To pay** list — or **declines** it with a message the educator sees
   (they can claim again). The admin marks it **paid**, with an optional reference and date. An
   educator with **no supervisor** has their claim go straight to the admin, who approves or
   declines it and then pays. The admin can also decide a claim in a supervisor's place.
   Removing a supervisor unassigns their educators and passes their waiting claims to the admin.
4. **Supervisor portal.** A supervisor signs in on the normal login page and gets their own
   portal (sidebar: Dashboard, Claims, My Educators, My Profile). They see only their own
   educators' claims. The Claims page handles volume: cards or a sortable table, filters (status,
   educator, hub, type, date, waiting 3+ days), paging, CSV export and month-by-month paid totals.
5. **Where the admin finds it.** Educator Claims is a tab in **Billing**, next to Packages: With
   supervisor · Needs your approval · To pay · Paid · Declined. **Session rates** sets the rate
   per session (default KSh 904.666), the advance percentage (default 30) and an optional rate of
   their own for individual educators. Course totals are rounded to the whole shilling.
6. **Staff roles.** Two new permissions under Finance in Settings → Roles & access: **Educator
   claims (review for a supervisor)** and **Claim approvals & payment**. No existing role has
   them, so staff see no change until a role is given one. The Billing menu item also shows for
   staff who have a claims permission but not Billing; it opens straight onto the claims.
7. **Notifications.** In-app (and by email, where email is set up) at each step: the supervisor
   or admin when a claim arrives, the admin when a supervisor approves, the educator when their
   claim is approved, declined or paid.
8. **Activity log.** Every change anyone makes, and every sign-in, is recorded automatically:
   who, what, which record, when, and what changed. New **Activity** page in the sidebar (owner,
   and staff given the new **Activity log** permission) with filters and a CSV export; a
   **History** card on bootcamp, learner and assessment pages; and each staff member's last
   activity under Settings → People & sharing. Entries can't be edited or removed and are kept
   for two years. Request contents and passwords are never stored.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD `175eec4` (`git archive` of `server/`: `src/`, `knexfile.js`, `package.json`,
`package-lock.json`; **445 entries / 396 files**) — identical in Dev, Live and Capable. New
`src/modules/claims/`, `src/modules/audit/` and `src/shared/middleware/audit.middleware.js`.

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-sCMMe9kN.js`** / CSS `index-CPRP9smp.css` (unchanged CSS).
Live build (`npm run build:live`): **`index-CwoGviqO.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-D-3a-a11.js`** / same CSS — in `Guide/capable/`.
Dev's from `Guide/dev/`, Live's from `Guide/live/` — different JS hash (different API), don't
cross them.

### Website (`africa-digifunzi-com-dist.zip`)

`npm run deploy:build` — 33/33 pages prerendered, 31 sitemap URLs (5 bootcamps), no failed
requests. Same zip in `Guide/dev/` and `Guide/live/`; still talks to the Dev backend
(`nodeapp.digifunzi.com`). No website code changed in this release — this is the 2 Oct website
with its pages re-rendered from the Dev API as it is today. Upload the whole zip, including
`.htaccess`, `200.html` and `404.html`.

### Deploy order

1. **Database backup.**
2. **Backend** `backend-deploy.zip` → **Restart**. The app log should show the three migrations
   above applied (plus any from the releases below not yet deployed).
3. **Portal** `assets.zip` + `index.html` — straight after the backend.
4. **Website** `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root.
5. **Verify:**
   - Billing shows a fifth tab, **Educator Claims**. **Supervisors** → create one. **Session
     rates** shows 904.666 and 30.
   - Educators → edit an educator → **Claims supervisor** → pick the supervisor → save.
   - Sign in as that educator → **Claims** → open a course → **Request payment** → attach a PDF →
     submit. The claim shows "With supervisor".
   - Sign in as the supervisor (normal login page) → the portal opens on their dashboard with the
     claim under **Needs your review** → open it → **Approve for payment**.
   - As the admin: Billing → Educator Claims → **To pay** → open the claim → **Mark as paid**. The
     educator's course page shows it as Paid.
   - Remove the supervisor from the educator, submit another claim as the educator: it appears
     under **Needs your approval** for the admin.
   - **Activity** in the sidebar lists the steps above, each with who did it.

---

## This release (2 Oct 2026) — Bootcamp games; sharing between admins; People & sharing tab; staff use of Settings data; partial-update fix

**Rebuilt for Dev, Live and Capable this pass** — backend and portal from commit `fb677c6`
(curriculum, branch `modules`), website from `ca9a713` (digifunzi-landing, branch `new`).
Cumulative: if the 1 Oct releases below aren't deployed yet, these zips carry them too and their
steps (database backup, environment variables, everyone signs in again once) still apply. Verify
on Dev first as usual.

**Deploy the backend and the portal together** — the portal calls new endpoints
(`/api/bootcamps/games`, `/api/sharing`). The website can follow separately: until it is
uploaded the current one keeps working, and it shows no games until the backend is in place.

### New migrations (auto-apply on Restart)

| Migration | Does | Existing rows |
|---|---|---|
| `20261004090000_create_admin_sharing.js` | Creates `admin_connections` (a sharing request between two admins and whether it was accepted) and `shared_imports` (what an admin has already copied from another) | none changed — additive only |
| `20261005090000_add_event_games.js` | Creates `event_games` (the games library); adds nullable `bootcamps.gameIds` (JSON) and `bootcamps.gamesNote` | none changed — every existing bootcamp has no games |

No new environment variable. No new npm package, so **Run NPM Install can be skipped** if the app
already has its modules.

### What changed

1. **Bootcamp games.** Events has a new **Games** section: a library of games and play (chess,
   Monopoly, a treasure hunt…), each with what the children do, what it builds, an icon and
   colour, and an optional photo. One-click chips add well-known games. The bootcamp form has a
   **Games & play** card to pick games, add one inline, order them and note how play fits into the
   day. On the website the bootcamp page gets a **More than lessons** section of cards that flip
   to show what each game builds, the listing cards a "Plus games: …" line, and the booking panel
   "Game time included: …". A bootcamp without games looks exactly as before.
2. **Sharing between admins** (Settings → People & sharing → Sharing). One admin sends another a
   request by email; once accepted, each can browse the other's competencies, pathways, system
   levels, items, courses, assessments and curricula and add any of it to their own workspace. It
   arrives as their own copy with everything it depends on (a course with its sessions and
   assessments; a curriculum with its framework and courses) and is independent of the original.
   Either admin can end the connection; copies already made stay. Nothing learner-related is
   copied, and copies never arrive for sale or public.
3. **People & sharing tab.** Settings → Admins, Staff, Roles & access and Sharing are one tab with
   a card for each. Old links to the separate tabs still open the right section.
4. **Staff can use Settings data.** A staff member whose role covers Assessments, Courses,
   Curriculum or Billing can pick from the workspace's competencies, pathways, system levels and
   items without the Settings permission; changing them still needs Settings. Detaching a
   competency, pathway or material from a course or assessment now counts as Edit. The "create
   new" shortcuts in the builders show only with Settings → Add.
5. **Partial updates no longer blank other fields.** A save that sent only some fields (for
   example **Publish to website / Unpublish** on a bootcamp, which sends the sale status alone)
   reset the fields it left out — description, dates, highlights, pricing. Fixed for bootcamps,
   assessments, competitions, course sessions and modules, Settings competencies and the
   curriculum framework's indicators, progress levels, assessment types and evidence types.
   Records already blanked this way are not restored by the fix.
6. **A permission gap closed.** A request path written with a trailing slash or different letter
   case could reach Home Learning's approve-payment and decline-sign-up with a weaker permission
   than intended. Paths are now normalised before the staff access rules run.
7. **Tab icon and title per environment.** Live showed Capable's tab icon because Dev and Live set
   none of their own. Live is now a navy "d" titled "Digifunzi"; Dev an amber "d" titled
   "DEV · Digifunzi"; Capable is unchanged.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD `fb677c6` (`git archive` of `server/`, same exclusions, **426 entries / 379
files**) — identical in Dev, Live and Capable. New `src/modules/sharing/`,
`src/modules/bootcamps/games/` and `src/shared/validators/common.validator.js`.

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-BqRLWExB.js`** / CSS `index-CPRP9smp.css` (unchanged CSS).
Live build (`npm run build:live`): **`index-CLSWAyO8.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-Cdok_5cD.js`** / same CSS — in `Guide/capable/`.
Dev's from `Guide/dev/`, Live's from `Guide/live/` — different JS hash (different API), don't
cross them.

### Website (`africa-digifunzi-com-dist.zip`)

`npm run deploy:build` — 33/33 pages prerendered, 31 sitemap URLs (5 bootcamps); one projects-feed request timed out and succeeded on the automatic retry. Same zip in `Guide/dev/` and `Guide/live/`; still talks to the Dev backend
(`nodeapp.digifunzi.com`). Upload the whole zip, including `.htaccess`, `200.html` and `404.html`.

The bootcamp pages were pre-rendered from the Dev API as it is today, before this backend is
deployed there, so the snapshots contain no games. Visitors still get them: the page fetches the
bootcamp live in the browser. For search engines to see the games, re-run `npm run deploy:build`
after the Dev backend is deployed and games are added to a bootcamp, then re-upload.

### Deploy order

1. **Database backup** (a good habit; required if the 1 Oct second follow-on isn't deployed yet).
2. **Backend** `backend-deploy.zip` → **Restart**. The app log should show the two migrations
   above applied (plus any from the releases below not yet deployed).
3. **Portal** `assets.zip` + `index.html` — straight after the backend.
4. **Website** `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root.
5. **Verify:**
   - The browser tab shows the right icon and title for the environment (hard-refresh once).
   - Events → **Games**: add a game from the chips; edit a bootcamp → **Games & play** → add it →
     save. The bootcamp's page on the website shows **More than lessons** with the game card.
   - On a bootcamp with a description and highlights, click **Unpublish** then **Publish to
     website** — the description and highlights are still there.
   - Settings → **People & sharing** shows four cards; Staff, Roles & access, Sharing and Admins
     each open underneath.
   - Sharing: send a request to another admin's email; as that admin, accept; **Browse their
     content** → add a course → it appears under Courses with its sessions and assessments, and
     editing it leaves the original unchanged.
   - Sign in as a staff member whose role has Assessments but not Settings → the assessment
     builder lists the workspace's competencies; Settings is not in their sidebar.

---

## This release (1 Oct 2026, third follow-on) — Email: password reset, invoices & receipts, emailed notifications

**Rebuilt for Dev, Live and Capable this pass** — portal from commit `58e60a8`, **backend
rebuilt again from `87793ce`** (curriculum, branch `modules`) to send through Brevo's HTTP API:
the Truehost server redirects/blocks outbound SMTP (port 587 answered by the host's own mail
server — "Hostname/IP does not match certificate's altnames"; port 2525 — `ECONNREFUSED`), so
SMTP can't work there. If you uploaded the earlier backend zip, upload this one over it; the
portal files are unchanged. **Website not rebuilt** — no `digifunzi-landing` changes; the
website zip here is the one from the release below. Cumulative: if the releases below aren't
deployed yet, these zips carry them too and their steps (database backup, everyone signs in
again once) still apply. Verify on Dev first as usual.

**Deploy the backend and the portal together** — the portal's new pages call new endpoints
(`/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/billing/:id/email`,
`/api/notifications/email-preferences`).

**Nothing is emailed until `BREVO_API_KEY` and `MAIL_FROM` are set.** Without them the app
behaves as before, except that "Forgot password?" says "check your email" and nothing arrives.

### New migration (auto-applies on Restart)

| Migration | Does | Existing rows |
|---|---|---|
| `20261003090000_create_email_outbox_and_password_resets.js` | Creates `email_outbox` (every email, its status, attempts and last error) and `password_reset_tokens`; adds nullable `users.emailPreferences` | none changed — additive only |

### Environment (cPanel → Node app → Environment variables)

| Variable | Dev / Live | Capable |
|---|---|---|
| `BREVO_API_KEY` | the key from Brevo → SMTP & API → **API Keys** (starts `xkeysib-`) — not the SMTP key | same |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | **remove** — outbound SMTP is blocked on this server; ignored anyway once `BREVO_API_KEY` is set | same |
| `MAIL_FROM` | `Digifunzi <no-reply@digifunzi.com>` | `Capable <no-reply@digifunzi.com>` |
| `MAIL_REPLY_TO` | *(optional)* an inbox someone reads, e.g. `kevinkihara@digifunzi.com` | same |
| `MAIL_BRAND_NAME` | *(leave unset — defaults to `Digifunzi`)* | `Capable` |
| `PASSWORD_RESET_MINUTES` | *(optional)* how long a reset link is valid, default `60` | same |
| `CLIENT_URL` | **already set — check it.** Dev `https://curriculum.digifunzi.com`, Live `https://dcf.digifunzi.com` | `https://lms.capable.co.ke` |

Brevo → Security → Authorized IPs: blocking is **deactivated** for API keys, so nothing to add
there; if it's ever activated, authorise the server's address `102.212.246.83`.

Values with no quotes, angle-bracket placeholders or trailing spaces. `CLIENT_URL` has no
trailing slash; every link in an email is built from it, so a Live app carrying Dev's value
would email links to Dev.

The sending domain `digifunzi.com` is already authenticated in Brevo (Brevo code + two DKIM
CNAMEs added at the Truehost DNS Manager on 1 Oct 2026) and `no-reply@digifunzi.com` is a
verified sender. **Capable sends from the same `digifunzi.com` address** for now — to send from
a `capable.co.ke` address, add and authenticate that domain in Brevo first, then change
`MAIL_FROM`. Brevo's free plan allows 300 emails a day across all environments combined.

### Cron job (one per environment — cPanel → Cron Jobs)

Retries emails that failed while the mail provider was unavailable. Emails send without it; it
is only the safety net. Every 10 minutes (`*/10 * * * *`):

```
source /home/USER/nodevenv/APP_ROOT/NODE_VERSION/bin/activate && cd /home/USER/APP_ROOT && npm run mail:process >> mail-cron.log 2>&1
```

Copy the first part from the "Enter to the virtual environment" line at the top of that app's
page in Setup Node.js App. A working run writes `Email outbox: handled 0 email(s).` to
`mail-cron.log` in the app root. If it writes `Missing required environment variable(s)`, the
cron shell isn't getting the panel's variables: put a `.env` file in the app root with the same
variables (database, `JWT_SECRET`, `CLIENT_URL`, `BREVO_API_KEY`, `MAIL_*`).

### What changed

1. **Password reset by email.** Login → "Forgot password?" takes an email or username and emails
   a one-time link (valid 60 minutes, 3 requests an hour per account). Setting the new password
   signs that account out on every device. A learner with only a username: the link goes to the
   parent/guardian's email and names the child. No email on file → nothing is sent and the admin
   reset stays the fallback. The page always answers "if that account exists…".
2. **"Your password was changed" notice** after a reset or a change from the profile page.
3. **Invoices by email.** Issuing an invoice (single, bulk, hub visits, Home Learning) emails the
   payer a summary with a "View invoice" link. A hub's invoice arrives as "Hub name via
   Digifunzi" with replies going to the hub. No switch to turn this off: once SMTP is set, every
   payer with an email on file is emailed.
4. **Email invoice button** on an issued invoice (staff) — sends or re-sends, logged in the
   invoice's Activity history.
5. **Payment receipts by email** when a payment is recorded, with the remaining balance.
6. **Notifications by email**: new reports, level-ups, account activation, website enquiries,
   Home Learning sign-ups. Graded assessments are off by default. Each user can change this
   under **Email settings** in the notifications bell.
7. **Outbox.** Every email is stored in `email_outbox` first, sent one at a time, and retried up
   to five times. Enquiry (lead) emails are unchanged and don't use the outbox.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD `87793ce` (`git archive` of `server/`, same exclusions, **413 files**) —
identical in Dev, Live and Capable. No new npm packages, so **Run NPM Install can be skipped** if
the app already has its modules (nothing in `package.json` changed but one script).

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-CUjNiIU7.js`** / CSS `index-CPRP9smp.css` (unchanged CSS).
Live build (`npm run build:live`): **`index-Bsk7j2xz.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-BpaauK1h.js`** / same CSS — in `Guide/capable/`.
Dev's from `Guide/dev/`, Live's from `Guide/live/` — different JS hash (different API), don't
cross them.

### Deploy order

1. **Database backup** (required if the second follow-on below isn't deployed yet; a good habit
   otherwise).
2. **Backend** `backend-deploy.zip` → add `BREVO_API_KEY` (and `MAIL_FROM`), remove the
   `SMTP_*` variables → **Restart**. The app log should show the migration applied (first
   upload of this release only).
3. **Portal** `assets.zip` + `index.html` — straight after the backend.
4. **Cron job** as above.
5. **Verify:**
   - Login → "Forgot password?" → your own email → the email arrives from
     `no-reply@digifunzi.com`; the link opens **this** environment's portal; set a password; the
     old one no longer works; using the link a second time is refused.
   - In Gmail: open the email → ⋮ → Show original → SPF, DKIM and DMARC all PASS.
   - Issue a test invoice to a payer whose email is yours → the invoice email arrives; **Email
     invoice** on that invoice sends it again and adds a line to Activity history. Record a
     payment → the receipt email arrives.
   - Notifications bell → **Email settings** opens and saves.
   - If an email doesn't arrive: phpMyAdmin → `email_outbox` → `status` and `lastError` say what
     Brevo answered (`Brevo API 401` = wrong or deleted `BREVO_API_KEY`; a certificate or
     `ECONNREFUSED` error = the app is still on SMTP — the key isn't set, or the old backend is
     running). An **empty** table = no login matched what was typed: a teacher/learner profile
     only gets a login once a Portal Password is set for them. Then Brevo → Transactional → Logs.

---

## This release (1 Oct 2026, second follow-on) — Items (Goods & Services); 30-minute sign-out; packages in Billing; child logins; parents add children

**Rebuilt for Dev, Live and Capable this pass** — backend and portal from commit `e02962b`
(curriculum, branch `modules`; code as of `ba2af73`), website from `726912b` (digifunzi-landing,
branch `new`, unchanged code, re-rendered with current content). Cumulative: if the two releases
below aren't deployed yet, these zips carry them too and their steps still apply. Verify on Dev
first as usual.

**Deploy the backend and the portal together** — the portal calls new endpoints
(`/api/auth/activity`, `/api/items`, `/api/billing/packages`, `/api/home-learning/family`) and
the old portal's package editor calls routes that no longer exist.

**Everyone is signed out once** when the new backend starts: sign-ins issued before it have no
session record, so they're refused and people sign in again.

### New migrations (auto-apply on Restart)

| Migration | Does | Existing rows |
|---|---|---|
| `20261002090000_merge_inventory_and_billing_items_into_items.js` | Renames `inventory` → `items`, adds `kind` (goods/service), `defaultPrice`, `invoiceType`; copies every `billing_items` row in as a **service** (same id), then **drops `billing_items`** | Inventory rows become goods with the same ids, so course/project material links and the website Store are untouched. Reversible: rolling back copies the services back into a recreated `billing_items` |
| `20261002100000_create_user_sessions.js` | Creates `user_sessions` (one row per sign-in: last activity, expiry) | none |

**Take a database backup before the Restart** — the first migration restructures two tables. It
was rolled back and re-applied cleanly on a local copy, but a backup is the safe baseline.

### Environment (cPanel → Node app → Environment variables)

- `SESSION_IDLE_MINUTES` — **optional**, minutes of inactivity before sign-out (default **30**).
- `JWT_EXPIRES_IN` — if it's already set on the app (e.g. `7d`), that stays the maximum length of
  one sign-in. **Recommended: `12h`** (the new default when unset). Idle sign-out applies either way.

### What changed

1. **Settings → Items (Goods & Services).** The Inventory tab and the billing Items tab are one
   Items tab with a Goods / Services switch. Goods = the old Inventory (course & project
   materials, website Store selling) and can now also carry an invoice price/type; Services =
   the old billing items. Billing → Create invoice lists both, grouped. "Move to Goods /
   Services" on each card (refused for goods used as materials or for sale). The project
   builder's "Inventory" tab is now "Materials".
2. **30-minute idle sign-out; closing the last tab signs out.** A "Are you still there?"
   warning at 28 minutes (Stay signed in / Sign out), sign-out at 30 for every open tab, with a
   notice on the login page. Background refreshes don't count as activity; an open assessment
   does. Closing the last tab — or the browser — means signing in again; refreshing doesn't.
3. **Packages moved to Billing.** Home Learning packages are created and edited in the new
   **Billing → Packages** tab (Billing permission). The Home Learning page keeps Add a household
   + the household list, links to Billing → Packages, and warns when no active package exists.
4. **Child vs parent logins.** A child signing in with their username no longer lands in the
   parent's account: the child's own login is created on first use (same password they used)
   and they see only themselves. The header says **Parent** or **Learner**. Parents still see
   only their own children and switch between them.
5. **Parents add children.** Learner portal → **My Family** (parent login only, when they have
   a Home Learning household): shows the package and free places, and **Add a child** fills a
   free place with the child's details and their own username/password. The child arrives on
   the Home Learning page as **Awaiting placement** ("Added by parent…") and the admin gets a
   notification to place them. Never changes the package or price — full packages say "contact
   us".

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD (`git archive` of `server/`, same exclusions, **403 files**) — identical in
Dev, Live and Capable. The old `src/modules/settings/inventory/` folder is gone (merged into
`settings/items/`); uploading over the old files leaves it behind harmlessly, but it's cleaner to
delete it.

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-BMCYhD7S.js`** / CSS `index-CPRP9smp.css` (unchanged CSS).
Live build (`npm run build:live`): **`index-BlRa6vfG.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-RKLWzSyC.js`** / same CSS — in `Guide/capable/`.
Dev's from `Guide/dev/`, Live's from `Guide/live/` — different JS hash (different API), don't
cross them.

### Website (`africa-digifunzi-com-dist.zip`)

`npm run deploy:build` — 33/33 pages prerendered, 31 sitemap URLs, no API errors this time. Same
code as the release below (SEO), so if that website zip is already live this only refreshes
content; if it isn't, follow that release's website note (upload the whole zip, including
`.htaccess`, `200.html`, `404.html`). Same zip in `Guide/dev/` and `Guide/live/`; still talks to
the Dev backend.

### Deploy order

1. **Database backup.**
2. **Backend** `backend-deploy.zip` → **Run NPM Install** → set/confirm the env vars above →
   **Restart**. The app log should show both migrations applied (plus any from the releases
   below not yet deployed).
3. **Portal** `assets.zip` + `index.html` — straight after the backend.
4. **Website** `africa-digifunzi-com-dist.zip` → `africa.digifunzi.com` document root.
5. **Verify:**
   - Sign in → you're asked to sign in again (expected, once).
   - Settings → **Items**: Goods shows the old inventory, Services the old billing items.
     Billing → Create invoice → "Bill from item" lists Services and Goods.
   - A course's Materials picker lists goods only; the website Store still shows its items.
   - Leave a tab idle 28 min → warning; 30 → signed out with the notice. Close all tabs, open
     the portal again → sign-in required.
   - **Billing → Packages** lists the packages; Home Learning has no packages panel.
   - Sign in with a child's username → only that child, header "Learner". Sign in as the parent
     → "Parent", **My Family** in the menu (if they have a household), switcher lists only
     their children.
   - My Family → Add a child (on a household with a free place) → the child shows on the Home
     Learning page as Awaiting placement, and the admin notification arrives.

---

## This release (1 Oct 2026, follow-on) — "Learner/Teacher not found" after creating one; website SEO

**Rebuilt for Dev, Live and Capable this pass**, from commit `03d51de` (curriculum, branch
`modules`) and `726912b` (digifunzi-landing, branch `new`). Everything is cumulative: if the
1 Oct release below hasn't been deployed yet, these zips carry it too, and its steps (migrations,
verify list) still apply. Verify on Dev first as usual.

Two new migrations (auto-apply on Restart), **none destructive**: one new nullable column plus an
index on each of two tables.

### New migrations

| Migration | Does | Existing rows |
|---|---|---|
| `20261001100000_add_created_by_admin_id_to_learners.js` | Adds nullable `learners.createdByAdminId` (+ index) | Learners already linked to a hub are unchanged (they scope through the hub, as before). Learners with **no** hub link are assigned to the admin **only if the database has exactly one admin**; otherwise they stay unowned (see below) |
| `20261001100100_add_created_by_admin_id_to_teachers.js` | Adds nullable `teachers.createdByAdminId` (+ index) | Same rule, for educators with no hub link |

### What changed

1. **"Learner not found" / "Teacher not found" right after creating one.** An admin's access to
   a learner or educator came only from their hub links. So one created from the top-level
   Learners / Educators page, with no hub picked yet, belonged to nobody: the save worked, the
   profile it opened was refused (shown as "not found"), and the record never appeared in the
   list. Learners and educators now record the admin who created them (the inviting admin for a
   staff member), set by the server, and that admin keeps access before any hub is assigned.
   Other admins still can't see them. Covers the profile, hubs, list, learner search and the
   educator's course-assignment list.
2. **Website SEO** (`africa-digifunzi-com-dist.zip`):
   - Canonical URLs, `og:url`, `sitemap.xml` and structured data use the trailing-slash URLs
     the host actually serves (`/pathways/`), so none of them point at a redirect.
   - Link previews (WhatsApp, Facebook, LinkedIn) now have an image: the hero photo by default,
     or the item's own cover on bootcamp, competition, project and store pages. The old default
     `/og-default.png` never existed.
   - Structured data no longer publishes the placeholder phone number or "TODO Street" address.
     They appear automatically once real ones are set in `src/config/site.js`.
   - `.htaccess`: `www.` redirects to the bare host; `/quarky` redirects to `/store/`; missing
     files and unknown URLs return a **real 404** (new prerendered `404.html`); routes not
     prerendered at build time (items added since, diagnostics, sign-up) get the bare app shell
     (new `200.html`) instead of the home page's HTML.
   - Each head tag appears once; `/enroll` (noindex) is out of the sitemap; titles carry the
     brand once; long titles and descriptions shortened.
   - Breadcrumb data on detail pages; each bootcamp run at a hub is published as an event with
     the hub's address; competitions as events (dates only).

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD (`git archive` of `server/`, same exclusions as before, 406 files):
**identical in Dev, Live and Capable**. **No new env var.**

### Portal frontend (`assets.zip` + `index.html`)

**Unchanged**: no `client/` changes since the 1 Oct release, so these are the same files
(Dev `index-B3CBC79_.js`, Live `index-BZrSnBV8.js`, Capable `index-v0JcRti0.js`, CSS
`index-CPRP9smp.css`). No need to re-upload them if the 1 Oct portal is already live.

### Website (`africa-digifunzi-com-dist.zip`, digifunzi-landing, separate repo)

Built with `npm run deploy:build` (33/33 routes prerendered, 31 sitemap URLs). The Dev API's
pathways feed answered HTTP 500 during the build's second prerender pass; the pages it wrote
were checked and all 11 pathways are present. Same zip in `Guide/dev/` and `Guide/live/`. Still
talks to the Dev backend (`nodeapp.digifunzi.com`).

The zip now contains **`.htaccess`, `200.html` and `404.html`, and the server rules need all
three**. Upload the whole zip. Before extracting, remove the previous upload's files and route
folders from the `africa.digifunzi.com` document root (leave `.well-known/` and `cgi-bin/`
alone), so pages for items since removed from the site don't linger.

### Learners / educators created before this fix

On a database with **more than one admin**, records stranded by the old bug stay
unowned: no admin can open or list them. Assign them in phpMyAdmin:

```sql
-- the admin to give them to
SELECT id, email FROM users WHERE role = 'admin';

-- stranded learners (no hub link, no owner)
SELECT l.id, l.firstName, l.lastName, l.createdAt FROM learners l
WHERE l.createdByAdminId IS NULL
  AND NOT EXISTS (SELECT 1 FROM learner_hub_links h WHERE h.learnerId = l.id);
UPDATE learners SET createdByAdminId = '<admin id>' WHERE id IN ('<learner id>', '...');

-- stranded educators
SELECT t.id, t.firstName, t.lastName, t.createdAt FROM teachers t
WHERE t.createdByAdminId IS NULL
  AND NOT EXISTS (SELECT 1 FROM teacher_hub_links h WHERE h.teacherId = t.id);
UPDATE teachers SET createdByAdminId = '<admin id>' WHERE id IN ('<teacher id>', '...');
```

### Deploy order

1. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart**. Check the app log: the
   two migrations above should apply cleanly (plus the 1 Oct release's two, if that wasn't
   deployed yet).
2. **Portal**: nothing new. Upload only if the 1 Oct portal isn't live yet (Dev's from
   `Guide/dev/`, Live's from `Guide/live/`; different JS hash, don't cross them).
3. **Website** `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root, per
   the note above.
4. **Verify:**
   - Learners → **Enroll Learner** without choosing a hub → the new profile opens (no "not
     found") and the learner is in the list. Same for Educators → add an educator.
   - Website (these confirm LiteSpeed honours the new rules; `-I` shows just the status line):
     - `curl -I https://africa.digifunzi.com/no-such-page` → **404**
     - `curl -I https://africa.digifunzi.com/og-default.png` → **404**
     - `curl -I https://www.africa.digifunzi.com/` → **301** to `https://africa.digifunzi.com/`
     - `curl -I https://africa.digifunzi.com/quarky` → **301** to `/store/`
     - `curl -I https://africa.digifunzi.com/pathways/` → **200**
     If a 404 check shows a server error page instead, rename `.htaccess` to `.htaccess.off`
     to restore the site and report back. The rules needing a tweak for LiteSpeed is the
     likely cause.
   - Share a pathway or bootcamp link in WhatsApp → the preview shows an image.
   - Google Search Console (once set up): submit `https://africa.digifunzi.com/sitemap.xml`.

---

## This release (1 Oct 2026) — Staff roles & permissions; Home Learning website sign-up; course session visibility; Capable sign-in

**Built and packaged for Dev, Live and Capable this pass**, from commit `b33154d` (curriculum,
branch `modules`) and `3c921df` (digifunzi-landing, branch `new`). Covers everything since the
29 Sep release. Verify on Dev first as usual before treating Live's zips as safe to upload.

Two new migrations (auto-apply on Restart), **none destructive** — one new table, new nullable
columns, and one column made nullable.

### New migrations

| Migration | Does | Existing rows |
|---|---|---|
| `20260930090000_create_access_roles.js` | Creates `access_roles`; adds nullable `users.roleId`; gives every admin three starter roles (Editor — all modules, Viewer — read only, Finance); gives **every existing collaborator a role matching their current access exactly** (view/add/edit on their modules, no delete, no billing — "Editor — all modules" for all-module collaborators, a "Custom: …" role otherwise) | `users.allowedModules` kept untouched (a collaborator without a role still resolves the old way, so a rollback loses nothing) |
| `20261001090000_home_learning_website_signups.js` | `home_learning_enrollments.curriculumId` becomes nullable + new `placementNotes`; `home_learning_households` gets `source` (default `admin`) and `signupInvoiceId` | unchanged — existing enrollments keep their curriculum, existing households get `source = admin` |

### What changed

1. **Staff roles & permissions (Settings → Staff / Roles & access).** Collaborators are now
   "staff" whose access comes from a **role** — a named set of permissions (module × View / Add /
   Edit / Delete) the workspace owner defines. Settings → **Staff** (was Collaborators) invites
   and edits by role; Settings → **Roles & access** is the role list and permissions grid. Both
   tabs are owner-only. Enforced server-side at one checkpoint (`scope.middleware.js`); Delete and
   Billing / hub revenue can now be granted (e.g. the Finance starter role). Staff see only the
   modules their role can view, get a "You don't have access to this page" screen elsewhere, and
   the header shows "Staff · <role>". Enquiries and file uploads stay owner-only (as before).
2. **Home Learning website sign-up.** Families sign up on the website (`/home-schooling/signup`)
   instead of only enquiring: the household, the parent's login (email + password), each child's
   login (username + password) and the first month's invoice are created at once. Both logins show
   the existing **"payment pending"** screen until approved. On the Home Learning page a website
   sign-up shows a banner with **Approve payment** (records the cash payment on the sign-up
   invoice and activates the family) and **Decline** (cancels the invoice, removes the accounts).
   Children arrive **"Awaiting placement"** — use **Place child** to choose curriculum, grade and
   educator. Emails already known to the system are refused ("log in instead").
3. **Course sessions.** Learners (and parent logins) receive only the session assessments
   actually **issued** to them. Session **notes are educator-only** — not sent to learner or school
   portal logins, and the learner portal no longer shows a Notes section. Learner progress /
   module unlocking / assessment auto-issue count only the sections a learner can see.
4. **Capable sign-in.** Larger logo (52px), no "Enter your details to access your dashboard." line
   (Capable build only; Digifunzi unchanged).

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD (`git archive`, 404 files) — **identical in Dev, Live and Capable**. New
`server/src/modules/access/` (mounted at `/api/access`, owner-only) and
`home-learning/home-learning-signup.service.js`; new public endpoint
`POST /api/public/home-learning/signups` (rate-limited); new admin endpoints
`POST /api/home-learning/:id/approve-payment` and `/:id/decline-signup`. **No new env var** — the
sign-up uses the existing `PUBLIC_CONTENT_ADMIN_ID` (households belong to that admin; unset → the
sign-up returns 503).

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-B3CBC79_.js`** / CSS `index-CPRP9smp.css` (unchanged CSS hash).
Live build (`npm run build:live`): **`index-BZrSnBV8.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-v0JcRti0.js`** / same CSS — in `Guide/capable/`.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

Built with `npm run deploy:build` (32/32 routes prerendered; the Dev API's pathways feed
answered HTTP 500 a few times and the automatic retries covered it). Same zip in `Guide/dev/` and
`Guide/live/`. New **`/home-schooling/signup`** page; package cards and the price calculator now
lead to **Sign up** ("Ask a question" enquiries stay).

**The website talks to the Dev backend** (`nodeapp.digifunzi.com`, per `.env.production`), so
website sign-ups land in **Dev's** database, under Dev's `PUBLIC_CONTENT_ADMIN_ID`. Deploy the
Dev backend before the website — until then the sign-up and the package cards have no endpoint
(the deployed Dev API still answered 404 for `/api/public/home-learning/packages` at build time,
so re-run `npm run deploy:build` after the backend deploy if you want the prerendered Home
Schooling snapshot to include the packages).

### Deploy order

1. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart**. Check the app log: two
   migrations should apply cleanly (or fewer, if any already ran).
2. **Portal** `assets.zip` + `index.html` — Dev's from `Guide/dev/`, Live's from `Guide/live/`
   (different JS hash, don't cross them).
3. **Website** `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root (after the
   Dev backend).
4. **Verify:**
   - Settings → **Staff**: every existing collaborator shows a role (rename any "Custom: …" roles
     as you like). Settings → **Roles & access** lists the starter roles.
   - Log in as a staff member → the sidebar shows only their role's modules; a blocked page shows
     "You don't have access to this page".
   - Website `/home-schooling` → **Sign up** → complete the form → confirmation shows the amount
     and logins. Log in as that parent → "payment pending". Admin → Home Learning → **Approve
     payment** → the parent can now get in; **Place child** each child.
   - A learner opening a course sees no Notes section and only assessments issued to them.
   - Capable: the sign-in page shows the larger logo and no subtitle line.

---

## This release (29 Sep 2026) — Home Learning (home schooling); website Home Schooling page; 500 MB uploads; per-environment branding

**Built and packaged for Dev, Live and Capable this pass**, all from commit `88a79cf`
(curriculum) and `b323bb0` (digifunzi-landing). Covers everything since the 22 Sep release:
per-environment branding (`d8ce34e`), uploads up to 500 MB (`5b01ba0`), and Home Learning
(`707421c`, `88a79cf`). Verify on Dev first as usual before treating Live's zips as safe to upload.

Five new migrations (auto-apply on Restart), **none destructive** — new tables plus nullable
columns on existing ones.

### New migrations

| Migration | Does | Existing rows |
|---|---|---|
| `20260928120000_create_home_learning.js` | Creates `home_learning_households` and `home_learning_enrollments` | none touched |
| `20260928130000_link_home_learning_leads.js` | Adds nullable `leads.homeLearningHouseholdId` | unchanged (`NULL`) |
| `20260928140000_home_learning_classes_and_billing.js` | Adds `learning_hubs.isHomeLearning`, `billing_invoices.householdId`, and class/grade columns on enrollments; creates each admin's "Home Learning" hub where they already have households | unchanged — new columns `NULL`/false |
| `20260928150000_create_home_learning_packages.js` | Creates `home_learning_packages`; seeds the three packages the website used to hard-code (slugs `one-child` / `three-children` / `five-children`) for every admin with households **and for `PUBLIC_CONTENT_ADMIN_ID`** | none touched |
| `20260929120000_add_home_location_to_households.js` | Adds nullable `mapUrl` and `locationPhotos` (JSON) to households | unchanged (`NULL`) |

**`PUBLIC_CONTENT_ADMIN_ID` must already be set on the Node app before you Restart** — the
package seed reads it at migration time. If it was unset, that admin simply gets no packages;
create them by hand in Home Learning → Packages (they're what the website's Home Schooling page
lists).

### What changed

1. **Home Learning (admin → Home Learning).** Families learning at home: households with the
   parent's contact, home address, a **Google Maps link and up to two location photos**, a
   monthly package, and status. Each child gets their own class in a per-admin "Home Learning"
   hub (curriculum + grade) with their educator linked, so assessments, attendance, reports and
   the Progress Arc work unchanged. Full-width household cards (contact / home location /
   package / billing tiles, children as cards), search and status filters, and a collapsible
   "Add a household" form.
2. **Packages** are created, priced and published in Home Learning → Packages and served to the
   website at `GET /api/public/home-learning/packages` (+ `/:slug`).
3. **Monthly invoices per household** (invoice type `home_learning`), raised from the Home
   Learning page (one household or "Invoice all active households"), billed to the household's
   parent. Not emailed — **the parent sees them under Invoices when they sign in to the
   portal**. A household can set a **parent portal password** (creates/resets their login), and
   each card shows whether the parent can sign in.
4. **Parent details stay in step with the children's profiles.** "Add a household" can start
   from an existing learner (fills the parent from their profile); the household's parent is
   copied onto children's profiles where missing; a banner flags a child whose profile names a
   different parent, with a one-click "use this parent for the household".
5. **Educators** get a Home Learning page (teacher portal) with each child's class, courses,
   the family's contact details and the home's map link/photos.
6. **Website enquiries** for a package carry its slug; Enquiries → "Create household" uses it.
7. **Uploads up to 500 MB** (was 50 MB) with a 10-minute client timeout and a clear message for
   an over-size file. If the host has its own request-size cap, large uploads still stop there.
8. **Per-environment branding** — name, logos and page title come from the build mode
   (Digifunzi for Dev/Live, Capable for Capable).

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD (`git archive`, 395 files) — **identical in Dev, Live and Capable**. New
`server/src/modules/home-learning/` module (routes, service, models, pricing, validation) mounted
at `/api/home-learning`; billing, leads and public-site modules extended for households;
upload limit raised. **No new env var** (uses the existing `PUBLIC_CONTENT_ADMIN_ID`).

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-kkjHjZTn.js`** / CSS `index-CPRP9smp.css` (unchanged CSS hash).
Live build (`npm run build:live`): **`index-DR6yDpsI.js`** / same CSS.
Capable build (`npm run build:capable`): **`index-Bjd7hJYW.js`** / same CSS — in `Guide/capable/`.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

Built with `npm run deploy:build` (32/32 routes prerendered; one transient HTTP 500 on the
pathways feed, retried cleanly). Same zip in `Guide/dev/` and `Guide/live/`. New **Home
Schooling** page (`/home-schooling`): a price calculator (number of children → best package,
monthly total, cost per child), redesigned package cards, benefits, how-it-works, FAQ; the
enquiry carries the family's child count so "Create household" gets the right number of places.

**The deployed backend didn't have the packages endpoint yet when this was built** (404), so the
prerendered `/home-schooling` snapshot has no packages in it. The page fetches them live in the
browser, so it works once the backend is deployed — but for search engines to see the prices,
re-run `npm run deploy:build` after the backend deploy and re-upload.

### Deploy order

1. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart** (check
   `PUBLIC_CONTENT_ADMIN_ID` is set first). Check the app log: five migrations should apply
   cleanly (or fewer, if any already ran).
2. **Portal** `assets.zip` + `index.html` — Dev's from `Guide/dev/`, Live's from `Guide/live/`
   (different JS hash, don't cross them).
3. **Website** `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root
   (after the backend — the Home Schooling page needs its packages endpoint).
4. **Verify:**
   - `curl <api>/api/public/home-learning/packages` → a JSON array of the published packages.
   - Admin → Home Learning → Packages lists the seeded packages; add a household (try "Is one of
     the children already in the system?"), add a Google Maps link and a photo, add a child,
     set a parent portal password, invoice the month.
   - Sign in as that parent (their email + the password) → Invoices shows the household invoice.
   - As the child's educator → teacher portal → Home Learning shows the child and the map link.
   - Website `/home-schooling` → the calculator and package cards show; "Enquire for 3
     children" opens the enquiry with the package and count filled in.
   - Upload a file over 50 MB (e.g. an assessment video) → accepted.

---

## This release (22 Sep 2026) — Rich text descriptions everywhere; per-module collaborator access

**Built and packaged for both Dev and Live this pass** (both portal builds below). **No website
changes this release** — `digifunzi-landing` untouched, its zips in `Guide/dev/` and
`Guide/live/` are unchanged from the 18 Sep release. Verify on Dev first as usual before treating
Live's zips as safe to upload.

Three new migrations (auto-apply on Restart), **none destructive** — two widen existing `varchar`
description columns to `text` (nullable, additive), one adds a nullable JSON column. Backend +
portal frontend change; no website change.

### New migrations

| Migration | Does | Existing rows |
|---|---|---|
| `20260922090000_widen_curriculum_framework_descriptions_to_rich_text.js` | Widens `description` on `age_categories`, `assessment_types`, `evidence_types`, `pathways`, `performance_bands` from `varchar` to `text` | unchanged — existing plain-text values carry over as-is |
| `20260922100000_widen_more_descriptions_to_rich_text.js` | Same widening for `curricula.description`, `learning_hubs.description`, `pathway_templates.description` | unchanged |
| `20260922110000_add_allowed_modules_to_users.js` | Adds nullable `allowedModules` JSON column to `users` | unchanged — every existing user (including existing collaborators) gets `NULL`, treated as "full access" everywhere it's read |

### What changed

1. **Rich text (TipTap) for ~16 description fields across the app**, replacing plain `<textarea>`
   inputs end to end (server validation, DB columns, edit forms, read-only displays): curricula,
   pathways, age categories, performance bands, assessment types, evidence types, course modules,
   competencies, pathway templates, learning hubs, inventory items, competitions (including
   per-track descriptions), and bootcamps.
2. **Table and image insertion added to both rich-text editor components** (`RichTextEditor.jsx`
   in the assessments module and the courses module — client can't share code between feature
   folders, so both got the same toolbar additions independently).
3. **Pathways tab decluttered.** `CompetenciesPage.jsx`'s previously-separate "Courses" and
   "Course Thresholds" lists are merged into one list — same information, one place to look
   instead of two redundant ones.
4. **Collaborator access is now per-module, not all-or-nothing.** A collaborator previously got
   full tenant edit access (every module except delete) or nothing. An admin can now grant/revoke
   access to specific modules — curriculum, courses, assessments, learning hubs, classes,
   learners, teachers, competitions/bootcamps, attendance, timetable, settings, reports,
   notifications — at invite time or by editing an existing collaborator afterwards, enforced by
   `scope.middleware.js`'s `attachOwnRecords` ahead of the existing role-aliasing check. Changes
   take effect on that collaborator's very next request — no re-login needed. Delete stays
   blocked for collaborators everywhere, unchanged.
5. **Existing collaborators are not locked out.** `users.allowedModules` is `NULL` for every
   collaborator invited before this release, and `NULL` (as opposed to an empty array) is treated
   as "every module" throughout — both server (`collaborator.service.js`) and the middleware check.
   Only a newly-invited or newly-edited collaborator from here on gets an explicit array.
6. **New `PATCH /admin-tools/collaborators/:id`** to edit an existing collaborator's allowed
   modules, plus the matching edit-access UI in `CollaboratorsPanel.jsx`; the sidebar
   (`Sidebar.jsx`) now hides nav entries for modules a collaborator wasn't granted.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — includes all three migrations above. `curriculum.validation.js`,
`competency.validation.js` (both the competency-framework and settings copies),
`learning-hub.validation.js`, `bootcamp.validation.js`, `competition.validation.js`, and
`pathway-template.validation.js` widen their `description` Zod schemas to accept rich-text HTML.
New `server/src/modules/admin-tools/module-registry.js` (canonical list of valid module keys,
mirrored — not shared — on the client); `user.model.js`, `collaborator.controller.js`,
`collaborator.service.js`, and `collaborator.routes.js` add `allowedModules` read/write and the
new `PATCH .../collaborators/:id` route; `scope.middleware.js`'s `attachOwnRecords` gains the
per-module enforcement check; `auth.middleware.js` touched to thread the allowlist through.
**No env change.**

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-BylTYHVn.js`** / CSS `index-CPRP9smp.css` (unchanged CSS
hash).
Live build (`npm run build:live`): **`index-BMVbLXe4.js`** / same CSS.
Changed: both `RichTextEditor.jsx`/`RichContent.jsx` pairs (assessments module + courses module)
gain table/image insertion; edit forms and read-only display components across curriculum,
courses, competitions, bootcamps, learning hubs, settings/competencies, settings/inventory, and
settings/pathway-templates switch their description field to the rich-text editor/viewer;
`CompetenciesPage.jsx` (merged Courses/Course Thresholds list); `Sidebar.jsx` (module-scoped nav),
`CollaboratorsPanel.jsx` (edit-access UI), `useCollaborators.js` + `collaboratorsApi.js` (PATCH
call), new `moduleRegistry.js` (client-side mirror of the server's module key list).

### Website

No website changes this release — `digifunzi-landing` untouched. `Guide/dev/africa-digifunzi-com-dist.zip`
and `Guide/live/africa-digifunzi-com-dist.zip` are unchanged from the 18 Sep 2026 release; do not
re-upload them as part of this pass.

### Deploy order

1. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart**. Check the app log: three
   migrations should apply cleanly (or fewer, if any already ran).
2. **Portal** `assets.zip` + `index.html` — Dev's from `Guide/dev/`, Live's from `Guide/live/`
   (different JS hash, don't cross them).
3. **No website step this release.**
4. **Verify:**
   - Open any of the converted description fields (e.g. a curriculum, a course module, a
     competency, a pathway template, an inventory item) → confirm the rich-text editor loads →
     apply bold, insert a table, and insert an image → save → reload the page → confirm all three
     persisted and render correctly in the read-only view.
   - On the Pathways tab, confirm there's a single merged course list (no separate "Course
     Thresholds" list alongside it).
   - As an admin, invite a new collaborator and grant only 2–3 modules (e.g. curriculum,
     classes) → log in as that collaborator → confirm the sidebar shows only the granted modules'
     nav entries → call an API endpoint for a module **not** granted directly (e.g. `curl` a
     settings or reports endpoint with that collaborator's token) → confirm it 403s.
   - Edit that collaborator's allowed modules (add or remove one) → without logging out, confirm
     the sidebar/API access reflects the change on the very next request.
   - If a collaborator invited before this release exists in the test DB, log in as them → confirm
     they still have full access to every module (not locked out by the new `NULL`-defaults-to-
     full-access rule).
   - Confirm delete actions are still blocked for a collaborator in every module, unchanged from
     before.

---

## This release (18 Sep 2026) — Hub-visit billing auto-invoices; module descriptions; survey assessments

**Built and packaged for both Dev and Live this pass** (both portal builds below), plus the
website. Verify on Dev first as usual before treating Live's zips as safe to upload.

Two new migrations (auto-apply on Restart), neither destructive. Backend + portal frontend
(Dev + Live) + website all change.

### New migrations

| Migration | Does | Existing rows |
|---|---|---|
| `20260918090000_add_description_to_course_modules.js` | Adds nullable `description` text column to `course_modules` | unchanged — every existing module gets null |
| `20260918100000_add_survey_assessment_type.js` | Widens `assessments.type` enum to add `"survey"` (raw `ALTER TABLE ... MODIFY`, same technique as `20260916110000`'s invoice-type widening) | unchanged |

### What changed

1. **Hub visits bill automatically, the instant they're logged.** Previously, logging a visit
   left it "unbilled" until a separate "Generate charges" step ran. Now `hub-visit.service.js`'s
   `logVisit` resolves the learner's guardian payer and, when found, creates + issues a
   `hub_usage` invoice for that one visit in the same transaction that creates the visit row —
   no more waiting on a batch step for the common case. A visit still logs successfully and stays
   `unbilled` when no guardian is on file yet (or the space is free); "Generate charges" remains
   as the fallback/catch-up path for those.
2. **Hub visit line items show the learner's class/course context**, not just the space and
   date — e.g. "Desk – 2026-09-18 – Robotics Bootcamp (Code Foundations 2)" — resolved from the
   learner's hub enrollment (`learner_hub_links.classId` → `classes` →
   `class_course_teacher_links` → `courses`). `learner.service.js`'s `getAllLearners` now merges
   `className`/`courses[]` onto every learner it returns, batched per distinct class rather than
   per learner.
3. **HubFinanceTab restyled** to match Billing's own stat-tile/searchable-list conventions
   (icon-boxed stat tiles, search + status filter on the visits list, a real `StatusPill`-style
   badge) instead of its previous plain flat cards.
4. **Admin's embedded hub-finance view is now read-only.** The admin sees the same revenue
   summary and visits log on a hub's own page, but "+ Log a visit," "Generate charges," and
   per-row "Delete" are hidden — those actions belong to the hub operator's own login
   (`HubFinanceTab`'s new `readOnly` prop, passed only from `LearningHubViewPage.jsx`;
   `BillingPage.jsx`'s hub-login view is unchanged, full control).
5. **An invoiced visit row links straight to its invoice.** `listVisits` now resolves each
   visit's `invoiceItemId` to its real `invoiceId` in one batched lookup
   (`BillingModel.findItemsByIds`, the reverse of the existing `findItems`), so clicking an
   "Invoiced" row opens the standard invoice detail page instead of just showing a status pill.
6. **"Select all" in the Log a Visit learner picker**, scoped to whatever the search currently
   shows; toggles to "Clear all" once everything visible is checked.
7. **Course modules can carry a description.** The course builder's module rows get an inline
   expandable textarea (click "+ Description" / "Description" to open, saves on blur) for what
   that module covers; the "New Module" modal gained the same field for a module's initial
   description.
8. **New "survey" assessment type — ungraded self-reflection.** A learner rates their own
   understanding of a concept on a scale; it's a flat list of rating questions (no sections), and
   it never contributes a score: `grading.utils.js`'s `requiresManualGrading`/`computeMaxScore`
   both short-circuit for `type === "survey"`, so a submission releases instantly instead of
   sitting in a grading queue, with `maxScore: 0`. Its questions can still be tagged to competency
   indicators through the existing generic `assessment_competency_links` join table — no
   type-specific wiring needed there. Two learner-facing spots that would otherwise show a
   survey's "0/0" as if it were a failing grade were fixed: the assessment-complete screen (shows
   "Responses recorded · Not graded" instead) and the dashboard's "Recently Graded" list (surveys
   excluded, since they're never actually graded).

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — includes both migrations above. `hub-visit.service.js`'s `logVisit` now
invoices inline (new `HubVisitInternal.invoiceVisitImmediately`/`resolvePayerForLearner`
helpers) and `listVisits` attaches `invoiceId`; `billing.model.js` gains `findItemsByIds`;
`learner.service.js`'s `getAllLearners` merge gains `className`/`courses[]`.
`assessment.validation.js`/`builder.constants.js` add the `"survey"` assessment type + its own
`SURVEY_ITEM_KINDS`/`BUILDER_REGISTRY` entry (flat list, no sections);
`grading.utils.js` never requires manual grading or counts a max score for it.
`course.validation.js`'s module schema gains `description`. **No env change.**

### Portal frontend (`assets.zip` + `index.html`)

Dev build (`npm run build`): **`index-B2JAni57.js`** / CSS `index-CPRP9smp.css` (unchanged CSS
hash).
Live build (`npm run build:live`): **`index-CPgLoQ03.js`** / same CSS.
Changed: `HubFinanceTab.jsx` (restyle + `readOnly` mode), `LogVisitModal.jsx` (select-all,
learner class/course context, post-log summary reflects auto-invoicing instead of asking
"bill now?"), `useHubVisits.js` (invalidates `["billing"]` on log too), `LearningHubViewPage.jsx`
(passes `readOnly`), `AddModuleModal.jsx` + `CourseViewPage.jsx` (module description),
`AssessmentBuilderPage.jsx` + `AssessmentsPage.jsx` + `AssessmentContent.jsx` +
`assessment.schema.js` (survey type throughout the builder/list/detail UI),
`AssessmentDetailPage.jsx` + `DashboardPage.jsx` (survey-aware score display, learner portal).

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- Clicking a "Running at" hub card on a bootcamp's public page now previews that hub in place in
  the sticky sidebar (toggles closed on a second click) instead of navigating to a separate page
  and back. New `HubPreviewCard.jsx`; the old `/bootcamps/:slug/hubs/:hubId` page and route are
  left in place, unused by this entry point but still reachable as a direct link.
- "Take the diagnostic" moved out of the price/booking card to sit next to the expanded
  pathway's own name in "Pathways in this bootcamp," instead of a generic sidebar shortcut.
- **Built with `npm run deploy:build`.** First prerender pass hit the same recurring transient
  network blip earlier releases have logged (`fetch failed` on `/api/public/pathways` and
  `/api/public/store`) and fell back to 19/19 routes with those two detail-URL groups missing;
  the second automatic pass (part of `deploy:build`'s own double build) reached the API cleanly
  and produced a full prerender — **28/28 routes**, sitemap with all 29 URLs (9 static, 10
  pathways, 1 project, 1 store item, 5 bootcamps, 3 competitions). No fallback needed in the end.
- No new env var.

### Deploy order

1. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart**. Check the app log: two
   migrations should apply cleanly (or fewer, if either already ran).
2. **Portal** `assets.zip` + `index.html` — Dev's from `Guide/dev/`, Live's from `Guide/live/`
   (different JS hash, don't cross them).
3. **Website** `africa-digifunzi-com-dist.zip` from `Guide/dev/` → the `africa.digifunzi.com`
   document root.
4. **Verify:**
   - Log a visit at a non-school hub for a learner with a guardian email on file → confirm it
     shows "Invoiced" immediately (no separate "Generate charges" step needed) → click that row →
     confirm it opens the real invoice detail page.
   - Log a visit for a learner enrolled in a bootcamp class at that hub → confirm the resulting
     invoice's line item description includes the class/course, not just the space and date.
   - Log a visit for a learner with no guardian email → confirm it still logs, stays "Unbilled",
     and "Generate charges" still picks it up.
   - As admin, open a non-school hub's own page → confirm the Finance section shows stats/visits
     but no "Log a visit"/"Generate charges"/"Delete" controls; log in as that hub's own account →
     confirm all three are present there.
   - In a course's builder, add a description to a module → reload → confirm it persisted; create
     a new module with a description in one step.
   - Create a new assessment → confirm "Survey" appears as a type choice → build one with a
     rating-scale question tagged to a competency indicator → issue it to a learner → take it →
     confirm it submits straight to "graded" with no teacher grading step, and the learner's
     complete screen reads "Responses recorded · Not graded" rather than a score → confirm it does
     **not** appear in the learner dashboard's "Recently Graded" list.
   - On the public site, open a bootcamp with hub offerings → click a "Running at" hub card →
     confirm its details preview in the sidebar in place (no navigation) → click again → confirms
     it closes.
   - Expand a pathway under "Pathways in this bootcamp" that has a diagnostic assigned → confirm
     "Take the diagnostic" appears next to that pathway's name, not in the price/booking card.

---

## This release (16 Sep 2026) — Bootcamp diagnostics rebuilt per-pathway

**Verified on Dev; folded into the 18 Sep 2026 cumulative deploy to Live** — this release shipped to Dev on its own at the time, then rode along with everything since to Live in one combined pass rather than getting its own separate Live deploy.

Two new migrations (auto-apply on Restart), **one destructive** (drops the whole-bootcamp
diagnostic table — see below). Backend + portal frontend (3 files) + website all change.

### New migrations

| Migration | Does | Existing rows |
|---|---|---|
| `20260917100000_add_pathway_diagnostics_to_bootcamps.js` | Adds nullable `pathwayDiagnostics` JSON column to `bootcamps` — an array of `{ pathwayId, assessmentId }`, one diagnostic per pathway instead of one for the whole bootcamp | unchanged — every existing bootcamp gets null |
| `20260917110000_drop_public_bootcamp_diagnostic.js` | **Destructive.** Drops `bootcamps.diagnosticAssessmentId` / `bootcamps.publicDiagnosticEnabled` and the entire `public_bootcamp_diagnostic_attempts` table | ⚠️ any logged whole-bootcamp diagnostic attempts are lost — see below |

⚠️ **`20260917110000` is destructive and not reversible in data, only in shape.** Its `down()`
recreates the two columns and the `public_bootcamp_diagnostic_attempts` table empty — it does
**not** restore any attempt rows that existed before the drop. This table never existed on Live (the whole-bootcamp diagnostic never shipped there before being superseded by the per-pathway version), so there is nothing to back up on Live specifically for this one — its own `20260914130100` create migration and this drop both apply in the same cumulative Restart, net effect: the table never persists on Live.

### What changed

1. **Diagnostic assignment moves from the bootcamp to each pathway in it.** A bootcamp bundling
   multiple pathways (e.g. Robotics + Coding) previously offered one diagnostic assessment for
   the whole bootcamp. It now assigns a diagnostic per pathway (`bootcamps.pathwayDiagnostics`),
   so each pathway in the bundle can use its own placement quiz — or none.
2. **The standalone whole-bootcamp public diagnostic is gone.** The entire
   `server/src/modules/public-site/public-bootcamp-diagnostic.*` module (service, controller,
   routes, validation, attempt model) is deleted, along with its route mount in `app.js`. There is
   no longer a `GET /api/public/bootcamps/:idOrSlug` `diagnostic` field — it's replaced by a
   `pathwayDiagnostics[]` array resolved onto the public bootcamp payload.
3. **Website reuses the existing per-pathway diagnostic flow instead of a parallel one.** The
   bootcamp detail page's "Take the diagnostic" entry point now only appears for whichever
   pathway is currently expanded under "Pathways in this bootcamp," and links to the pathway's
   own `/pathways/:slug/diagnostic?bootcamp=:slug` route (passing bootcamp context through) rather
   than a bootcamp-specific diagnostic page.
4. **Bootcamp enrollment survives the move.** Reached from a bootcamp's pathway diagnostic report,
   the report's next-steps panel swaps its generic "enroll in this pathway" CTA for the bootcamp's
   own auto-provisioned-account enrollment (`BootcampEnrollForm` rendered inline), so "take the
   diagnostic → enroll" still works as one flow.
5. **Enrollment success screen now shows the password, not just the username.** Previously only
   the auto-generated login email was shown after enrolling; the password the learner typed at
   signup (captured client-side at submit — the API never returns it) is now shown alongside it,
   since it's typed once and never surfaced again otherwise.
6. **Sidebar "From X" price is now scoped to the expanded pathway.** Previously the bootcamp detail
   page's sidebar always showed the bootcamp's overall cheapest priced item regardless of which
   pathway's roadmap was open; it now shows that pathway's own cheapest item, falling back to the
   bootcamp-wide cheapest when no pathway is expanded.
7. **`CoursePricingRoadmap` restyled** to match the plain pathway roadmap's look (bigger thumbnail,
   unboxed steps, number-bubble rail, "Start here"/"Finish" labels, lighter module-pricing rows)
   instead of its previous bordered-card style. This component is also used by the Competition
   detail page's "Course pricing" section, so that page's look changes too as a side effect.
8. **`BootcampPathwayCard` tolerates a diagnostic-only pathway** (zero priced courses — e.g. a
   whole-bootcamp-priced bootcamp that still assigns a per-pathway diagnostic) — shows a plain card
   without the course-count kicker instead of a misleading "0-course pathway."

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — includes both migrations above; `bootcamp.model.js` reads/writes
`pathwayDiagnostics` through the existing JSON-column helpers; `bootcamp.service.js` validates
each `{ pathwayId, assessmentId }` pair against the bootcamp's own `pathwayIds` and the
assessment's existence; `bootcamp.validation.js` gets the matching Zod shape.
`public-bootcamp.service.js` resolves `pathwayDiagnostics` onto the public payload as
`pathwayDiagnostics[]` and no longer returns a `diagnostic` field. The whole
`modules/public-site/public-bootcamp-diagnostic.*` module and its `app.js` route mount are
deleted. `knexfile.js` at the app root as always. **No env change.**

### Portal frontend (`assets.zip` + `index.html`)

Only three files changed — the bootcamp builder/view pages, updated for per-pathway diagnostic
assignment instead of one bootcamp-wide picker:
- `BootcampViewPage.jsx` — the diagnostic panel now lists one diagnostic per pathway instead of a
  single bootcamp-wide assessment picker.
- `CreateBootcampPage.jsx` — same, in the create/edit form: pick a diagnostic assessment per
  pathway once pathways are selected.
- `bootcamp.schema.js` — Zod shape updated from `diagnosticAssessmentId`/`publicDiagnosticEnabled`
  to `pathwayDiagnostics: [{ pathwayId, assessmentId }]`.

Dev build (`npm run build`): **`index-C5q4K92J.js`** / CSS `index-CPRP9smp.css` (unchanged CSS
hash — no stylesheet changes this release).
Live build (`npm run build:live`): **`index-bPKfcwsb.js`** / same CSS.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- Deleted: `BootcampDiagnosticPage.jsx`, `BootcampDiagnosticReportPage.jsx`,
  `useBootcampDiagnostic.js`, `BootcampNextStepsPanel.jsx`, and their routes in
  `src/routes/routes.jsx` + the matching `publicApi` methods in `src/services/api.js`.
- `BootcampDetailPage.jsx`'s sidebar now shows a diagnostic button only for the pathway currently
  expanded under "Pathways in this bootcamp" (via `?bootcamp=:slug` passthrough), linking to
  `/pathways/:slug/diagnostic?bootcamp=:slug` instead of a bootcamp-specific diagnostic route.
- `DiagnosticPage.jsx` reads that `?bootcamp=` param and passes bootcamp context down to
  `NextStepsPanel.jsx`, which — when it has bootcamp context — renders `BootcampEnrollForm` inline
  in place of its normal generic pathway-enroll CTA.
- `BootcampEnrollForm.jsx`'s success screen now also shows the password the learner typed (captured
  client-side at submit, since the API never returns it) alongside the existing username.
- `BootcampDetailPage.jsx`'s sidebar "From X" price now scopes to whichever pathway is currently
  expanded, falling back to the bootcamp-wide cheapest item when none is selected.
- `CoursePricingRoadmap.jsx` restyled to match the plain pathway roadmap (bigger thumbnail,
  unboxed steps, number-bubble rail, lighter pricing rows) — also affects the Competition detail
  page's "Course pricing" section, which shares this component.
- `BootcampDetailPage.jsx` section headings/spacing lightened generally (smaller `SectionHeading`
  helper, more breathing room between sections) — a minimalism pass, not a functional change.
- `BootcampPathwayCard.jsx` now tolerates a pathway with zero priced courses.
- **Built with `npm run deploy:build`.** The first prerender pass hit a transient network blip
  (`fetch failed` on `/api/public/{projects,pathways,store,bootcamps,competitions}`, matching the
  same recurring pattern earlier releases have hit) and fell back to 10 static/already-known
  routes only; `deploy:build`'s own second `npm run build` (it runs `build` twice — see
  `package.json`) re-ran the same prerender pass immediately after and this time reached the API
  cleanly, producing a full prerender — **29/29 routes written**, sitemap with all 29 URLs (9
  static, 10 pathways, 1 project, 1 store item, 5 bootcamps, 3 competitions). No fallback needed
  in the end; noting the transient failure here only because it's the same known flaky pattern
  documented in earlier releases, in case a future build only gets one pass and needs the
  documented `vite build` + standalone `generate-sitemap.js` fallback.
- No new env var.

### Deploy order

1. **(Recommended) Take a `mysqldump` backup** — `20260917110000` drops a table
   (`public_bootcamp_diagnostic_attempts`) and two columns.
2. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart**. Check the app log: two
   migrations should apply cleanly (or fewer, if `20260917100000` already ran).
3. **Portal** `assets.zip` + `index.html` — Dev's from `Guide/dev/`, Live's from `Guide/live/`
   (different JS hash, don't cross them).
4. **Website** `africa-digifunzi-com-dist.zip` from `Guide/dev/` → the `africa.digifunzi.com`
   document root.
5. **Verify:**
   - In the portal, create or open a bootcamp that bundles 2+ pathways → in the builder, confirm
     each pathway gets its own diagnostic-assessment picker (not one picker for the whole
     bootcamp) → assign a different diagnostic to each → save → reopen the view page → confirm
     each pathway shows its own assigned diagnostic.
   - Visit that bootcamp's public page → expand one of its pathways under "Pathways in this
     bootcamp" → confirm a "Take the diagnostic" entry appears for that pathway (and disappears
     when you collapse it / expand a different one).
   - Take that pathway's diagnostic from the bootcamp page → confirm the report page still shows
     the bootcamp's own enroll flow (not the generic pathway-enroll CTA) → enroll → confirm the
     success screen shows both a username **and** the password you typed.
   - Confirm the sidebar's "From X" price changes depending on which pathway is expanded, and
     falls back to the bootcamp-wide cheapest price when none is expanded.
   - Open a bootcamp or competition's "Course pricing" section → confirm the roadmap now matches
     the plain Pathway page's unboxed, number-bubble style rather than the old bordered cards.
   - `curl https://nodeapp.digifunzi.com/api/public/bootcamps/<slug>` → confirm the response has a
     `pathwayDiagnostics` array and **no** `diagnostic` field.

---

## This release (15 Sep 2026, fourth follow-on) — bootcamp enrollment hub picker · pathway courses as cards

**Verified on Dev; folded into the 18 Sep 2026 cumulative deploy to Live** — this release shipped to Dev on its own at the time, then rode along with everything since to Live in one combined pass rather than getting its own separate Live deploy.

No new migrations. Backend + website change; portal frontend unchanged (no `assets.zip` rebuild
needed this pass).

### What changed

1. **Bootcamp enrollment: hub picker restored.** A bootcamp that runs at more than one hub
   (`bootcamp_hubs`) previously auto-enrolled every visitor into whichever offering was created
   earliest, with no way to choose. `BootcampEnrollForm.jsx` now shows a "Choose a hub" step
   (same visual pattern as the existing Pathway-enrollment hub wizard) before the login-setup
   step, whenever the bootcamp has more than one hub run; a single-hub or no-hub bootcamp skips
   straight to the existing single-screen form, unchanged. The chosen `hubId` is validated
   server-side against the bootcamp's own offerings before enrolling.
2. **Bootcamp "Pathway courses" section redesigned as clickable cards.** Previously every
   pathway's full course roadmap rendered stacked and always-expanded on the bootcamp detail
   page — including, inconsistently, an "ungrouped" (pathway-less) courses section that showed
   its roadmap by default while grouped pathways got no equivalent treatment. Now every course
   group (named pathway, or "Other courses" for the ungrouped case) shows as a card in a grid,
   matching the public Pathways page's card style; clicking a card reveals just that group's
   roadmap in place with a "Back to pathways" control.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — `bootcamp-enrollment.validation.js` accepts an optional `hubId`;
`bootcamp-enrollment.service.js`'s `resolveBootcampOffering` enrolls into the visitor's chosen
hub when given (400 if it isn't one of the bootcamp's actual offerings), falling back to the
previous earliest-offering auto-pick when omitted. **No env change, no new migration.**

### Portal frontend (`assets.zip` + `index.html`)

**Unchanged this release** — `client/` was not touched. Skip re-uploading if the currently
deployed portal build is already current.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- New `BootcampPathwayCard.jsx` (`src/components/cards/`); `BootcampDetailPage.jsx`'s "Pathway
  courses" section now renders a card grid with in-place reveal instead of an always-expanded
  stack.
- `BootcampEnrollForm.jsx` gets the new hub-choice step (fetches the bootcamp's `upcomingRuns`
  via the existing `usePublicBootcamp` hook — no new endpoint needed).
- **Built with `npm run deploy:build`, but the prerender step failed on `/competitions`
  (Puppeteer navigation timeout) three consecutive attempts** — same transient pattern as
  several earlier releases, confirmed not an API issue (`curl` against every `/api/public/*`
  endpoint returned 200 throughout, in ~20ms). Shipped via the documented fallback: `vite build`
  (already succeeded) + a standalone `node scripts/generate-sitemap.js` run against the partial
  `dist/` (prerendering had already written `/`, `/pathways`, `/projects` before the
  `/competitions` timeout aborted the rest) + `npm run package`. Sitemap has 9 static URLs only
  — no per-slug pathway/project/store/bootcamp/competition detail URLs this pass. Every page is
  still fully functional for visitors (client-side rendering, real data) — this only affects the
  pre-baked SEO snapshot. **Recommended:** re-run `npm run deploy:build` once convenient to
  restore full prerendering + a complete sitemap.

### Deploy order

1. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart**. No migrations to check
   this time.
2. **Website** `africa-digifunzi-com-dist.zip` from `Guide/dev/` → the `africa.digifunzi.com`
   document root. (Portal unchanged — no redeploy needed.)
3. **Verify:**
   - Find (or create) a bootcamp with 2+ hub offerings → take its diagnostic → click "Enroll
     now" → confirm a "Choose a hub" step appears before the login fields, listing each hub with
     its dates → pick one → submit → confirm the learner lands in that hub's class (not always
     the earliest-created one).
   - Confirm a single-hub bootcamp's enroll form is unchanged (no hub step, straight to details).
   - Open a bootcamp with priced courses on the public site → confirm "Pathway courses" shows a
     card grid (no roadmap expanded by default) → click a card → confirm only that pathway's
     roadmap appears, with a "Back to pathways" button that returns to the grid.
   - If that bootcamp has any courses not tied to a pathway, confirm they show under an "Other
     courses" card rather than always-visible below the grid.

---

## This release (15 Sep 2026, third follow-on) — "Pathway pricing" renamed to "Pathway courses"

Website-only. **No backend or portal change — `backend-deploy.zip` and `assets.zip`/`index.html`
are unchanged from the previous release.**

### What changed

The bootcamp detail page's course-pricing section heading reads "Pathway courses" instead of
"Pathway pricing" (the previous follow-on's rename). Matching cross-references updated in the
enrollment confirmation's "see the ... section" note and `CoursePricingRoadmap.jsx`'s doc comment.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- **Built with a full prerender pass** (`npm run deploy:build`) — the first `deploy:build` attempt
  and one retry both failed partway through with a Puppeteer navigation timeout on `/competitions`
  (the API itself was healthy throughout — `curl` against every `/api/public/*` endpoint returned
  200 the whole time), same transient pattern earlier releases hit. A third prerender pass
  succeeded cleanly: 29/29 routes, full sitemap.

### Deploy order

1. **Website** `africa-digifunzi-com-dist.zip` from `Guide/dev/` → the `africa.digifunzi.com`
   document root. (Backend/portal unchanged — no redeploy needed for those.)
2. **Verify:** open any bootcamp with priced courses on the public site → confirm the section
   heading reads "Pathway courses".

---

## This release (15 Sep 2026, second follow-on) — Pathway-scoped bootcamps · hub detail page · self-chosen enrollment login

**Verified on Dev; folded into the 18 Sep 2026 cumulative deploy to Live** — this release shipped to Dev on its own at the time, then rode along with everything since to Live in one combined pass rather than getting its own separate Live deploy.

One new migration (auto-applies on Restart, not destructive). Backend + portal frontend +
website all change.

### New migration

| Migration | Does | Existing rows |
|---|---|---|
| `20260915090000_add_pathway_ids_to_bootcamps.js` | Adds nullable `pathwayIds` JSON column to `bootcamps` | unchanged — every existing bootcamp keeps showing every pathway under its curriculum, same as before this column existed |

### What changed

1. **Bootcamps can scope which pathways they run.** A curriculum can carry several pathways and
   not every one is relevant to a given bootcamp (e.g. a robotics camp built on a curriculum that
   also has an unrelated digital-literacy pathway). The bootcamp create/edit form gets a pathway
   checklist under the curriculum picker; leaving all unchecked means "every pathway," the
   pre-existing behaviour. When scoped, the course-pricing picker and the public site's
   "Pathway pricing" section (renamed from "Course pricing") only show the selected pathways'
   courses.
2. **Each "Running at" hub gets its own detail page** instead of a popup —
   `/bootcamps/:slug/hubs/:hubId` (new `GET /api/public/hubs/:id`) shows a photo gallery,
   description, amenities grouped into categories (Connectivity, Workspace, Food, Facilities) as
   icon cards, operating hours, contact info, and bookable spaces with capacity/pricing. The
   "Running at" list is now a responsive 2-column grid.
3. **Bootcamp enrollment: the learner picks their own username + password**, replacing the
   auto-generated `firstname.lastname@digifunzi.com` login and 8-digit temporary password. Uses
   the same learner-own-login mechanism (`setOrCreatePasswordByUsername`) the admin's own
   learner-portal-login field already uses. The enrollment response now returns `learnerUsername`
   instead of a one-time-reveal password — nothing new to show the visitor since they set it
   themselves.
4. **Fixed overlapping sections in the downloaded diagnostic PDF.** Two compounding bugs: native
   `<details>`/`<summary>` collapse isn't reliably respected by html2canvas (it painted every
   closed competency's indicator rows into the capture regardless), and the PDF's page-break
   slicing cut purely by pixel height with no regard for row boundaries. Competency rows are now
   controlled `<div>` + React state instead of `<details>`; every atomic section is marked
   `data-pdf-block` so page breaks land only in the gaps between blocks, never through one.
5. **Admin nav "Programs" renamed to "Events"** — the route (`/events`) and module code were
   already named that; only the displayed label lagged.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — adds the migration above, `pathwayIds` handling in `bootcamp.model.js` /
`bootcamp.service.js` / `bootcamp.validation.js`, `resolveCoursePricing`'s new `pathwayIds`
filter in `shared/utils/public-content.js`, the new `GET /api/public/hubs/:id` route
(`public-bootcamp.controller.js` / `public-bootcamp.service.js`'s `getHub` / `public-site.routes.js`),
and the username/password rewrite of `bootcamp-enrollment.service.js` /
`bootcamp-enrollment.validation.js` (deletes the now-unused `shared/utils/credential-generator.js`).
**No env change.**

### Portal frontend (`assets.zip` + `index.html`)

- Dev build (`npm run build`): **`index-DSxT2Y_L.js`** / CSS `index-CPRP9smp.css` (unchanged CSS
  hash).
- Live build (`npm run build:live`): not yet built for this release — build it before deploying
  to Live.
- Changed: Bootcamp create/edit form's new pathway checklist under the curriculum picker
  (`CreateBootcampPage.jsx`), `CoursePricingField.jsx`'s new `pathwayIds` scoping; sidebar nav
  "Programs" → "Events", plus the matching page title and breadcrumb back-links.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- New `/bootcamps/:slug/hubs/:hubId` hub detail page (`HubDetailPage.jsx`), replacing the old
  hub-detail popup; "Running at" list now a 2-column grid.
- `BootcampDetailPage.jsx`: "Course pricing" → "Pathway pricing", small "Curriculum" label added
  above the curriculum name.
- `BootcampEnrollForm.jsx`: username/password/confirm-password fields replace the old
  auto-generated-credential reveal on success.
- `DiagnosticReport.jsx` / `reportPdf.js`: the PDF overlap fix above.
- **Built with a full prerender pass** (`npm run deploy:build`) — `nodeapp.digifunzi.com` was
  reachable from the build environment this time. 29/29 routes prerendered cleanly, sitemap
  includes all pathway/project/store/bootcamp/competition detail URLs.

### Deploy order

1. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart**. Check the app log: one
   migration should apply cleanly (or none, if it already ran).
2. **Portal** `assets.zip` + `index.html` from `Guide/dev/`.
3. **Website** `africa-digifunzi-com-dist.zip` from `Guide/dev/` → the `africa.digifunzi.com`
   document root.
4. **Verify:**
   - `curl <api>/api/public/hubs/<some-hub-id>` → returns a hub profile (description, amenities,
     operatingHours, spaces) or 404 for an unknown/inactive/foreign-tenant id.
   - Open a bootcamp with hub offerings on the public site → click a hub in "Running at" → confirm
     it navigates to its own page (not a popup) with amenities grouped into labeled sections.
   - In the portal, edit a bootcamp linked to a curriculum with 2+ pathways → check one pathway →
     save → confirm the public bootcamp page's "Pathway pricing" section only shows that
     pathway's priced courses.
   - On a bootcamp's public diagnostic report, click "Enroll now" → confirm the form asks for a
     username + password (not just parent/learner details) → submit → confirm login with that
     username/password succeeds.
   - Take a diagnostic with several competencies → download the PDF → confirm no overlapping/
     garbled rows, including when the report spans more than one page.
   - In the portal, confirm the sidebar nav item reads "Events" (not "Programs") and the Events
     list page's title and breadcrumbs match.

---

## This release (15 Sep 2026, follow-on) — Bootcamp price resolves across all three pricing modes

**Verified on Dev; folded into the 18 Sep 2026 cumulative deploy to Live** — this release shipped to Dev on its own at the time, then rode along with everything since to Live in one combined pass rather than getting its own separate Live deploy.

No new migrations. Backend + portal frontend + website all change (small).

### What changed

A bootcamp is priced exactly one of three ways: as a whole (`priceAmount`), by course
(`coursePricing[].priceAmount`), or — one level deeper — by individual module within a course
(`coursePricing[].modulePricing[]`). The bootcamp-enrollment feature shipped earlier today only
ever read `priceAmount`, so a bootcamp priced by course or module showed "Price to be confirmed"
everywhere, even though it was clearly priced.

New `shared/utils/bootcamp-pricing.js`'s `resolveEffectiveBootcampPrice(bootcamp)` picks whichever
mode is actually set and, for by-course/by-module, **sums every priced course or module into one
total** — enrollment always signs a learner into the whole bootcamp's hub+class, never a single
course, so a single total is what's actually owed regardless of pricing mode. Wired into all three
places a price is shown: the enrollment confirmation (website), the learner's "Account Suspended"
payment screen (portal), and the admin Enquiries list + "Mark paid" pre-fill (portal). Each now
also carries a `mode` flag, and the UI shows a small note when the total is a summed price rather
than one flat number.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — adds `shared/utils/bootcamp-pricing.js` and its use in
`bootcamp-enrollment.service.js`, `auth.service.js`'s `getPendingPayment`, and
`lead.service.js`'s `_resolveExpectedPayment`. **No env change, no new migration.**

### Portal frontend (`assets.zip` + `index.html`)

- Dev build (`npm run build`): **`index-BBGfr6oe.js`** / CSS `index-CPRP9smp.css` (unchanged CSS
  hash).
- Live build (`npm run build:live`): not yet built for this release — build it before deploying to
  Live.
- Changed: "Account Suspended" payment screen and Enquiries "Mark paid"/expected-amount lines both
  show a "summed from per-course/module pricing" note when applicable.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- `BootcampEnrollForm.jsx`'s confirmation screen shows the same note when the shown total is a
  summed price.
- **Built with `npm run deploy:build`, but `nodeapp.digifunzi.com` was unreachable from this build
  environment again** (same transient-network situation as the last two releases) — Pathways/
  Projects/Store/Bootcamps/Competitions shipped as SPA-only HTML; the 9 static routes plus the
  previously-known pathway/project/store detail pages still prerendered. Every page is still fully
  functional for visitors. **Recommended:** re-run `npm run deploy:build` from a machine with a
  working connection to `nodeapp.digifunzi.com` and re-upload once convenient.

### Deploy order

1. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart**. No migrations to check
   this time.
2. **Portal** `assets.zip` + `index.html` from `Guide/dev/`.
3. **Website** `africa-digifunzi-com-dist.zip` from `Guide/dev/` → the `africa.digifunzi.com`
   document root.
4. **Verify:**
   - Find (or create) a bootcamp priced by course or by module (not a whole-bootcamp price) →
     enroll on the website → confirm the confirmation screen shows a real total (the sum of its
     priced courses/modules), not "Price to be confirmed", with the "combines individually priced
     courses/modules" note.
   - Log in as that learner → confirm the "Account Suspended" screen shows the same total and note.
   - In the portal's Enquiries page, find that lead → confirm the expected-amount line and "Mark
     paid" pre-fill both show the same total, with the same note.
   - Spot-check a whole-priced bootcamp still shows its flat price with no note, and a bootcamp
     with no price configured in any mode still shows "Price to be confirmed" / no expected amount.

---

## This release (15 Sep 2026) — Bootcamp auto-enrollment with cash-payment gating · Hub Visits replaces Mentor Sessions

**Verified on Dev; folded into the 18 Sep 2026 cumulative deploy to Live** — this release shipped to Dev on its own at the time, then rode along with everything since to Live in one combined pass rather than getting its own separate Live deploy.

Seven new migrations (auto-apply on Restart), one destructive (drops the just-released
`mentor_sessions` table — see below). Backend + portal frontend + website all change.

### New migrations

| Migration | Does | Existing rows |
|---|---|---|
| `20260915060000_drop_mentor_sessions.js` | **Destructive.** Drops `mentor_sessions` (superseded by `hub_visits` below) | ⚠️ any logged mentor sessions are lost — this table shipped 14 Sep and was superseded by hub_visits before Live ever ran it, so nothing exists on Live to lose |
| `20260916090000_add_space_id_and_visit_fields.js` | Adds `id` to each `learning_hubs.spaces[]` JSON entry (in-place JSON update) and visit-related columns | unchanged — existing spaces get a generated id |
| `20260916100000_create_hub_visits.js` | New `hub_visits` table — a learner's logged visit to a non-school hub space (date, duration/units, computed amount) | n/a (new table) |
| `20260916110000_add_hub_usage_invoice_type.js` | Adds `hub_usage` to `billing_invoices.invoiceType` enum | unchanged |
| `20260916120000_backfill_space_ids.js` | One-time backfill — assigns an id to any `learning_hubs.spaces[]` entry that predates `20260916090000` | unchanged except the added ids |
| `20260917090000_add_pending_payment_to_learner_account_status.js` | Adds `pending_payment` to `learners.accountStatus` enum | unchanged |
| `20260917091000_add_bootcamp_enrollment_fields_to_leads.js` | Adds `learnerId`/`hubId`/`bootcampId`/`paidAmount`/`paidCurrency`/`paidAt`/`paidByUserId` (all nullable) to `leads` | unchanged — every existing lead gets nulls |

### What changed

1. **Bootcamp auto-enrollment.** A visitor completing a bootcamp diagnostic can now click
   "Enroll now" instead of just sending an enquiry: submitting their details immediately creates a
   real learner account (`firstname.lastname@digifunzi.com`, an 8-digit temporary password),
   enrolled straight into the bootcamp's own hub + class. The account can log in right away but is
   locked to a read-only "Account Suspended" screen (`accountStatus: "pending_payment"`) until an
   admin records the cash payment.
2. **Admin "Mark paid" on Enquiries.** A bootcamp-enrollment lead now shows what's owed (amount +
   hub, resolved from the bootcamp's own price) and a "Mark paid" action that records a real
   invoice + payment (`billing_invoices`/`billing_invoice_items`/`billing_payments`, invoice type
   `bootcamp`) and flips the learner to `accountStatus: "active"` in one transaction.
3. **Price shown everywhere it's owed.** The website's enrollment confirmation screen, the
   learner's "Account Suspended" screen on every login and page reload, and the admin Enquiries
   list all now show the same price/hub, sourced from the same place (the bootcamp's own
   `priceAmount`/`priceCurrency`) so the numbers can't drift apart.
4. **Self-service change password.** A learner locked to the payment screen (or anyone else) can
   change their password via a new `PATCH /api/auth/change-password` — needed since a temporary
   password is shown only once at enrollment.
5. **Hub/class collision fix.** Two bootcamps (or competitions) sharing the same curriculum
   couldn't run at the same hub — class uniqueness had no way to tell their cohorts apart. Each
   offering now stamps its own name as the class's `streamName`.
6. **Mentor Sessions replaced by Hub Visits.** Same purpose (logging what a non-school hub earns)
   but learners are now placed into a specific hub space (`spaceId`, optionally with a negotiated
   rate), visits are logged per space, and charges batch-generate into real invoices (a new
   `hub_usage` invoice type, only ever created this way, never by hand). Adds a cross-hub Revenue
   overview page (`/learning-hubs/revenue`, admin-only — a collaborator gets a 403 from the API).
7. **Programs list toolbar.** Competitions/Bootcamps list page gets a "Published only" filter and a
   sort dropdown (newest / start date / name), plus a clearer Live/Draft badge on each card.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — includes all seven migrations above, the new `modules/bootcamp-enrollment/*`
and `modules/hub-visits/*` (replacing `modules/mentor-sessions/*`, now deleted),
`shared/utils/credential-generator.js`, `resolveSuspension`'s new `"payment"` reason and
`getPendingPayment` in `auth.service.js`, and the `mark-paid` route on the existing
`/api/leads` router. `/api/hub-visits` and the new public
`/api/public/bootcamp-enrollments` routes mounted in `app.js`. `knexfile.js` at the app root as
always. **No env change.**

### Portal frontend (`assets.zip` + `index.html`)

- Dev build (`npm run build`): **`index-Cxdy4lje.js`** / CSS `index-CPRP9smp.css` (unchanged CSS
  hash — no stylesheet changes this release).
- Live build (`npm run build:live`): not yet built for this release — build it before deploying to
  Live.
- New: Enquiries page's "Mark paid" panel (pre-filled from the bootcamp's price) and expected-amount
  line; "Account Suspended" screen's payment-pending price panel + collapsible change-password card;
  Learning Hubs page's "Revenue" entry point and the new Hub Visits finance tab/pages replacing
  Mentor Sessions; Programs list's published-only filter/sort toolbar.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- New `BootcampEnrollForm.jsx`, rendered inline on the bootcamp diagnostic report when "Enroll now"
  is clicked (replaces the old "Enquire to book" full-page navigation). On success, shows the new
  login email, one-time temporary password, and the bootcamp's price/hub, with a link to
  `VITE_APP_URL` to log in.
- **New required env var: `VITE_APP_URL`** — the curriculum portal's own origin (Dev:
  `https://curriculum.digifunzi.com`, Live: `https://dcf.digifunzi.com`). Added to
  `.env.production` (Dev value) as part of this release; without it the "Go to login" button falls
  back to `http://localhost:5173`.
- **Built with `npm run deploy:build`, but `nodeapp.digifunzi.com` was unreachable from this build
  environment** (`fetch failed` on every `/api/public/*` list call, all retries exhausted) — same
  transient-network situation the 13 Sep release hit. The Pathways/Projects/Store/Bootcamps/
  Competitions sections (list + detail) shipped as SPA-only HTML; the 9 static routes + already-known
  pathway/project/store detail pages from the previous prerender's sitemap still prerendered fine.
  Every page is still fully functional for visitors — this only affects the pre-baked SEO snapshot.
  **Recommended:** re-run `npm run deploy:build` from a machine with a working connection to
  `nodeapp.digifunzi.com` and re-upload once convenient.

### Deploy order

1. **(Optional but recommended) Take a `mysqldump` backup** — one migration this release
   (`20260915060000`) drops a table.
2. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart**. Check the app log: seven
   migrations should apply cleanly (or fewer, if some already ran).
3. **Portal** `assets.zip` + `index.html` from `Guide/dev/`.
4. **Website** `africa-digifunzi-com-dist.zip` from `Guide/dev/` → the `africa.digifunzi.com`
   document root.
5. **Verify:**
   - On a bootcamp's public diagnostic report, click "Enroll now" → submit → confirm the response
     shows a new `@digifunzi.com` login, a temporary password, and the bootcamp's price/hub.
   - Log in with that new login → confirm you land on the "Account Suspended" (payment) screen and
     it shows the same price/hub; confirm a GET request works but any write returns 403
     `{code:"ACCOUNT_SUSPENDED", reason:"payment"}`.
   - In the portal's Enquiries page, find that lead → confirm it shows "Account created — awaiting
     KES X at <hub>" and a "Mark paid" panel pre-filled with that same amount → submit → confirm a
     "Paid" badge appears.
   - Log in as that learner again → confirm full access (no suspension screen).
   - Open a Learning Hub (non-school) → confirm "Revenue" appears on the Learning Hubs page and the
     hub's own Hub Visits tab lets you log a visit against a specific space and generate charges.
   - Try running two different bootcamps that share a curriculum at the same hub → confirm neither
     is blocked by a false "class already exists" collision.

---

## This release (14 Sep 2026) — Bootcamp diagnostic tests · per-module pricing · Mentor Sessions · collaborator role

**Verified on Dev; folded into the 18 Sep 2026 cumulative deploy to Live** — this release shipped to Dev on its own at the time, then rode along with everything since to Live in one combined pass rather than getting its own separate Live deploy.

Five new migrations (auto-apply on Restart, none destructive). Backend + portal frontend + website
all change.

### New migrations

| Migration | Does | Existing rows |
|---|---|---|
| `20260914090000_add_collaborator_role.js` | Adds the `collaborator` role (tenant-wide content-editing access, no delete/manage-collaborators) | unchanged |
| `20260914110000_create_mentor_sessions.js` | New `mentor_sessions` table — logs a mentor-learner session at a non-school hub (mentor, learner, date, amount) | n/a (new table) |
| `20260914120000_bootcamp_price_note_to_notes_array.js` | Converts `bootcamps.priceNote` (single string) to `priceNotes` (JSON array) | existing single note becomes a one-item array |
| `20260914130000_add_public_diagnostic_to_bootcamps.js` | Adds `diagnosticAssessmentId` (fk, nullable) + `publicDiagnosticEnabled` (boolean, default false) to `bootcamps` | unchanged — every bootcamp starts with no diagnostic configured |
| `20260914130100_create_public_bootcamp_diagnostic_attempts.js` | New `public_bootcamp_diagnostic_attempts` table — mirrors `public_diagnostic_attempts`, scoped to a bootcamp instead of a pathway | n/a (new table) |

### What changed

1. **Bootcamp public diagnostic test.** Same feature Pathways already had: an admin picks an
   auto-gradable assessment + the bootcamp's own age range, toggles "Offer this diagnostic to
   anonymous visitors," and a website visitor can take a short quiz and get an instant graded
   report (with a permanent shareable link) before enquiring to book. New admin-side "Diagnostic
   test" section on the Bootcamp create/edit form and a status card on the view page. New public
   endpoints: `GET /api/public/bootcamp-diagnostics/:bootcampIdOrSlug[/availability]`,
   `POST /api/public/bootcamp-diagnostics/:bootcampIdOrSlug/submit`,
   `GET /api/public/bootcamp-diagnostics/attempts/:attemptId`. `GET /api/public/bootcamps/:idOrSlug`
   now also returns a `diagnostic: { available, minAge, maxAge }` field.
2. **Per-module pricing.** A priced course with more than one module can now be priced by module
   instead of as a whole (`coursePricing[].modulePricing: [{ moduleId, priceAmount, priceCurrency }]`),
   for courses where a parent might only want one module. Mutually exclusive with that same
   course's own `priceAmount`, same either/or posture as the whole-bootcamp-vs-by-course choice one
   level up. Shown on the admin view page's Course pricing section and the public site's
   `CoursePricingRoadmap`.
3. **Pricing mutual exclusivity, properly editable.** A bootcamp is priced either as a whole or by
   course, never both — this already existed, but editing a bootcamp couldn't switch modes once one
   was set (the priced field was disabled, not clearable). Fixed: pricing mode is now explicit,
   admin-controlled state; switching clears the other field.
4. **Mentor Sessions module** (non-school hubs only) — log a mentor-learner session (mentor,
   learner, date, amount) and see it roll up into a hub's revenue total on its view page. Deliberately
   separate from Billing, which already covers school hubs billing guardians directly.
5. **Collaborator role.** An admin can invite an existing user (or a new one) as a collaborator with
   edit access across everything the admin can create — curricula, courses, assessments, hubs,
   bootcamps, competitions, settings — but not delete or manage other collaborators.
6. **Bootcamp admin view page UI pass** — quick-scan stat chips (price/age/dates/hub count) in the
   header, clearer "priced per course vs. priced as a whole" labeling, a module-pricing breakdown
   that the course-pricing display was previously missing entirely.
7. **Public bootcamp page polish** (accumulated small fixes) — "Enquire to book" no longer
   duplicated, description word-capped (150 words) with a "Read more" toggle, richer "Running at"
   hub cards (photo/address/contact) replacing the old flat "Upcoming runs" list, a `curriculum`
   summary (name/description/competencies) on the detail response, polished start/end/registration
   date badges on bootcamp listing cards, and the course-pricing roadmap's left accent-border stripe
   removed from each card.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — includes all migrations above, the new `modules/mentor-sessions/*` and
`modules/public-site/public-bootcamp-diagnostic.*`, the `assertPublicDiagnosticAllowed` /
`assertCourseEntryPricingValid` guards in `bootcamp.service.js`, `resolveCoursePricing`'s
module-pricing resolution and `resolveCurriculumSummary` in `shared/utils/public-content.js`, and
the collaborator-role auth/scope middleware changes. `/api/mentor-sessions` and the new
`/api/public/bootcamp-diagnostics/*` routes mounted in `app.js`. `knexfile.js` at the app root as
always. **No env change.**

### Portal frontend (`assets.zip` + `index.html`)

- Dev build (`npm run build`): **`index-D6E63sGg.js`** / CSS `index-CPRP9smp.css` (unchanged CSS
  hash — no stylesheet changes this release).
- Live build (`npm run build:live`): not yet built for this release — build it before deploying to
  Live.
- New: Bootcamp create/edit form's "Diagnostic test" section and module-pricing rows
  (`CoursePricingField.jsx`); Bootcamp view page's stat-chip header, Diagnostic status card, and
  module-pricing breakdown (`CoursePricingDisplay.jsx`); Learning Hub view page's Mentor Sessions /
  Hub Revenue section; Settings → Collaborators management page.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- New `/bootcamps/:slug/diagnostic` + `/bootcamps/:slug/diagnostic/report/:attemptId` routes
  (`BootcampDiagnosticPage.jsx` / `BootcampDiagnosticReportPage.jsx`), mirroring the existing
  Pathway diagnostic flow. `DiagnosticReport.jsx` generalized to render either a pathway or
  bootcamp attempt. New `BootcampNextStepsPanel.jsx` (enquire-to-book instead of a course
  roadmap CTA, since a bootcamp has no course sequence to place a learner into).
- "Take the diagnostic" CTA added to `BootcampDetailPage.jsx`'s sidebar, gated on the detail
  response's `diagnostic.available`.
- `CoursePricingRoadmap.jsx` shows a per-module price breakdown when a course carries one; its
  cards' left accent-border stripe removed.
- **Built with a full prerender pass this time** (`npm run deploy:build`) — `nodeapp.digifunzi.com`
  was reachable from the build environment on a retry (an earlier attempt in the same session hit
  intermittent `fetch failed`/timeout errors against the same endpoint — transient, not a code
  defect; a second run succeeded cleanly). 28/28 routes prerendered, sitemap includes all
  pathway/project/store/bootcamp/competition detail URLs. One route
  (`/bootcamps/digifunzi-junior-techies-bootcamp`) logged "`__APP_READY__` not reached in 15000ms —
  snapshotting anyway" (likely a slow cover-image load) but still produced a working snapshot.

### Deploy order

1. **Backend** `backend-deploy.zip` → **Run NPM Install** → **Restart**. Check the app log: five
   migrations should apply cleanly (or fewer, if some already ran).
2. **Portal** `assets.zip` + `index.html` from `Guide/dev/`.
3. **Website** `africa-digifunzi-com-dist.zip` from `Guide/dev/` → the `africa.digifunzi.com`
   document root.
4. **Verify:**
   - `curl <api>/api/public/bootcamps/<some-slug>` → response includes a `diagnostic` field
     (`{ available: false, minAge: null, maxAge: null }` if not configured).
   - In the portal, open a Bootcamp's create/edit form → confirm the "Diagnostic test" section
     appears, lets you pick an assessment and toggle public visibility (disabled until an
     assessment is chosen).
   - Save it with a diagnostic configured + a complete age range → open the view page → confirm the
     "Diagnostic test" card shows it as live.
   - Visit that bootcamp's page on the public site (with `saleStatus: for_sale`) → confirm "Take the
     diagnostic" appears in the sidebar, the flow completes, and the report renders.
   - Price a course by module on a Bootcamp's Course pricing section → save → confirm the view page
     and public site both show the per-module breakdown.
   - Open a non-school Learning Hub's view page → confirm the Mentor Sessions section appears and a
     logged session updates the revenue total.
   - Settings → Collaborators → invite a collaborator → confirm they can log in and edit content but
     not delete or manage other collaborators.

---

## This release (13 Sep 2026) — Event entity retired · Bootcamps/Competitions run at hubs directly · per-course pricing

**Verified on Dev; folded into the 18 Sep 2026 cumulative deploy to Live** — this release shipped to Dev on its own at the time, then rode along with everything since to Live in one combined pass rather than getting its own separate Live deploy.

Six new migrations (auto-apply on Restart, **run in order — do not skip ahead**), one of them
destructive. Backend + portal frontend + website all change.

### New migrations

| Migration | Does | Existing rows |
|---|---|---|
| `20260913100000_add_dates_to_bootcamps_and_competitions` | Adds `startDate`/`endDate`/`registrationOpenDate`/`registrationCloseDate` (nullable strings) to `bootcamps`; adds the two registration columns to `competitions` (it already had start/end) | unchanged — every existing row gets nulls |
| `20260913101000_rename_event_link_to_curriculum` | Renames `bootcamps.eventId` / `competitions.eventId` → `curriculumId` (pure rename, no data change — the column always stored a `curricula.id`) | preserved |
| `20260913102000_create_offering_hub_tables` | New `bootcamp_hubs` / `competition_hubs` tables — replace the old shared `events` table as the record of "which hubs run this, which Classes did that create" | n/a (new tables) |
| `20260913103000_backfill_offering_hubs_from_events` | Copies every existing Event-hub deployment linked to a bootcamp/competition into the new tables | preserved; a deployment with no linked bootcamp/competition is logged as an "orphan" and not copied (its Classes are untouched, just no longer tracked by an offering row) |
| `20260913104000_drop_events_and_is_event` | **Destructive.** Drops `curricula.isEvent` and the entire `events` table | ⚠️ see below |
| `20260913110000_add_course_pricing_to_bootcamps_and_competitions` | Adds nullable `coursePricing` JSON column to both `bootcamps` and `competitions` | unchanged — every existing row gets null |

⚠️ **`20260913104000` is destructive and not reversible in data, only in shape.** By the time it
runs, every hub-deployment that had a linked bootcamp/competition has already been copied to
`bootcamp_hubs`/`competition_hubs` by the migration before it — this one just removes the
now-redundant `events` table and the `isEvent` flag. Its `down` recreates empty tables/columns,
it does **not** restore data. Take a `mysqldump` backup before restarting Dev on this release,
same posture as any schema-dropping migration. This chain has already been verified on Dev — take that backup before restarting the Live Node app on this cumulative deploy, since Live has never run these migrations before.

### What changed

1. **The Event entity is gone.** A Bootcamp or Competition no longer needs an Event curriculum to
   run — each now has its own `curriculumId` (any curriculum, no `isEvent` flag required) and its
   own dates, and "Run at a Hub" creates a `bootcamp_hubs`/`competition_hubs` row directly instead
   of going through a shared Event deployment. `server/src/modules/events/` is deleted; the old
   admin nav "Events" list is now folded into curriculum-scoped sections on the Bootcamp/
   Competition view pages (`CurriculumBootcampsSection.jsx` / `CurriculumCompetitionsSection.jsx`,
   replacing `EventBootcampsSection.jsx` / `EventCompetitionsSection.jsx`).
2. **Per-course pricing.** Creating or editing a Bootcamp/Competition now shows a "Course pricing"
   section once a curriculum is selected — pick courses from that curriculum's pathways and set a
   price per course (`coursePricing: [{ courseId, priceAmount, priceCurrency }]`, validated
   server-side against the curriculum's actually-linked courses). Shown grouped by pathway on the
   admin view page, and on the public site as a numbered course roadmap per pathway (same visual
   style as the existing Pathway roadmap), on both the Bootcamp and Competition detail pages.
3. **Public API additions** — `GET /api/public/bootcamps/:idOrSlug` and
   `GET /api/public/competitions/:idOrSlug` now also return a `coursePricing` array (grouped by
   pathway, each course carrying its resolved name/description/cover image/age range/price). List
   endpoints are unchanged.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — includes all six migrations above, the new `bootcamp-hub.*` /
`competition-hub.*` modules, `shared/utils/hub-offering.utils.js`, the `coursePricing` validation/
service changes in `bootcamp.*` and `competition.*`, and the `resolveCoursePricing` helper in
`shared/utils/public-content.js`. `knexfile.js` at the app root as always. **No env change.**

### Portal frontend (`assets.zip` + `index.html`)

- Dev build (`npm run build`): **`index-B3rGt8QX.js`** / CSS `index-CPRP9smp.css`.
- Live build (`npm run build:live`): not yet built for this release — build it before deploying
  to Live.
- New: "Course pricing" section on the Bootcamp/Competition create and edit forms
  (`CoursePricingField.jsx`) and view pages (`CoursePricingDisplay.jsx`); curriculum-scoped
  Bootcamps/Competitions sections replacing the old Event-scoped ones; the Events admin pages are
  gone.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

New `CoursePricingRoadmap.jsx` on `BootcampDetailPage.jsx` / `CompetitionDetailPage.jsx`.

⚠️ **This build shipped SPA-only, not prerendered.** The build-time prerender step (headless
Chrome, for search-engine snapshots) timed out repeatedly on `/competitions` in the environment
this was built in — the API itself was reachable and healthy (`curl` against every
`/api/public/*` endpoint returned `200`), but a page navigation consistently exceeded the
prerender's 30s budget, most likely slow cover-image loads over that environment's network —
not a code defect. Built with `npm run build:spa`
instead (skips Puppeteer prerendering entirely) + a separately-run `generate-sitemap.js` (sitemap
lists static routes only this pass — no per-slug pathway/project/store/bootcamp/competition detail
URLs, since those are only discovered by scanning the prerendered output). **Every page is still
fully functional for visitors** — client-side rendering, real data, nothing broken — this only
affects the pre-baked HTML snapshot search engines see and the sitemap's detail-page coverage.
**Recommended:** re-run `npm run deploy:build` (the full prerendered build) from a machine with a
faster/more direct connection to `nodeapp.digifunzi.com`, then re-upload, to restore full
prerendering + a complete sitemap.

### Deploy order

1. **Take a `mysqldump` backup** — this release includes a destructive migration (see above).
2. **Backend** → the app root → **Run NPM Install** → **Restart**. Check the app log: all six
   migrations should apply cleanly (or fewer, if some already ran). Confirm no `MigrationLocked`
   or crash-loop before proceeding.
3. **Portal** `assets.zip` + `index.html` from `Guide/dev/`.
4. **Website** `africa-digifunzi-com-dist.zip` from `Guide/dev/` → the `africa.digifunzi.com`
   document root.
5. **Verify:**
   - `curl <api>/api/public/bootcamps/<some-slug>` → response includes a `coursePricing` field
     (`[]` if that bootcamp has none priced).
   - `curl <api>/api/public/competitions/<some-slug>` → same.
   - Log in, open a Bootcamp or Competition's create/edit form, pick a curriculum with pathways
     and courses → confirm the "Course pricing" section appears and lets you check a course + set
     a price.
   - Save it, open the view page → confirm the priced course shows under its pathway.
   - Visit that bootcamp/competition's page on the public site → confirm the "Course pricing"
     roadmap section renders with the same course/price/pathway grouping.
   - Confirm **Deploy to Hub** (now "Run at a Hub") still succeeds for both a Bootcamp and a
     Competition, independent of any Event.
   - Confirm the admin nav has no leftover "Events" entry and nothing 404s where it used to point.

---

## This release (11 Sep 2026, follow-on) — Program renamed to Event · Bootcamp becomes standalone

Backend + portal frontend + website all change. **Two new migrations, auto-applied
on Restart. No new dependency, no new env var.** Read the whole section before
deploying — the rename touches a table name and a column name directly.

⚠️ **Both migrations are now idempotent — safe to re-run after a crash.** The first Dev
deploy of this release hit a real issue: MySQL commits every DDL statement immediately
(no transactional rollback across `CREATE`/`ALTER`/`RENAME` the way Postgres has), so when
either migration crashed partway through (in this case, apparently a transient DB hiccup —
nothing wrong with the SQL itself), it left the schema half-changed and Knex's
`knex_migrations_lock` stuck at `is_locked=1`, which then blocked every subsequent restart
with `MigrationLocked` before the app ever got a chance to retry. Recovered manually via
`Guide/dev/recover_stuck_migration.sql` / `recover_stuck_bootcamps_migration.sql` (kept in
that folder for reference). **Both migration files now check the current schema/data before
each step** (`hasTable`/`hasColumn`/per-row existence checks) so a bare restart-and-retry is
now enough to recover from any future partial failure — no manual SQL should ever be needed
again for these two. Rebuilt `backend-deploy.zip` below carries the fixed versions.

### New migrations (apply automatically on Restart, in order)

| Migration | Does | Existing rows |
|---|---|---|
| `20260911100000_rename_program_to_event` | renames table `programs` → `events`, `curricula.isProgram` → `isEvent`, `competitions.programId` → `eventId` | preserved — same rows, renamed columns/table only |
| `20260911150000_create_bootcamps` | new `bootcamps` table; copies every existing for-sale Event-curriculum into it (`eventId` auto-linked back to its source curriculum); drops the 11 sale/marketing columns from `curricula` | the ~5 existing for-sale bootcamps keep their name/price/highlights/etc. and their "upcoming runs" display, just moved to their own table |

### What changed

1. **Program renamed to Event, everywhere** — this was previously "the bootcamp
   *is* the Program curriculum"; that coupling is gone. An Event is just a
   short-run cohort curriculum (`curricula.isEvent = true`), deployed to a hub
   the same way as before (**Deploy to Hub**, unchanged). The admin nav item
   "Programs" is now **"Events"**.
2. **Bootcamp is now a standalone entity**, structurally identical to
   Competition — its own `bootcamps` table, own CRUD module
   (`server/src/modules/bootcamps/*`), an **optional** `eventId` soft-link (no
   DB FK). A Bootcamp no longer has to be an Event — it can stand entirely
   alone, or attach to one. Deleting an Event detaches (never orphans) its
   Bootcamps and Competitions.
3. **Events list page** (`/events`) now shows three independent sections —
   Events, Competitions, Bootcamps — each with its own "+ New" button
   (**+ New Event**, **+ New Competition**, **+ New Bootcamp**).
4. **An Event's kebab menu / view page** gains **New Competition** and **New
   Bootcamp** actions (pre-linking the new record to that Event), alongside the
   existing **Deploy to Hub**. The Event's own view page now clearly reads as
   "EVENT" (badge + header title), separate from a regular Curriculum's view.
5. **"View on Website" button** added to the Bootcamp view page, matching
   Competition's existing parity.
6. **Bugfix: Deploy to Hub was crashing** (`classIds.map is not a function`,
   HTTP 500) — a pre-existing bug inherited unchanged from the old Program
   module, now fixed in `EventService.enrich()`.
7. **Dashboard "Curriculum Overview"** no longer lists Events (it was
   incorrectly showing e.g. "Robot Builders Holiday Bootcamp" as if it were a
   plain curriculum) — Events are a distinct admin section.
8. **Creating a new Event now exits back into `/events`** at every step of the
   authoring wizard (Basic Info → Competencies → Structure → Version Control),
   instead of dropping back into the plain Curriculum list/section titles.
9. **Public bootcamps API contract is unchanged** — `GET /api/public/bootcamps[/:idOrSlug]`
   still serves the same response shape, now reading the new `bootcamps` table
   instead of sale-flagged curricula. No change needed on the website side
   beyond terminology in comments.
10. Bootcamp/Competition creation form layouts polished for spacing/hierarchy
    consistency between the two (same section order, denser field grouping).

See `Guide/WEBSITE_INTEGRATION_CONTRACT.md` if it documents the Program/Event
naming — check for stale "Program" references there too.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — includes both migrations above, the new
`modules/events/*` (renamed from `modules/programs/*`) and `modules/bootcamps/*`,
the `/api/events` and `/api/bootcamps` mounts in `app.js`, and the
competition/curriculum/lead/class/timetable/version-control changes that follow
from the rename. `knexfile.js` at the app root as always. **`Guide/live/backend-deploy.zip`
is byte-identical to `Guide/dev/backend-deploy.zip`** — only each cPanel Node
app's `.env` differs. **No env change.**

⚠️ **The `programs` table is renamed, not dropped** — the migration renames it
to `events` in place, so no data is lost. Still, take a `mysqldump` backup
before restarting on Live, same as any schema-changing release.

### Portal frontend (`assets.zip` + `index.html`)

- Dev build (`npm run build`): **`index-DLLeAw_B.js`** / CSS `index-CPRP9smp.css`.
- Live build (`npm run build:live`): **`index-mpJeZQSl.js`** / same CSS.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

Comment-only "Program" → "Event" terminology updates; the public API contract
and every component's actual behavior is unchanged. **This bundle was built in
a sandboxed environment that could not reach `nodeapp.digifunzi.com`** to
prerender the API-driven sections (Pathways/Projects/Store/Bootcamps/Competitions)
— those ship as SPA-only HTML this time (still fully functional for visitors,
client-side fetch; just no prerendered/SEO snapshot for those routes). **Recommended:**
once this release is live, rebuild `digifunzi-landing` (`npm run build`) from a
machine that can actually reach the target API, and re-upload — that restores
full prerendering for those sections.

### Deploy order

1. **Backend** → the app root → **Run NPM Install** → **Restart**. Check the
   app log: both migrations should apply cleanly (or fewer, if already run).
2. **Portal** `assets.zip` + `index.html` — Dev's from `Guide/dev/`, Live's
   from `Guide/live/` (different JS hash, don't cross them). Delete the old
   `assets/` + `index.html` first.
3. **Website** `africa-digifunzi-com-dist.zip` → the website doc root.
4. **Verify:**
   - `curl <api>/api/public/bootcamps` → `[]` or real data, not `503`/`500`.
   - `curl <api>/api/public/competitions` → same.
   - Log in, open **Events**, confirm three sections (Events/Competitions/
     Bootcamps) each with their own "+ New" button.
   - Open an Event, click its kebab menu → **New Bootcamp** → confirm the form
     opens with that Event pre-selected.
   - **Deploy an Event to a hub** (the bug this release fixes) → confirm it
     succeeds with a "Event created successfully!" toast, not a 500.
   - Dashboard → confirm the "Curriculum Overview" widget no longer lists any
     Event-flagged curricula.

---

## This release (11 Sep 2026) — session numbering resets per module

Frontend-only. **No migration, no new dependency, no env var, no backend change.**

### What changed

Fixed: when a course has more than one Module, opening a session's content (the
sidebar list, its breadcrumb, and the "SESSION n" header on the detail page)
numbered sessions **continuously across the whole course** instead of restarting
at 1 for each new Module — so Module 2's first session showed as "Session 13"
instead of "Session 1". Session storage/ordering (the `order` column) is
unchanged; only the *displayed* number is now computed per-module, matching
the numbering the Admin authoring view (`CourseViewPage.jsx`) already used
correctly. Prev/Next navigation still moves seamlessly across module
boundaries — only the displayed count resets.

Fixed in `client/src/modules/courses/pages/SectionViewPage.jsx` (learner/
teacher/school content-viewing page — sidebar, breadcrumb, header) and
`client/src/modules/courses/pages/CourseContentLandingPage.jsx` (course
landing list), both now using the existing `buildModuleLocalSessionIndex`
helper from `sectionConfig.js` instead of a flat whole-course array index.

Not touched: the Calendar/timetable session labels and the Teacher Portal's
Assessments/Reports "Session n of N" navigators, which intentionally walk the
whole course's session sequence for scheduling/grading flows rather than
per-module display — a separate decision if that's ever wanted too.

**Follow-up same day:** the first cut of this fix left `SectionViewPage.jsx`'s
breadcrumb/header referencing a `sessionPosition` variable that only existed
inside the sidebar sub-component, not the page's own scope — a
`ReferenceError` that blanked the entire session-content page for every role.
Fixed by computing `sessionPosition` once in the page component itself.
Verified end-to-end (logged in, opened a Module 2 session's content) before
rebuilding these zips — the hashes below are the corrected build.

### Portal frontend (`assets.zip` + `index.html`)

- Dev build (`npm run build`): **`index-Dh08y7yp.js`** / CSS `index-CPRP9smp.css`.
- Live build (`npm run build:live`): **`index-BZlNowAW.js`** / same CSS.

### Deploy order

1. Portal `assets.zip` + `index.html` — Dev's from `Guide/dev/`, Live's from
   `Guide/live/` (different JS hash, don't cross them).
2. Backend unchanged — no redeploy needed for this fix.
3. **Verify:** open a course with 2+ Modules as any role, click into Module 2's
   first session — the sidebar, breadcrumb, and page header should all show
   "Session 1", not a number continuing from Module 1.

---

## This release (10 Sep 2026) — Bootcamps for sale · diagnostic name+phone · competency-grouped report · public hubs + virtual hubs · Competitions module

Additive. **Five new migrations, all auto-applied on Restart. No new dependency, no
new env var.** This rolls up everything since the 9 Sep "fourth follow-on" below —
if you already deployed a 10 Sep build you can skip whatever you've done. Backend,
portal frontend and the website (`digifunzi-landing`, its own repo) all change.

### New migrations (apply automatically on Restart, in order)

| Migration | Adds | Existing rows |
|---|---|---|
| `20260910093200_add_sale_fields_to_curricula` | sale fields on `curricula` (a Program can be "listed on the website" as a bootcamp) | unchanged — every curriculum stays unlisted |
| `20260910120000_leads_add_diagnostic_source_and_nullable_email` | `leads.source`, makes `leads.email` nullable | unchanged |
| `20260910133000_add_delivery_mode_to_learning_hubs` | `learning_hubs.deliveryMode` (default `in_person`) + `meetingLink` | every hub becomes `in_person` — no behaviour change |
| `20260910143000_create_competitions` | new `competitions` table | n/a (new table) |

(`20260909161500_add_sale_fields_to_inventory` from the 9 Sep release is also in
this zip — it applies too if you never deployed that one.)

### What changed

1. **Bootcamps for sale** — a Program (an `isProgram` curriculum) can be flipped
   "List on the website" in the portal's Program view. `GET /api/public/bootcamps[/:idOrSlug]`
   serves those; the website's `/bootcamps` section is now API-driven (was a
   "coming soon" placeholder). Not the old `public_bootcamps` table.
2. **Public diagnostic requires parent name + phone** — the submit endpoint now
   needs `parentName` + `parentPhone` and creates a `source: "diagnostic"` lead.
   The report itself still exposes no PII. `leads.email` is now nullable.
3. **Diagnostic report — competency grouping** — the report groups by competency
   with an expandable breakdown of contributing indicators; the question-by-question
   list is gone. Full-width report page. A "next steps" panel (Enroll / Get started
   / Speak to a mentor) replaces the old 3-button row. Real PDF download.
4. **Public learning-hub endpoints** — `GET /api/public/hubs/types` and
   `GET /api/public/hubs?type=` feed the post-diagnostic Enroll flow's "Type of
   learning hub" picker (a two-step wizard), showing a real non-school hub's
   operational schedule read-only.
5. **Virtual / hybrid learning hubs** — a hub's `deliveryMode` is `in_person`
   (default), `virtual` or `hybrid`. The public hub projection gains
   `deliveryMode` / `deliveryLabel` / `isVirtual`; a virtual hub's town shows
   "Online". `meetingLink` is never exposed publicly. Portal hub form gets a
   Delivery control; a virtual hub hides Address + Spaces.
6. **Competitions module** — a new standalone `competitions` table (an independent
   module, sibling of Curriculum/Programs — *not* a flag on `curricula`). A
   competition optionally soft-links to a Program. `GET /api/public/competitions[/:idOrSlug]`
   serves the designated admin's public, non-draft competitions with their
   **Track cards** (name, subtitle, description, highlights, register + know-more
   URLs). Portal UI lives **under the Programs module** — the Programs page is now
   "Programs & Competitions" with a **+ New Competition** button and a competitions
   grid alongside the programs grid. Deleting a Program detaches (never orphans)
   its competitions.
   See `Guide/WEBSITE_INTEGRATION_CONTRACT.md` §3.13.

### Backend (`backend-deploy.zip`)

Rebuilt from HEAD — includes all five migrations above, the new
`modules/competitions/*`, `modules/public-site/public-competition.*`, the
`/api/competitions` mount in `app.js`, and the hub/curriculum/lead/diagnostic
changes. `knexfile.js` at the app root as always. **`Guide/live/backend-deploy.zip`
is byte-identical to `Guide/dev/backend-deploy.zip`** — only each cPanel Node
app's `.env` differs. **No env change.**

### Portal frontend (`assets.zip` + `index.html`) — Live build

- Live build (`npm run build:live`, bakes in `https://dcf-api.digifunzi.com`):
  **`index-CJsTNRbk.js`** / CSS `index-CPRP9smp.css`. (Dev's is a different hash —
  `Guide/dev/` — don't cross them.)
- New: "Programs & Competitions" page with the competition create/edit/view
  screens and Track editor; a Competitions section on a Program's view; the
  Program "List on the website" (bootcamp) card; the hub Delivery control.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- `/bootcamps` + `/bootcamps/:slug` API-driven; `/competitions` +
  `/competitions/:slug` API-driven (was hand-authored static content) with the
  Codeavour-style Track cards; the post-diagnostic Enroll two-step wizard with the
  hub-type picker (physical + online hubs); virtual-hub "Online" chip.
- The website bundle is built against `https://nodeapp.digifunzi.com` (Dev API).
  If Live's website should read Live's API, rebuild `digifunzi-landing` with
  `VITE_API_URL=https://dcf-api.digifunzi.com` before uploading to Live's doc root.

### Deploy order (Live — only after Dev is confirmed working)

1. **Backend** `Guide/live/backend-deploy.zip` → the `dcf-api.digifunzi` app root
   → **Run NPM Install** → **Restart**. Check the app log: five migrations should
   apply cleanly against Live's database (or fewer, if some already ran).
2. **Portal** `Guide/live/assets.zip` + `Guide/live/index.html` → the
   `dcf.digifunzi.com` doc root. Delete the old `assets/` + `index.html` first.
3. **Website** `Guide/live/africa-digifunzi-com-dist.zip` → the Live website doc root.
4. **Verify:**
   - `curl https://dcf-api.digifunzi.com/api/public/competitions` → `[]` (or real
     data) not `503`.
   - `curl https://dcf-api.digifunzi.com/api/public/bootcamps` → same.
   - Log into `https://dcf.digifunzi.com`, open **Programs & Competitions**, click
     **+ New Competition**, save a draft, then publish it → it appears on the site.

---

## This release (9 Sep 2026, fourth follow-on) — sell Inventory items in the website Store

Additive. **One new migration (auto-applies on Restart), no new dependency, no new env var, no
manual step.** Backend + portal frontend + website all change. Same shape as the "third
follow-on" (for-sale Projects) below — this is the Store equivalent, driven by Inventory.

### What changed

A shared **Inventory** item (Settings → Inventory) can now be marked **"For sale on the
website"**. When it is, it appears in the public **Store** section
(`africa.digifunzi.com/store`) with a price and an "Enquire to buy" button (which posts a lead
— no checkout). This replaces the hardcoded placeholder store items — **the Store is now
driven by Inventory in the curriculum system**.

### Backend (`backend-deploy.zip`)

**One new migration:**

| Migration | Effect |
|---|---|
| `20260909161500_add_sale_fields_to_inventory.js` | Adds 14 nullable/defaulted columns to `inventory`: `saleStatus` (`internal` default \| `for_sale`), `storeCategory` (`kit`\|`bundle`\|`accessory`), `stockStatus` (`available` default \| `preorder` \| `coming_soon`), `tagline`, `badge`, `priceAmount`, `priceCurrency` (default `KES`), `priceUnit`, `priceNote`, `compareAtAmount`, and JSON `highlights` / `includes` / `specs` / `gallery`. Every existing item gets `saleStatus = 'internal'` — behaviour unchanged; Projects still link materials from the same catalog. Idempotent `up`/`down` (`hasColumn` guards). |

**Code:**
- **New `GET /api/public/store[/:idOrSlug]`** — the designated admin's `inventory` rows where
  `saleStatus = 'for_sale'`. Scoped to `PUBLIC_CONTENT_ADMIN_ID` (503 if unset, same as
  Pathways/Projects). Hand-built projection: name/tagline/storeCategory/badge/stockStatus/price/
  image + (detail) description, highlights, includes ("what you get"), specs, gallery. The ops
  `category`/`unit`/stock fields are **never exposed**. See
  `Guide/WEBSITE_INTEGRATION_CONTRACT.md` §3.10/§3.11.
- **`inventory.validation.js`** — refactored to a plain fields object; defaults on the create
  schema only (a partial update never resets an untouched column); `compareAt > price`
  refinement on both.
- **`inventory.model.js`** — `findForSaleItems(ownerAdminId)` (required scope) + JSON-field
  (de)serialization for the new list columns.
- **`lead.service.js` `_resolveReference`** — a lead's `referenceId` now also resolves against
  the designated admin's for-sale inventory items, so the Enquiries card shows "Enquired from:
  <item name>" (`referenceType: "store_item"`).

**No env change.**

### Portal frontend (`assets.zip` + `index.html`)

- **Settings → Inventory → the item modal → "Selling" section** (collapsed until "For sale on
  the website" is ticked). Store category, availability, tagline, badge, price (+ unit, note,
  compare-at), highlights, "what you get", specs. Image + Description come from the item's
  normal fields.
- **Inventory cards** — a green "IN STORE" pill + a price/category line on `for_sale` items;
  the panel subheading reads "N items defined · M in the website Store".
- **Enquiries list** — the `store_item` reference type is labelled "Store item".

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- `/store` and `/store/:slug` now read `GET /api/public/store` instead of the hardcoded
  `src/content/store.js`. New `StoreItemCard` in the same brand-blue visual language as the
  Pathway / Project cards; a rewritten `StoreItemPage` (highlights, "what you get", specs,
  price + "Enquire to buy" / "Notify me when available").
- Empty state until the curriculum team marks an item for sale (see `Guide/STORE_SETUP.md`).
- A "bundle" is now just a store item with `storeCategory: "bundle"` — the old static
  bundle→projects cross-link is dropped.
- `scripts/{prerender,generate-sitemap}.js` now discover `/store` **and** `/projects` slugs
  from the API (like `/pathways`) — they no longer read `src/content/store.js`. If the backend
  isn't reachable from the build machine, those detail pages ship SPA-only; re-build once the
  API is live to fill them in (same as the existing Pathways note).
- **Nav reordered:** Pathways · Projects · Bootcamps · Competitions · Store · About · Contact.
  New **`/bootcamps`** placeholder page ("coming soon" + contact CTA — no content/model yet).

### Deploy order

1. Backend zip → Node app → **Run NPM Install** → **Restart** (the migration applies).
2. Portal `assets.zip` + `index.html` → the frontend document root (the Inventory Selling
   section).
3. Website `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root.
4. Flip an Inventory item "For sale", check `/store`. Or run
   `node src/scripts/seedSampleStoreItem.js` on the server for a sample "Quarky Robot Kit".

---

## This release (9 Sep 2026, third follow-on) — sell Project assessments on the website

Additive. **One new migration (auto-applies on Restart), no new dependency, no new env var, no
manual step.** Backend + portal frontend + website all change.

### What changed

A `type: "project"` assessment can now be marked **"For sale on the website"** in the Assessment
Builder. When it is, it appears in the public **Projects** section
(`africa.digifunzi.com/projects`) with a price and an "Enquire to buy" button (which posts a
lead — no checkout). This replaces the hardcoded placeholder projects the site shipped with.

### Backend (`backend-deploy.zip`)

**One new migration:**

| Migration | Effect |
|---|---|
| `20260909144200_add_sale_fields_to_assessments.js` | Adds 9 nullable/defaulted columns to `assessments`: `saleStatus` (`internal` default \| `for_sale`), `coverImage`, `priceAmount`, `priceCurrency` (default `KES`), `priceNote`, `saleLevel`, `saleTagline`, `ageMin`, `ageMax`. Every existing assessment gets `saleStatus = 'internal'` and NULLs — behaviour is unchanged for internal use. Idempotent `up`/`down` (`hasColumn` guards). |

**Code:**
- **New `GET /api/public/projects[/:idOrSlug]`** — the designated admin's `type: "project"`
  assessments where `saleStatus = 'for_sale'`. Scoped to `PUBLIC_CONTENT_ADMIN_ID` (503 if unset,
  same as Pathways). Hand-built projection: name/tagline/level/age/price/coverImage + (detail)
  description + overview (HTML→text), deliverables, ordered milestones, linked-inventory names.
  **Never exposes grading content** (`items`/`rubric`/`indicators`/answers). See
  `Guide/WEBSITE_INTEGRATION_CONTRACT.md` §3.3/§3.4. (This is a *different* feature from the
  course-catalog `/api/public/projects` removed 4 Sep — that read `courses`; this reads
  `assessments`.)
- **`assessment.service.js` guard** — `saleStatus: 'for_sale'` is only allowed on `type:
  'project'` (400 otherwise). Price/image/level are all optional.
- **`lead.service.js` `_resolveReference`** — a lead's `referenceId` now also resolves against
  the designated admin's for-sale projects, so the Enquiries card shows "Enquired from: <project
  name>".
- Refactor: `requirePublicContentAdminId` + `htmlToText` moved to
  `server/src/shared/utils/public-content.js` (shared by the pathways and projects services).

**No env change.**

### Portal frontend (`assets.zip` + `index.html`)

- **Assessment Builder → Assessment Information tab → "Selling" panel** (Project type only). A
  "For sale on the website" toggle; when on, reveals cover image, tagline, price, level, age
  range. The buyer-facing Description / Overview / Deliverables / Milestones come from the
  assessment's own tabs.
- **Assessments list** — a green "FOR SALE" pill on a project row that's `for_sale`.

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

- `/projects` and `/projects/:slug` now read `GET /api/public/projects` instead of the hardcoded
  `src/content/projects.js`. New `ProjectCard` in the same brand-blue visual language as the
  Pathway cards; a dedicated `ProjectDetailPage` (build steps, "what you'll build", "what you'll
  need", price + "Enquire to buy").
- Empty state until the curriculum team marks a project for sale (see
  `Guide/PROJECT_SALE_SETUP.md`).
- The Store (`/store`, physical goods) is unchanged — still hardcoded content.

### Deploy order

1. Backend zip → Node app → **Run NPM Install** → **Restart** (the migration applies).
2. Portal `assets.zip` + `index.html` → the frontend document root (the builder Selling panel).
3. Website `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root.
4. In the portal: author a Project and flip it "For sale" (`Guide/PROJECT_SALE_SETUP.md`), then
   check `/projects` on the site.

---

## This release (9 Sep 2026, second follow-on) — contact-free public diagnostic + shareable report

Additive on top of the 8–9 Sep public-diagnostic work below. **Two new migrations (auto-apply
on Restart), no new dependency, no new env var, no manual step.** Backend + frontend both change;
the digifunzi-landing website changes too (its own repo — `africa-digifunzi-com-dist.zip`).

### What changed for a visitor

The public diagnostic (`/pathways/:slug/diagnostic` on the marketing site) no longer asks for a
name or email, and **no longer creates a lead / Enquiries entry**. The visitor picks an age,
answers the questions, hits **"Submit & see my report"**, and the graded report renders
immediately — plus a **permanent shareable link** to it (`/pathways/:slug/diagnostic/report/
:attemptId`) with a **"Download PDF"** button (browser print, no library). Enrolment is a
separate step from the report screen (the normal Enroll form, which still collects contact
details). Nothing about the diagnostic is ever emailed.

### Backend (`backend-deploy.zip`)

**Two new migrations** (apply automatically on Restart, in this order):

| Migration | Effect |
|---|---|
| `20260909104300_add_items_snapshot_to_public_diagnostic_attempts.js` | Adds two nullable JSON columns to `public_diagnostic_attempts` — `itemsSnapshot` (the sanitized question set as served, no answer key) and `itemResults` (per-item outcome as graded). These let the shareable report render its per-question section identically even after the assessment is later edited. Idempotent `up`/`down` (`hasColumn` guards). Pre-existing attempt rows get NULLs and their report shows score + competency breakdown only. |
| `20260909110000_make_public_diagnostic_attempt_lead_nullable.js` | `public_diagnostic_attempts.leadId` → nullable. The diagnostic no longer creates a lead, so new attempt rows have `leadId: NULL`. Existing rows (which all have one) are untouched. `down` deletes any null-`leadId` rows first so the `NOT NULL` can be re-applied. |

**Code changes:**
- **`POST /api/public/diagnostics/:slug/submit`** now takes `{ answers, childName?, childAge }`
  only — **no `parentName`/`parentEmail`**. Grades synchronously, stores the attempt (with the
  sanitized `itemsSnapshot` + `itemResults`), returns the report + an `attemptId`. **Creates no
  lead**, sends no admin notification, sends no email. Unknown extra keys in the body are
  silently stripped (an old-shape request still works, contact fields ignored).
- **New `GET /api/public/diagnostics/attempts/:attemptId`** — the permanent shareable report.
  Opaque uuid = the only access control (same posture as the QR learner-profile route). Narrow
  projection: pathway/assessment name, child first name + age, score, competency breakdown,
  per-question feedback. No `ipHash`, no contact info (there is none). 404s an unknown id.
  Registered *before* `/:pathwayIdOrSlug` so `attempts` can't be read as a slug. Shares the
  60/15min read limiter.
- **Removed `PATCH /api/public/leads/:id`** — the old "post-report details" step (route,
  controller `updateLeadContactDetails`, `LeadService.updateContactDetails`, and the
  `updateLeadContactDetailsSchema`). It now 404s. Nothing on the website calls it any more.
- `lead.service.js` `submitLead` — the ack-email special-case for `pathway_diagnostic` was
  removed (that value is no longer produced anywhere).

**No env change.** `PUBLIC_CONTENT_ADMIN_ID` is still the one required var for the public
pathways + diagnostic endpoints (see the 9 Sep follow-on below).

### Frontend (`assets.zip` + `index.html`) — curriculum portal

**No functional change** in the admin portal from this follow-on. The Curriculum → Pathways
public-diagnostic toggle (8 Sep) is all the portal needs. The zip is rebuilt only to stay in
lockstep with the repo; if you already deployed the 8–9 Sep `assets.zip` you can skip the
portal frontend this pass (backend + website are what actually changed).

### Website (`africa-digifunzi-com-dist.zip` — digifunzi-landing, separate repo)

Rebuilt with `VITE_API_URL` still pointing at this backend (`https://nodeapp.digifunzi.com` in
its `.env.production` — Dev's backend; confirm before a Live-backend build). Changes in it:
- Diagnostic flow reduced to 3 steps (age → questions → report), no contact form.
- New standalone report page + route (`/pathways/:slug/diagnostic/report/:attemptId`).
- `DiagnosticReport` restyled to match the curriculum system's public shared-learner-profile
  card (gradient hero, initials avatar, snapshot tiles, score ring, competency bars).
- Pathway detail: **"Take the diagnostic"** button (header + bottom CTA) when a public
  diagnostic is configured; the old age-only "starting point finder" widget was removed.
- `@media print` rules in the global stylesheet so "Download PDF" prints only the report card.
- Also in this zip (bundled branch work): Store + Projects sections replacing the Quarky page;
  bootcamp UI removed; the standalone `server/` folder removed (the site talks only to this
  backend now).

Deploy it the same way as any other website release — upload to the
`africa.digifunzi.com` document root in cPanel and Extract (overwrite). No env change on the
hosting side.

### Deploy order

1. Backend zip → the Node app → **Run NPM Install** → **Restart** (the two migrations apply).
2. (Optional) Portal `assets.zip` + `index.html` → the frontend document root.
3. Website `africa-digifunzi-com-dist.zip` → the `africa.digifunzi.com` document root.
4. Smoke test (see "Post-deploy smoke test" at the end of this file).

---

## This release (8 Sep 2026) — what changed

### ⚠️ Read before deploying: multi-tenant admin isolation + a required manual step after

This release makes every admin's data private to that admin (previously every admin could see
every other admin's hubs/curricula/courses/assessments). **Live has more than one admin
account** — that matters for the migration below.

**Five new migrations** (apply automatically on Restart, in this order):

| Migration | Effect |
|---|---|
| `20260907090000_add_owner_admin_id_to_root_tables.js` | Adds nullable `ownerAdminId` to `learning_hubs`, `curricula`, `courses`, `assessments`, then backfills **every existing row to whichever admin has the oldest `createdAt`** — there is no `createdBy`/creator field anywhere in the pre-existing schema to recover real per-row ownership from (checked exhaustively — see the migration's own comment). **This means every admin's pre-existing data will appear to belong to one admin (the oldest account) immediately after this migration runs.** |
| `20260907090100_make_owner_admin_id_not_nullable.js` | Flips those four columns to `NOT NULL` once the backfill above has run. |
| `20260907105000_add_owner_admin_id_to_settings_tables.js` | Same `ownerAdminId` column + same oldest-admin backfill, on the five tenant-owned settings catalogs (system levels, evidence types, etc. — see the migration for the exact list). |
| `20260907105100_make_settings_owner_admin_id_not_nullable.js` | `NOT NULL` flip for the settings tables, same as above. |
| `20260907105700_scope_system_levels_unique_name_per_admin.js` | Changes `system_levels`' unique-name constraint from global to per-admin (so two admins can each have their own "Level 1", etc). |

**Required manual step immediately after this deploy**: every admin other than the one that
ends up owning everything (check the app log or query `SELECT DISTINCT ownerAdminId FROM
learning_hubs` to see which admin id the backfill picked) needs to move their own hubs,
curricula, courses, and assessments back to themselves. Use the **new admin-tools "Move to
Another Admin" feature** — Settings → Admins → pick a hub/curriculum/course/assessment → Move to
Another Admin → enter the correct admin's email. This is deliberately one-at-a-time, not a bulk
operation, since a hub's linked curriculum/courses/assessments are independently-owned root
entities and moving one does not imply moving what's linked to it. **Until this manual step is
done, every admin other than the backfilled one will see an empty Curriculum/Courses/
Assessments/Learning Hubs section on login** — this is expected immediately after the migration,
not a new bug; it resolves entity-by-entity as each gets moved.

**New backend module** — `server/src/modules/admin-tools/` (`reassign-owner.controller.js`,
`.routes.js`, `.service.js`), mounted at `POST /api/admin-tools/reassign-owner` (admin-only). No
new dependency, no new env var.

**Backend** (`backend-deploy.zip`):
- **Multi-tenant isolation.** Every `GET`/list endpoint that used to return every admin's data
  now scopes to the calling admin's own `ownerAdminId` — hubs, curricula, courses, assessments,
  and the five settings catalogs above.
- **Fixed: module/session creation was broken for any course under a multi-admin setup.**
  `course.service.js`'s session-related methods (`getSessions`, `createSession`,
  `createSessionsBulk`, `updateSession`) called `AssessmentModel.findAll()` with no
  `ownerAdminId` — that model requires one unconditionally since the tenant-isolation work above,
  so it threw `withOwnerScope: ownerAdminId is required for this query` on every attempt to view
  a course's sessions, create a session, bulk-create sessions (what the "New Module" dialog does
  when its session count is > 0), or update a session. Now correctly resolves the assessment
  lookup against the **course's own** `ownerAdminId` (not the caller's), since a
  teacher/school/learner viewing a course has no `ownerAdminId` of their own but the course they're
  looking at always does.
- **New: public diagnostics for the marketing website.** See `Guide/WEBSITE_INTEGRATION_CONTRACT.md`
  §3.8/§4.3 for the full contract. New unauthenticated endpoints:
  `GET /api/public/diagnostics/:pathwayIdOrSlug/availability`,
  `GET /api/public/diagnostics/:pathwayIdOrSlug?age=`,
  `POST /api/public/diagnostics/:pathwayIdOrSlug/submit` — lets an anonymous website visitor pick
  a pathway, take a short diagnostic matched to their age, and see an instant graded report,
  which also creates a `leads` row. Reads/grades against **one designated admin's tenant only**,
  set via the new **`PUBLIC_CONTENT_ADMIN_ID`** environment variable (see the env table below) —
  every admin is now an isolated tenant, so the public site needs to be told explicitly whose
  content to show. Two new migrations (already listed with the others above under a different
  date — see `20260907131100_add_public_diagnostic_enabled_to_pathways.js` and
  `20260907131200_create_public_diagnostic_attempts.js`): adds `publicDiagnosticEnabled` to the
  operational `pathways` table (a curriculum-scoped Pathway needs this flag + a fully
  auto-gradable `diagnosticAssessmentId` before it's offered publicly — set from Curriculum →
  Pathways panel's "Diagnostic Assessment" section), and a new `public_diagnostic_attempts` table
  (full audit trail of every anonymous attempt, admin-only if ever surfaced, never exposed via any
  public endpoint).
- **New: `PATCH /api/public/leads/:id`** — unauthenticated, narrowly scoped (only ever writes
  `phone`/`learnerName`, and only on a lead created by the public-diagnostic flow above) — lets
  the website fill in phone/child's-name on a lead after the visitor has already seen their
  report, without a second lead being created.

**Environment variable `PUBLIC_CONTENT_ADMIN_ID`** (see env table below). Introduced with the
public-diagnostic work; **the 9 Sep follow-on makes it required** for the public marketing
site's Pathways section too (not just the diagnostic). Leave unset and all five
`/api/public/{pathways,diagnostics}` endpoints return a clean `503` — nothing else in the app
depends on it.

**Frontend** (`assets.zip` + `index.html`):
- **Settings → Admins — "Move to Another Admin."** New action on a hub/curriculum/course/
  assessment card: pick a target admin by email, moves that one entity's ownership. This is the
  tool referenced in the required manual step above.
- **Curriculum → Pathways panel — public-diagnostic toggle.** Each pathway's "Diagnostic
  Assessment" section (both the create form and the per-card picker) now has an "Offer this
  diagnostic to anonymous visitors on the public website" checkbox, disabled until a diagnostic
  assessment is assigned. A pathway with it on shows a green "Public" badge next to its assigned
  assessment.

### Follow-on (9 Sep 2026) — public pathways now come from the Competency Framework

Additive follow-up to the public-diagnostic work above. **No new migration, no new dependency,
no data-reshaping, no new required manual step.** Backend-code-only + a small website change.

**The problem this fixes:** `GET /api/public/pathways` was serving the `pathway_templates`
catalog (Settings → Pathways — a "reusable template library"). That turned out to be a
hand-maintained list, owned by whichever admin, that had drifted from the real curriculum —
so the public site showed generic placeholder pathways with placeholder courses, not the
Competency Framework the team actually authors.

**Backend** (`backend-deploy.zip`):
- **`GET /api/public/pathways[/:idOrSlug]` now reads the designated admin's OPERATIONAL
  `pathways`** (Curriculum → Competency Framework) — the same rows that carry the real
  courses, Course Sequence, age range and diagnostic. Across every curriculum that admin
  owns. Course order = the pathway's Course Sequence, then any unsequenced courses.
  A pathway with 0 active courses is omitted from the list; its detail 404s. Slug collisions
  (two of the admin's pathways with the same computed name) collapse to one.
- **Scoped to `PUBLIC_CONTENT_ADMIN_ID`** (unset → `503`). This is now a hard dependency for
  the pathways pages, not just the diagnostic. (Still "optional" at the env level — the
  endpoints just return `503` until it's set.)
- **The `pathway_templates` table and its `/api/pathway-templates` module are untouched** —
  the portal's "reusable template" feature keeps working exactly as before. The public site
  just stopped reading it. No marketing-template ↔ diagnostic link to configure any more.
- **Strict age gate.** A pathway's public diagnostic is only offerable when **both** `minAge`
  and `maxAge` are set on it (a missing bound used to mean "any age" — now "not configured",
  so the anonymous flow fails safe). Consequence for this deploy: **until the curriculum team
  sets an age range on each public pathway, no diagnostic appears on the website** — intended,
  see `Guide/PUBLIC_DIAGNOSTIC_SETUP.md`. (The authenticated in-app learner diagnostic is a
  different code path and is unaffected.)
- **Richer responses**: `GET /api/public/pathways/:idOrSlug` embeds a `diagnostic:
  { available, minAge, maxAge }` object; `/diagnostics/:idOrSlug/availability` and the question
  set include `minAge`/`maxAge`. See `Guide/WEBSITE_INTEGRATION_CONTRACT.md` §3.5/§3.6/§3.8.
- **Bug fix (unrelated, found along the way): `PUT /api/pathway-templates/:id` was silently
  wiping fields.** The update schema was `createSchema.partial()`, but Zod's `.default()`
  still fired for absent keys — so a PUT that only sent one field blanked
  `description`/`color`/`courses`. The portal always sends every field so it never surfaced in
  the UI, but any partial PUT would lose data. Fixed to leave omitted fields untouched.

**Frontend** (`assets.zip` + `index.html`): no change from this follow-on — the earlier
public-diagnostic UI (Competency Framework's "offer diagnostic publicly" toggle) is all
that's needed.

**No env change.**

---

## Previous release (4 Sep 2026) — still included here

### Leads — the loop is now closed, not just receiving

The 3 Sep release could receive Enroll/Contact submissions and let staff triage
them (New/Contacted/Closed). This release adds everything needed to actually
**act on** an enquiry from inside the system. It also briefly added, then
removed, a Bootcamps/Projects content-authoring feature — see below.

**Two new migrations** (both apply automatically on Restart):

| Migration | Effect |
|---|---|
| `20260904071000_create_lead_messages.js` | Additive — adds `lead_messages`, the reply/notes thread behind each lead (see below). |
| `20260904103225_drop_public_bootcamps_and_projects.js` | **Drops** `public_bootcamps` and `public_projects` (added 3 Sep, both empty in every environment checked before dropping). Reversible (`migrate:rollback`) if this content ever needs to come back — see below for why it was removed. |

**New backend dependency** — `nodemailer` (in `package.json`/`package-lock.json`,
baked into `backend-deploy.zip`; **Run NPM Install** on Restart picks it up, no
manual step).

**New optional environment variables — outbound email** (see the env table
below). All optional: **leave every one unset and nothing changes** — auto-ack
and reply emails silently no-op (logged, not thrown) exactly like the existing
`PUBLIC_SITE_URL` pattern. Set them once you've picked a provider to turn real
sending on, no code/deploy change needed at that point.

**Backend** (`backend-deploy.zip`):
- **Reply from the Enquiries page.** `POST /api/leads/:id/reply` (admin-only)
  — emails the enquirer (`Reply-To: MAIL_REPLY_TO`), persists the message even
  if the send fails/no-ops, and auto-flips the lead's status `New` →
  `Contacted` on the first reply.
- **Internal follow-up notes.** `POST /api/leads/:id/notes` (admin-only) —
  staff-only, never emailed, shared timeline entry ("left voicemail, try
  Tuesday") for whoever picks up the enquiry next.
- **Thread view.** `GET /api/leads/:id/timeline` — every reply + note for one
  lead, oldest first.
- **Auto-acknowledgement email.** Fires on every successful
  `POST /api/public/leads` / `/contact`, fire-and-forget (never delays or
  fails the visitor's response). No-ops until SMTP env vars are set.
- **`referenceId` resolved to a name.** `GET /api/leads` now also returns a
  `reference: { referenceType, referenceName, referenceSlug }` per row when
  it resolves against the **pathway** catalog. `null` for a bootcamp/project
  `referenceId` — see the removal note below.
- **Bootcamps/Projects public API + admin authoring API — built, then
  removed, same release.** `GET /api/public/{bootcamps,projects}` and
  `/api/site/{bootcamps,projects}` (admin CRUD) briefly shipped in this
  release, then were pulled once it became clear "bootcamp" duplicates what
  this system already calls a **Program** (`server/src/modules/programs/` —
  a deployed curriculum + hub + dates). The `public_bootcamps`/
  `public_projects` tables (added 3 Sep) are **dropped** by migration
  `20260904103225_drop_public_bootcamps_and_projects.js` — both were empty in
  every environment checked before dropping. **`GET /api/public/pathways` is
  completely unaffected.** If `digifunzi-landing` was ever pointed at the
  bootcamp/project endpoints, tell them those routes now 404 — see
  `Guide/WEBSITE_INTEGRATION_CONTRACT.md`'s top-of-file notice.

**Frontend** (`assets.zip` + `index.html`):
- **Enquiries page** — each card gets a **"Reply / Notes"** expander: shows
  the full thread, and a compose box that toggles between "Reply by email"
  and "Internal note". Cards also show **"Enquired from: \<name\>"** when the
  submission has a resolved `referenceId` (pathways only now).
- **Notification bell** — a `lead_submitted` notification now deep-links to
  `/enquiries?lead=<id>`, which scrolls to and flashes that exact row,
  instead of just opening the Enquiries page generically.
- **No "Website Content" sidebar entry** — it existed briefly during this
  release's development and was removed before shipping (see above).

**Known gap — `nodeapp.digifunzi.com` may be behind.** A check against prod
during this release's prep (`curl https://nodeapp.digifunzi.com/api/public/pathways`)
returned `404 {"message":"Route not found"}` — a real response, meaning
*something* is running there, but not the `/api/public/*` routes shipped in
the 3 Sep release. **Before telling the `digifunzi-landing` team the
integration is live, confirm this backend zip has actually been deployed to
`nodeapp.digifunzi.com`** (Deploy step 7 below) — don't assume the last
deploy landed just because the domain resolves.

---

## Previous release (3 Sep 2026)

### Learning Areas → Pathways (rename, with a live-data migration)

The curriculum **"Learning Area"** concept is renamed to **"Pathway"** everywhere — UI, API routes, and database tables/columns. A Pathway is the same thing reframed: a roadmap of courses a learner follows, with its own diagnostic assessment, age range, and per-course placement thresholds. The Competencies tab's panels are unchanged in structure — just relabelled: "Learning Areas" → **"Pathways"**. The **"Learning Journey"** tab stays as it was (Course Sequence display + Placement Thresholds config).

**Migration `20260903090000_rename_learning_areas_to_pathways.js`** — a pure rename, **not** additive. It renames tables (`learning_areas`→`pathways`, `learning_areas_catalog`→`pathway_templates`, `course_learning_area_links`→`course_pathway_links`, `assessment_learning_area_links`→`assessment_pathway_links`, `learner_journeys`→`learner_pathways`) and the `learningAreaId` column (→`pathwayId`) in `performance_bands`, `assessment_issues`, `assessment_types`, and the link tables. **All existing rows and their values are preserved** — MySQL's in-place RENAME keeps the data; nothing is dropped or re-derived. Reversible (`migrate:rollback`).

> **Deploy order matters more than usual this release.** Backend **must** go first: the migration renames tables the new code expects, and the old code expects the old names. Between the migration running and the Restart completing, requests touching pathways/competencies will error — this is a few seconds. Do it at a quiet time if you can. **Do not deploy the frontend before the backend** — the new frontend calls the renamed `/api/.../pathways` routes.

### Also in this release (additive — new tables, safe)

**Two more new migrations** (apply automatically on Restart, additive):

| Migration | Adds |
|---|---|
| `20260902100000_create_session_occurrences.js` | `session_occurrences` — behind the Class completion checklist (see below). |
| `20260902103000_create_leads.js` + `20260902110000_create_public_site_content.js` | `leads`, `public_bootcamps`, `public_projects` — public Enroll/Contact forms and marketing-site content (see below). |

**No `package.json` change on either side.** Deploy **backend first, then frontend**. Click **Run NPM Install** + **Restart** on the backend (Restart is what runs all three migrations and reloads code). **Check the app log after Restart** to confirm all migrations ran without error before deploying the frontend.

**One new backend environment variable — `PUBLIC_SITE_URL`** (see the env table below). It's **optional**: leave it unset for now and nothing breaks. It only matters once the separate `digifunzi-landing` marketing site is deployed and calling this API from a browser — at that point set it to that site's origin so CORS lets the Enroll/Contact form POSTs through.

**Backend** (`backend-deploy.zip`):
- **Pathways (renamed from Learning Areas).** Same feature, new names. API changes:
  - `/api/learning-areas` → `/api/pathway-templates`
  - `/api/curricula/:id/competencies/learning-areas` → `.../competencies/pathways`
  - `.../competencies/learning-journey/:learnerId[/:areaId]` → `.../competencies/pathway-placement/:learnerId[/:areaId]` (the per-learner placement endpoint; the "Learning Journey" tab still uses it)
  - `/api/{courses,assessments}/:id/learning-areas/links[/:id]` → `.../pathways/links[/:id]`
  - `/api/assessment-submissions/diagnostic/learning-areas/:learnerId` → `.../diagnostic/pathways/:learnerId`
  - The diagnostic auto-issue behaviour is unchanged: one per learner, chosen by the pathway whose age range contains the learner's age; its graded score routes them to a starting course via that pathway's placement thresholds.
- **Class completion tracking.** New admin/school/teacher endpoints:
  - `GET /api/classes/:id/completion-status` — a four-metric year-completion checklist for a class, all derived live (never a stored flag): (1) every past session marked taught/cancelled, (2) every session assessment graded + published for every active learner, (3) attendance taken or consciously closed for every past session, (4) every learner–session report filed (a real one or a "not submitted" one).
  - `POST /api/classes/:id/mark-not-submitted` — files a "not submitted" session report for a learner who never submitted a required assessment (refuses if a submission exists that just needs grading).
  - `GET /api/timetable/occurrences` + `POST /api/timetable/occurrences/:id/action` — list a class's past sessions and run a close-out action (`mark-taught` / `cancel` / `reopen` / `lock-attendance` / `unlock-attendance`).
  - Attendance that's never marked auto-locks 14 days after the session date (lazy sweep, no cron) so a forgotten session can't block completion forever.
  - `getSessionSummary` (the calendar click-through) now also returns the session's `occurrence` record; all existing fields unchanged.
- **Leads — public Enroll/Contact forms.** New **unauthenticated** endpoints `POST /api/public/leads` and `POST /api/public/contact` (rate-limited, 20/15min/IP) for the marketing site's forms. Each submission notifies every admin in-app. Staff read/triage them at the admin **Enquiries** page via `GET /api/leads` and `PATCH /api/leads/:id/status` (admin-only).
- **Public site content API.** New **unauthenticated** read endpoints `GET /api/public/bootcamps[/:idOrSlug]` and `GET /api/public/projects[/:idOrSlug]` for the marketing site's listing/detail pages, plus admin-only authoring at `GET/POST/PUT/DELETE /api/site/bootcamps` and `/api/site/projects`. Its own tables, deliberately separate from the operational `programs`/`courses` — this is marketing copy, not curriculum. **No admin UI for authoring this content ships in this release** (API only). **⚠️ Removed 4 Sep 2026** — see "This release" above; these routes 404 as of the current build.
- **CORS now allows two origins** — the admin client (`CLIENT_URL`) and, when set, the public site (`PUBLIC_SITE_URL`).

**Frontend** (`assets.zip` + `index.html`):
- **Curriculum → Competencies → Pathways** (was "Learning Areas"). Same panel, relabelled. The **"Learning Journey"** tab is unchanged (Course Sequence + Placement Thresholds). Settings → "Learning Areas" is now **"Pathways"** (the reusable template library; "Import from Catalog" → "Import Template"). Course and Assessment forms label their subject tag field "Pathways". The learner portal's "Learning Journey" profile tab is now **"Pathway"**.
- **Class detail page → "Year Completion" panel** (above the existing Promotion panel). An expandable four-item checklist — sessions taught / assessments graded / attendance closed / reports filed — with inline actions to resolve each pending item (mark a session taught or cancelled, close an unmarked attendance, file a learner's missing work as "not submitted"). Grading itself is still done from the assessment roster, not here.
- **Calendar → session detail modal** gains a **"Session Close-out"** section on the teacher/school calendars (past dates only): *Mark as taught* / *Mark cancelled*, and *Close attendance (not marked)* when attendance was never taken.
- **Admin sidebar → Enquiries** (new entry, between Courses and Assessments). Lists Enroll and Contact form submissions from the public site with New / Contacted / Closed filter tabs and a per-row status dropdown. (The notification bell shows new-enquiry notifications but clicking one doesn't yet deep-link — open Enquiries from the sidebar.)

### Previous release (1 Sep 2026) — still included here

Shipped in the immediately preceding build, already baked into these same zips — listed for anyone who skipped that deploy:

- **Billing — Customers API.** Admin-only `GET /api/billing/customers` and `GET /api/billing/customers/:hubId` — a "customer" is a learning hub, derived on the fly (no table, no migration).
- **Competencies — duplicate a Performance Band's setup to the next level.** `POST /api/curricula/:id/competencies/bands/:bandId/duplicate-to-next` — copies a band's competencies, per-indicator % weights and advancement thresholds onto the next band in the *same* Developmental Stage's ladder, overwriting it. One stage only, never across stages.
- **Frontend:** Tech Educator → Assessments rebuilt as a per-course carousel (pages every session, not just ones with an assessment); Billing split into Customers · Invoices · Payments tabs; Performance Bands ⋮ menu "Duplicate to \<next band\>"; Tech Educator → Claims placeholder nav entry; Learning Hub Activate/Deactivate button with cascade confirm dialog.
- **Migration** `20260831100000_add_advancement_min_to_performance_bands.js` (adds `advancementMin` to `performance_bands`, existing bands get `0`) — from the 31 Aug build, still included.
- Diagnostic issuing one-per-age-bracket; no DOB → no auto-diagnostic; stale unstarted diagnostics pruned. Curriculum name unique (case/space-insensitive). Account deactivation model (`PATCH /api/teachers/:id/status`, hub cascade). Billing documents carry `issuedBy` + `learner`. Vector-PDF billing documents + learner report PDF. Dependency `jspdf-autotable` (already baked in).

---

## How Frontend and Backend Connect (REST API)

The frontend and backend are two separate applications that communicate over HTTP using a **REST API**.

```
Browser (curriculum.digifunzi.com)
        ↓  HTTP requests (Axios)
API Server (nodeapp.digifunzi.com)
        ↓  reads/writes (Knex)
MySQL database
```

### What each part does — **this file is the Live copy** (`dcf.digifunzi.com` / `dcf-api.digifunzi.com`)

> This `Guide/live/DEPLOYMENT.md` and `Guide/dev/DEPLOYMENT.md` started as the same file — the
> steps are identical either way (see "Two environments" above), only the domains/zips differ.
> Every domain below is Live's own; the Dev copy under `Guide/dev/` uses
> `curriculum.digifunzi.com` / `nodeapp.digifunzi.com` instead.

**Frontend** (`dcf.digifunzi.com`)
- Serves static HTML, CSS and JavaScript files
- Has no data of its own
- Every page load or user action sends an API request to the backend

**Backend** (`dcf-api.digifunzi.com`)
- A running Node.js/Express server
- Receives requests from the frontend
- Reads and writes data via a MySQL database (through Knex)
- Sends data back as JSON responses

### Example — creating a curriculum:
1. User fills the form and clicks **Save** on `dcf.digifunzi.com`
2. Frontend sends `POST https://dcf-api.digifunzi.com/api/curricula`
3. Backend receives it, saves it to the `curricula` table
4. Backend responds with the saved data
5. Frontend updates the UI

### The connection point
`VITE_API_URL=https://dcf-api.digifunzi.com` in `client/.env.live` is what tells the Live frontend build where to send all API requests (`npm run build:live` reads this file — see "Two environments" above; plain `npm run build` reads `client/.env.production`, Dev's own URL, instead). This value gets baked into the build — which is why rebuilding is required whenever it changes.

`client/.env.live` is a separate file from `client/.env` (local dev, `http://localhost:5000`) and `client/.env.production` (Dev deploy, `https://nodeapp.digifunzi.com`). If `client/.env.live` doesn't exist, create it before building:
```
VITE_API_URL=https://dcf-api.digifunzi.com
```
Without it, `npm run build:live` falls back to the next env file Vite finds and bakes in the wrong backend URL.

---

## Backend Deployment (Node.js / cPanel)

### cPanel Node.js App Settings
| Setting | Value |
|---|---|
| Node.js version | 22.23.2 |
| Application mode | Development |
| Application root | `dcf-api.digifunzi` |
| Application URL | `dcf-api.digifunzi.com` |
| Application startup file | `src/server.js` |

### Environment Variables (set in cPanel Node.js panel)
| Name | Value |
|---|---|
| CLIENT_URL | https://dcf.digifunzi.com |
| PUBLIC_SITE_URL | *(optional)* the marketing site's origin(s), **comma-separated** — e.g. `https://africa.digifunzi.com,http://localhost:4199,http://localhost:5175` (deployed site + its build-time prerender origin + the landing team's local dev, per `Guide/WEBSITE_INTEGRATION_CONTRACT.md` §5). Leave unset and the `/api/public/*` routes still work for server-to-server calls; only a browser on an unlisted origin gets CORS-blocked. |
| API_PUBLIC_URL | *(optional, carried forward)* this API's own external base, e.g. `https://dcf-api.digifunzi.com`. Used to turn stored `/uploads/...` paths into absolute URLs in `/api/public/*` responses, since the landing site reads them cross-origin. Leave unset in a pinch — public responses fall back to the raw stored path. |
| PUBLIC_CONTENT_ADMIN_ID | **Required for the public marketing site's Pathways and Diagnostic pages** (as of the 9 Sep follow-on — see "This release" above). The `users.id` of the admin whose **Curriculum → Competency Framework** is the public-facing one — `/api/public/pathways[/:idOrSlug]` and `/api/public/diagnostics/*` (five endpoints) serve **only that admin's** operational pathways. **This id is database-specific** — Dev and Live have separate databases with separate admin accounts, so each environment needs its own value (do **not** copy Dev's into Live). To find it for an environment: log into that environment's portal as the intended public-content admin and `GET /api/auth/me` (or check the URL / a network response — it returns `{ "id": "…" }`); or run `SELECT id, email FROM users WHERE role='admin'` against that environment's DB. **Leave unset and all five of those endpoints return `503`** and the website's Pathways section shows an empty state. Nothing else in the app depends on it. |
| SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS | outbound email — password reset, invoices and receipts, emailed notifications, lead auto-ack and staff reply. Brevo: `smtp-relay.brevo.com` / `587` / the SMTP login (`…@smtp-brevo.com`) / the SMTP key (`xsmtpsib-…`). Leave every one unset and nothing is emailed — nothing else breaks. See "This release (1 Oct 2026, third follow-on)" |
| BREVO_API_KEY | Brevo API key (`xkeysib-…`). When set, email is sent through Brevo's HTTP API (port 443) instead of SMTP — **required on this host**, which blocks outbound SMTP. With it set, the `SMTP_*` variables are ignored |
| MAIL_FROM | the From header for outbound mail: `Digifunzi <no-reply@digifunzi.com>`. Must be a sender verified in Brevo on an authenticated domain. Falls back to `SMTP_USER` if unset |
| MAIL_REPLY_TO | *(optional)* Reply-To header on outbound mail — an inbox someone reads. A hub's invoice email replies to that hub instead |
| MAIL_BRAND_NAME | *(optional)* the product name account emails are signed with. Default `Digifunzi`; `Capable` on Capable |
| PASSWORD_RESET_MINUTES | *(optional)* minutes an emailed password-reset link stays valid. Default `60` |
| NODE_ENV | development |
| DB_HOST | 127.0.0.1 (or `localhost` — whatever cPanel's MySQL Databases tool shows) |
| DB_PORT | 3306 |
| DB_USER | the MySQL user created for **Live's own** database (cPanel-prefixed, e.g. `cpaneluser_dcf`) — never Dev's user |
| DB_PASSWORD | that MySQL user's password |
| DB_NAME | the MySQL database created for **Live** (also cPanel-prefixed) — never Dev's database |
| JWT_SECRET | a long random string, **different from Dev's** — a compromised dev secret must not also compromise live sessions |
| ADMIN_EMAIL | Live's own first-admin login email — not Dev's |
| ADMIN_PASSWORD | Live's own first-admin login password — not Dev's |
| ADMIN_NAME | optional, defaults to "Admin User" |

### One-time: create the MySQL database

Before the first deploy under MySQL, in cPanel go to **MySQL Databases**:
1. Create a new database (cPanel will prefix it with your account username)
2. Create a new MySQL user with a strong password
3. Add that user to the database with **All Privileges**
4. Note the full (prefixed) database name, username, and password — those go into `DB_NAME`/`DB_USER`/`DB_PASSWORD` above

### Steps to Deploy / Re-deploy Backend

> The app now migrates its own database schema and creates the first admin login automatically on every restart (see `src/server.js`) — there is no separate manual migration or data-sync step anymore. **This release adds five new migrations** (see "This release" above — read the ⚠️ note before restarting) which the Restart applies for you; check the app log afterwards to confirm they ran without error. `backend-deploy.zip` is **code-only**: `src/`, `knexfile.js`, `package.json`, `package-lock.json`. **`knexfile.js` lives at the app root, not inside `src/`** — don't forget it when rebuilding the zip by hand, the app will fail to start without it.

1. **Create the deployment zip** from the project root:
   - Include: `src/`, `knexfile.js`, `package.json`, `package-lock.json`
   - Exclude: `node_modules/`, `.env`, `uploads/`
   - The ready-made zip is: `backend-deploy.zip` (this one, under `Guide/live/`)

2. **In cPanel File Manager**, navigate to the `dcf-api.digifunzi` folder — **not** `curriculum.digifunzi` (that's Dev's app root; Live is a completely separate cPanel Node.js app, see "Two environments" above)

3. **Delete** existing files (code only — leave `uploads/` alone):
   - `src/` folder
   - `knexfile.js` (if present from a previous deploy)
   - `package.json`
   - `package-lock.json`
   - the old `data/` folder, if still present from before the MySQL migration — it's no longer read by the app at all and can be removed once you're confident the cutover worked

4. **Upload** `backend-deploy.zip` into `dcf-api.digifunzi`

5. **Extract** — right-click `backend-deploy.zip` → Extract
   - After extraction, confirm `src/server.js`, `knexfile.js`, and `src/modules/auth/auth.routes.js` are directly inside `dcf-api.digifunzi`
   - If the zip extracted into an extra nested folder, move the contents up one level before restarting the app

6. **In cPanel Node.js panel** (the `dcf-api.digifunzi` app, not Dev's):
    - Confirm the `DB_*`/`JWT_SECRET`/`ADMIN_*` environment variables above are set to **Live's own values**
    - **Set `PUBLIC_CONTENT_ADMIN_ID`** to Live's own value — see the env table. Get it by logging into `https://dcf.digifunzi.com` as the admin whose Competency Framework should be public and checking `GET https://dcf-api.digifunzi.com/api/auth/me` (or `SELECT id,email FROM users WHERE role='admin'` on Live's DB). **This is different from Dev's value — do not reuse it.** If you skip this, `/api/public/pathways` and every diagnostic endpoint return `503` and the marketing site's Pathways section is empty.
    - Click **Run NPM Install** — wait for it to complete
    - Click **Restart** — this is what actually builds the database schema and creates the admin login (via the automatic startup migration). Check the app's log after restarting to confirm it started cleanly rather than crash-looping (a bad `DB_*` value is the most likely cause of a failed start).
    - **Then do the required manual step from "This release" above** — reassign each admin's hubs/curricula/courses/assessments back to themselves via Settings → Admins → Move to Another Admin, once the frontend deploy below is also done (that UI ships in this same release).

7. **Test** — visit `https://dcf-api.digifunzi.com`  
   Expected response: `{ "message": "API is running" }`, then confirm you can log in at `https://dcf.digifunzi.com` with Live's own `ADMIN_EMAIL`/`ADMIN_PASSWORD`.

8. **Verify the public pathways feed** — `curl https://dcf-api.digifunzi.com/api/public/pathways`:
   - `503` → `PUBLIC_CONTENT_ADMIN_ID` is unset or wrong (step 6).
   - `[]` (empty array) → the env var is set, but that admin's Competency Framework has **no pathway with an active course** yet. Add courses to at least one pathway (portal → Curriculum → Competency Framework). The marketing site only shows pathways that have courses.
   - A non-empty array of real pathway names → working. Open one on the site to confirm its courses render.

### Uploaded files (cover images, inline images, attached documents)

Uploaded files are saved to `server/uploads/` and served directly at `https://dcf-api.digifunzi.com/uploads/<filename>` — no extra cPanel configuration is needed, the server does this itself (`app.js` already serves that folder statically).

### Login/data sync

There's no separate sync step anymore — the live MySQL database is authoritative on its own, the same way localhost's is. If localhost and live ever need the same data (e.g. testing against a copy of live data), that means backing up the live MySQL database (`mysqldump`) and restoring it wherever it's needed, not copying JSON files.

### Full data reset (rare — only when you mean to wipe live data)

To reset the live database to empty (keeping schema/tables intact), truncate its tables directly — there's no zip-based shortcut for this anymore since data lives in MySQL, not files. Take a `mysqldump` backup first unless you're certain you don't need the data. `uploads/` is still just a folder of files if you also want to clear uploaded content — delete its contents directly in cPanel File Manager.

---

## Frontend Deployment (React / cPanel Static)

### Steps to Deploy / Re-deploy Frontend

1. **Confirm `client/.env.live` exists** with:
   ```
   VITE_API_URL=https://dcf-api.digifunzi.com
   ```
   (See "The connection point" above — create it if missing. `client/.env` and
   `client/.env.production`, used for local dev and Dev's own deploy, do not need to change.)

2. **Build** the React app **for Live specifically** — not plain `npm run build`, which bakes in
   Dev's API URL instead:
   ```bash
   cd client && npm run build:live
   ```
   This generates `client/dist/` containing `index.html` and `assets/`

3. **Zip the assets folder** (needed because cPanel cannot upload folders directly):
   - Zip the `assets` **folder itself**, not its loose contents — from `client/dist/` run `zip -r assets.zip assets` so the archive holds `assets/…` paths and extracts back into an `assets/` folder.
   - The ready-made zip is: `assets.zip` (under `Guide/live/`, already built this way — 66 entries, all under `assets/`).

4. **In cPanel File Manager**, navigate to the `dcf.digifunzi.com` document root — **not**
   `curriculum.digifunzi.com` (Dev's own static site root)

5. **Delete the previous build's files** so old hashed chunks don't linger:
   - the whole `assets/` folder
   - `index.html`
   (Leave `.htaccess` alone — unless a release ships a new one, as 17 Nov 2026 does.)

6. **Upload**:
   - `index.html` from `Guide/live/` (or `client/dist/`, same file)
   - `assets.zip` from `Guide/live/`

7. **Extract** `assets.zip` — right-click → Extract. It creates `dcf.digifunzi.com/assets/` with all the JS/CSS/font files inside. Confirm `assets/index-CJsTNRbk.js` exists after extracting; if the extractor made a nested `assets/assets/`, move it up one level.

8. **Delete** `assets.zip` after extraction

9. **`.htaccess`** in `dcf.digifunzi.com` — since 17 Nov 2026 it comes with the bundle (`Guide/<env>/.htaccess`, built from
   `client/public/.htaccess`): page routing plus browser caching. Upload it when a release says so, replacing the old one.
   The routing part, if you ever need to write it by hand:
   ```apache
   Options -MultiViews
   RewriteEngine On
   RewriteCond %{REQUEST_URI} !^/assets/
   RewriteCond %{REQUEST_FILENAME} !-f
   RewriteRule ^ index.html [QSA,L]
   ```

10. **Test** — visit `https://dcf.digifunzi.com`

---

## Re-deploying After Code Changes

### Backend changes only:
- Repeat Backend steps 1–7

### Frontend changes only:
- Repeat Frontend steps 1–10

### Both changed:
- Deploy backend first, then frontend — **and do the required manual reassignment step
  ("This release" above) only after both are deployed**, since the "Move to Another Admin" UI is
  itself part of this frontend deploy.

---

## Deployment Files (this folder, `Guide/live/`)
| File | Purpose |
|---|---|
| `backend-deploy.zip` | Ready-to-upload backend zip — `src/`, `knexfile.js`, `package.json`, `package-lock.json` (code only; no node_modules, no .env, no uploads). **Rebuilt 10 Sep 2026** — includes every migration through `20260910143000_create_competitions.js` (the five 10 Sep migrations apply automatically on Restart — see "This release (10 Sep 2026)" at the top). No new dependency, so **Run NPM Install** on Restart is safe either way. **Byte-identical to `Guide/dev/backend-deploy.zip`** — same code, only each cPanel Node app's `.env` differs. |
| `assets.zip` | Ready-to-upload curriculum-portal assets zip, built with `npm run build:live` (bakes in `https://dcf-api.digifunzi.com`, **not** Dev's URL). Zipped as the `assets` **folder** (66 entries). **Rebuilt 10 Sep 2026** — `index-CJsTNRbk.js` / CSS `index-CPRP9smp.css`. Portal UI changed this release ("Programs & Competitions" page + Track editor, Program bootcamp-sale card, hub Delivery control). |
| `index.html` | The built portal entry file (`client/dist/index.html`, Live build) — upload alongside `assets.zip`, don't extract. Its `<script src>` hash must match the `index-*.js` inside `assets.zip` — both **`index-CJsTNRbk.js`** in this build. |
| `africa-digifunzi-com-dist.zip` | Ready-to-upload **digifunzi-landing** website build (its own repo — `github.com/kkg-kevin/curriculum-web`). Extract into the website document root, overwriting. Built with `VITE_API_URL=https://nodeapp.digifunzi.com` (Dev's backend — the same value the site's `.env.production` carries; confirm/rebuild for a Live-backend site). **Rebuilt 10 Sep 2026.** The list pages (`/bootcamps`, `/competitions`, `/pathways`, `/store`) are pre-rendered; **`/bootcamps/:slug` and `/competitions/:slug` detail pages ship SPA-only** because those endpoints weren't live on the backend yet at build time — the pages work at runtime, just not pre-rendered for SEO. **After the backend is deployed, re-run `npm run deploy:build` in `digifunzi-landing` and re-upload** to pre-render them. |

### Rebuilding these zips by hand (Git Bash, from the project root)

Use Info-Zip `zip`, **not** PowerShell `Compress-Archive` (it writes `\` path separators that
break Linux/cPanel extraction).

```bash
# --- curriculum portal (Live build) ---
cd client && npm install && npm run build:live && cd ..
cp client/dist/index.html Guide/live/index.html
rm -f Guide/live/assets.zip
(cd client/dist && zip -r -X -q ../../Guide/live/assets.zip assets)

# --- curriculum backend (same zip for Dev and Live) ---
rm -f Guide/live/backend-deploy.zip Guide/dev/backend-deploy.zip
(cd server && zip -r -X -q /tmp/backend-deploy.zip src knexfile.js package.json package-lock.json -x "src/**/*.test.js")
cp /tmp/backend-deploy.zip Guide/live/backend-deploy.zip
cp /tmp/backend-deploy.zip Guide/dev/backend-deploy.zip

# --- digifunzi-landing website (its own repo, checked out at ./digifunzi-landing) ---
cd digifunzi-landing && npm install && npm run deploy:build && cd ..
cp digifunzi-landing/Guide/africa-digifunzi-com-dist.zip Guide/live/africa-digifunzi-com-dist.zip
cp digifunzi-landing/Guide/africa-digifunzi-com-dist.zip Guide/dev/africa-digifunzi-com-dist.zip

# --- verify — no backslash paths (all must print 0) ---
unzip -l Guide/live/assets.zip | grep -cF '\'
unzip -l Guide/live/backend-deploy.zip | grep -cF '\'
unzip -l Guide/live/africa-digifunzi-com-dist.zip | grep -cF '\'
unzip -l Guide/live/assets.zip | grep -c '^\s*0.*assets/$'   # 1 — the assets/ folder entry
# --- verify the right backend URL is baked in ---
grep -o 'dcf-api.digifunzi.com\|nodeapp.digifunzi.com\|localhost:5000' client/dist/assets/index-*.js | sort -u   # Live portal → dcf-api only
```

---

## Post-deploy smoke test

Run these after the backend Restart (replace `<BE>` with the backend URL —
`https://dcf-api.digifunzi.com` for Live, `https://nodeapp.digifunzi.com` for Dev).

```bash
BE=https://dcf-api.digifunzi.com

# 1. backend up
curl -s $BE/                                             # → {"message":"API is running"}

# 2. public pathways (needs PUBLIC_CONTENT_ADMIN_ID set — else 503)
curl -s $BE/api/public/pathways | head -c 200            # → a JSON array of pathways

# 3. a pathway's diagnostic block
curl -s "$BE/api/public/pathways/<some-slug>" | grep -o '"diagnostic":{[^}]*}'

# 4. contact-free diagnostic submit → returns attemptId, NO leadId
curl -s -X POST "$BE/api/public/diagnostics/<some-slug>/submit" \
  -H 'Content-Type: application/json' \
  -d '{"answers":[],"childName":"Smoke Test","childAge":10}' | grep -o '"attemptId":"[^"]*"'

# 5. shareable report fetch (paste the attemptId from step 4)
curl -s "$BE/api/public/diagnostics/attempts/<attemptId>" | head -c 200

# 6. the removed route is gone
curl -s -o /dev/null -w '%{http_code}\n' -X PATCH "$BE/api/public/leads/x"   # → 404

# 7. the enroll lead path still works
curl -s -X POST "$BE/api/public/leads" -H 'Content-Type: application/json' \
  -d '{"parentName":"Smoke Test","parentEmail":"smoke@example.com","interestedIn":"project"}' | grep -o '"ok":true'
```

Then, in a browser:
- `https://africa.digifunzi.com/pathways` — pathway cards render
- `https://africa.digifunzi.com/pathways/<slug>` — "Take the diagnostic" button shows (if that
  pathway has a public diagnostic configured — see `Guide/PUBLIC_DIAGNOSTIC_SETUP.md`)
- Take a diagnostic → the report renders on submit → "Download PDF" opens the print dialog
- Check the portal's **Enquiries** page — the diagnostic must **not** have created an entry;
  only submitting the Enroll form does.

Clean up the smoke-test rows afterwards: `DELETE FROM public_diagnostic_attempts WHERE
childName='Smoke Test'; DELETE FROM leads WHERE email='smoke@example.com';`
