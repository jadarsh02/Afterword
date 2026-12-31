# Afterword

A personal, responsive reading journal: your books, reviews, and the moments that stay with you. Built with Next.js, TypeScript, and Supabase.

## Features

- Search Open Library by title, author, or ISBN; inspect descriptions, covers, and editions.
- See up to six book suggestions while typing in **Find a book**. Suggestions begin after two characters and a short pause; use the arrow keys and Enter to open a book, or Escape to dismiss them. Regular search remains available if suggestions fail.
- Choose **Light**, **Dark**, or **System** in the header. The choice is saved on the current browser; System follows the device's appearance setting.
- Add missing books manually.
- Track Want to read, Currently reading, Finished, and Did not finish.
- Marking Finished requires a half-star rating from 0.5 to 5; written reviews are optional. Rating/review inputs appear only for Finished books.
- Keep multiple memorable moments, reflections, short quotations, and edition-specific chapter/page references. Spoilers are initially hidden.
- Filter your collection by reading status, title/author, genre, or minimum rating; switch grid/list views.
- Discover similar books through catalog subjects/authors; personal suggestions use finished books rated at least 4 stars.
- Sync saved entries across devices; revision checks reject stale writes instead of silently overwriting another device.
- Autosave **unsaved editor drafts locally**, including a pending moment. Explicitly save the book to sync them to the cloud.
- Export/import versioned JSON backups. Import merges by book ID and asks before replacing matching entries.

## Privacy model: no accounts or login screen

This is a **single-user application**, not a public community site. It uses a secret personal link as a bearer capability. That is access control, although there are no user accounts or login forms.

Open `https://YOUR_SITE/#access=YOUR_SECRET` on each device. The browser exchanges the fragment for a signed, HttpOnly, SameSite=Strict cookie and removes the fragment from the address. Sessions last seven days; reopen your original link to reconnect. Keep the original link in a private password manager. The secret is never sent as a URL query or stored in browser local storage.

Anyone possessing your link can read or edit the entire collection. Use a high-entropy secret, HTTPS hosting, a dedicated Supabase project, and keep access links out of chat, screenshots, analytics, and shared bookmarks. Rotate `AFTERWORD_ACCESS_SECRET` and redeploy to invalidate existing links and sessions.

Only server routes access Supabase, using its secret API key. RLS is enabled with no browser policies; `anon` and `authenticated` have no table privileges. The frontend must **never** receive the Supabase secret key. Do not add `NEXT_PUBLIC_` to any configuration variable.

Book search/details are public. Collection read/write endpoints require the session cookie; mutations additionally require a same-origin request. React renders reviews and catalog text as text, not HTML.

Browser drafts and downloaded backups contain your notes. Disconnecting removes the session but does not delete drafts; discard them from the book editor or clear this site's browser storage on a shared device.

## Local quickstart

Requires Node.js **22.18+** (Node 24 LTS recommended) and npm.

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open `http://localhost:3000`. Search and manual book entry are available before cloud setup, but saving remains disabled until the private collection connects. Unconfigured storage reports an explicit error; there is no fake-success fallback or production in-memory database.

### Set up Supabase on the Free plan

1. Create a **dedicated Free project** at [Supabase](https://supabase.com/dashboard). Do not select paid resources or upgrade.
2. Open SQL Editor and run [supabase/schema.sql](supabase/schema.sql). It creates the private single-row collection. Running it again does not erase existing entries.
3. From the project's connection/API settings, copy its HTTPS project URL and **secret API key** (`sb_secret_...`) to `.env.local`:

   ```dotenv
   SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   SUPABASE_SECRET_KEY=YOUR_SERVER_ONLY_SECRET_KEY
   AFTERWORD_ACCESS_SECRET=YOUR_RANDOM_PERSONAL_SECRET
   OPEN_LIBRARY_CONTACT_EMAIL=YOUR_CONTACT_EMAIL
   ```

4. Generate a personal secret locally (never paste it into this chat):

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

5. Restart the development server and open `http://localhost:3000/#access=YOUR_RANDOM_PERSONAL_SECRET`.
6. Add a book, refresh the page, and confirm the entry persists. The Supabase secret key and your personal-link secret are different credentials.

`OPEN_LIBRARY_CONTACT_EMAIL` is sent only to Open Library to identify this application's catalog requests. Without it, requests use a slower queue.

### Deploy for cross-device access, without a paid plan

1. Push the application to a **personal** GitHub repository; never commit `.env.local`.
2. Import it into a [Vercel Hobby](https://vercel.com/docs/plans/hobby) project and select Next.js. Hobby is for personal, noncommercial use; organization-owned repositories may require a paid team plan.
3. Add the four server environment variables above to the production environment. Do not expose your production secrets to untrusted preview deployments.
4. Deploy, then open the resulting HTTPS URL with your personal fragment link on each device.
5. Keep Supabase on **Free** and Vercel on **Hobby**. Use the included hosting subdomain instead of buying a domain.

This application uses no paid book APIs, AI services, image-optimization service, or database extensions. Free providers still impose usage/storage limits and can pause inactive projects or change their plans. There is no promise of unlimited usage or guaranteed uptime. Check dashboards and current [Supabase pricing](https://supabase.com/pricing) / [Vercel limits](https://vercel.com/docs/plans/hobby) before deployment; do not opt into paid upgrades.

## Verify cross-device persistence

1. Open your private link on device A; add a Finished book with a rating and a memorable moment; save.
2. Open the same link on device B and use **Refresh**. The book, rating, and moment should match.
3. Edit from both devices without refreshing. After one saves, the other should get a conflict rather than overwriting it. Close its editor, refresh the collection, reopen the book, and reapply/compare the locally restored draft.
4. Export a backup, then import it and confirm the replacement prompt.
5. Open the root URL in a private browser without the link. Search should work; the collection must remain inaccessible.

These checks need your actual configured cloud project. Unit tests use isolated fakes and do not verify a live hosted database.

## Development and validation

```powershell
npm test
npm run test:coverage
npm run typecheck
npm run lint
npm run build
npm start
```

Unit/component tests fake catalog/cloud HTTP, browser storage, dialogs, time, and randomness. Coverage gates enforce at least 80% lines, statements, functions, and branches across tested collection logic, server helpers, routes, and journal components. Coverage reports are generated in `coverage/` and not committed.

[GitHub Actions](.github/workflows/ci.yml) runs dependency installation, tests/coverage, types, lint, dependency audit, and the production build. Vercel can deploy the connected repository; no cloud deployment is performed by this CI.

## Architecture and API

- `src/app`: page, layout, and Next.js route handlers.
- `src/components`: journal, book editor, accessible native dialog, recommendation display.
- `src/lib/library.ts`: typed domain model, strict validation, import format, recommendation ranking.
- `src/lib/catalog.ts`: external metadata normalization and cached catalog requests.
- `src/lib/storage.ts`: private Supabase REST access, always uncached, compare-and-swap writes.
- `src/lib/server.ts` / `access.ts`: signed sessions, origin checks, bounded JSON requests, explicit errors.
- `supabase/schema.sql`: private collection storage with RLS.

| Endpoint | Behavior |
| --- | --- |
| `GET /api/books?q=...` | Public search, 2–200 characters; returns `{ books }`. |
| `GET /api/books/OL...W` | Public work description, subjects, and up to 12 editions. |
| `POST /api/access` | Same-origin `{ token }` exchanges a valid link for a session cookie. |
| `DELETE /api/access` | Same-origin request disconnects this browser. |
| `GET /api/library` | Private `{ revision, entries }` snapshot. |
| `POST /api/library` | Private same-origin `{ revision, entries }` full collection replacement. |

Errors return `{ error: string }`: 400 invalid data, 401 missing/invalid access, 403 cross-origin mutation, 409 stale revision, 413 oversized request, 502 invalid provider response, or 503 unavailable/unconfigured provider. Unexpected errors are safely logged and return 500.

Cloud saves allow at most **1,000 books**, **100 moments per book**, and **2 MB per request**. Reviews/reflections allow 10,000 characters; short quotations allow 1,000. This keeps a one-user collection modest, but is not a provider billing guarantee.

Catalog responses are cached for one hour. A per-process queue spaces Open Library requests at 400 ms when identified or 1,100 ms otherwise. This is not a distributed rate limiter; keep the app personal/low-traffic. Open Library discourages using its public API as high-traffic commercial infrastructure.

Metadata is incomplete; a work groups multiple editions, while ISBN, language, publisher, and page count belong to an edition. Manual books are independent records and are not automatically merged with catalog books. Missing images use a designed fallback.

Recommendations are explainable subject/author matches, not an AI model. Finished/dropped books and source works are excluded. Empty metadata produces an honest empty state.

## Limitations

- No accounts, social feeds, public sharing, offline cloud writes, or background device syncing. Use **Refresh** to fetch changes from another device.
- One editable review/rating per book; no separate reread diary.
- The personal link grants full collection access; it is not appropriate for multiple unrelated users.
- Catalog metadata/cover availability and free-tier uptime are outside the application's control.
- Review/moment publication and full book text are not provided. Book metadata access does not grant rights to reproduce copyrighted text. Review providers' [licensing](https://openlibrary.org/developers/licensing) and [usage guidelines](https://openlibrary.org/developers/api) before reuse.

## Release notes

### 0.1.0

Initial personal reading journal with secret-link cloud access, book discovery, required finished-book ratings, optional reviews, memorable moments, local drafts, and JSON backup portability.
