# IslandGo: ferry and speedboat booking

Search, seats, checkout, tickets, operator portal and Super Admin dashboard for speedboats and ferries.
The name, texts, footer pages and social links are set in Super Admin > Website. Announcements and adverts are in Super Admin > Announcements and Adverts. Preview locally with `npm run dev` (demo data in memory, no database needed).

## Put it online

You need free accounts at GitHub, Supabase and Netlify. A computer makes the upload easier.

1. **Supabase.** Create a project and save its database password. Press Connect, choose *Transaction pooler*, and copy the address (port 6543). Put your password where it says `[YOUR-PASSWORD]`.
2. **GitHub.** Create a private repository and upload everything in this folder.
3. **Netlify.** Choose *Add new project*, then *Import an existing project*, and pick the repository. The build settings are already filled in.
4. **Netlify environment variables.** Add the names in `.env.example`. For a first look, set `DATABASE_URL`, `APP_SECRET`, `SITE_URL` and `DEMO_MODE=1`. Deploy again.
5. Open the site. The tables and demo data are created by themselves. Demo trips can take a few minutes to appear.

## Go live with real customers

Use a **new, empty Supabase project** for the real site, so no demo account can ever sign in.

1. Leave out `DEMO_MODE`. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before the first visit.
2. Set your real bank account in Super Admin > Fees and rules. Set your name and contacts in Website.
3. Add `BML_API_KEY` with `BML_MODE=sandbox`. Make one payment that succeeds and one that fails. Then change to the live key and `BML_MODE=live`. **Until a key is set, checkout uses the test page and anyone can get a ticket marked as a demo.**
4. Add `RESEND_API_KEY` and `MAIL_FROM` so tickets are emailed. Your domain must be verified with Resend.
5. Refunds and operator settlements are recorded here, but you send the money yourself from the bank or the BML portal.
6. Have a lawyer check the cancellation terms and your privacy notice.

## How seats are protected

Each journey covers the segments between its stops. The database has a rule (`seat_never_sold_twice` in `db/schema.sql`) that refuses two reservations for one seat on overlapping segments, whatever the app does. Every booking also locks the trip first.

## Where things are

| Folder | What it holds |
| --- | --- |
| `public/` | The website. Dhivehi words are in `public/js/ui.js` under `DV` |
| `server/services.js` | Booking, payment, cancellation and change rules |
| `server/core.js` | The API and who may use each part |
| `server/gateways.js` | Test payments and BML Connect |
| `netlify/functions/` | The live server, and the job that runs every minute |
| `tests/run.js` | The workflow tests: `PGPORT=5432 npm test` with a local PostgreSQL that has btree_gist |
