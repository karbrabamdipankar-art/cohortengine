# CohortEngine

Training management platform for **The Beginners**: students, batches, trainers, attendance, class photos, kits, reports and project finance.

- **Front end:** static web app in `web/`, published with GitHub Pages
- **Back end:** Google Apps Script in `backend/`
- **Data:** Google Sheets; **files:** Google Drive; **sign-in:** Google accounts

## Status

- **Phase 0 (foundation):** Google sign-in, roles & permissions, users (activate/deactivate, view-only accounts), centres, projects, settings, dropdown lists, audit log, nightly backups.
- **Phase 1a:** courses (units, kit, certificate issuer), trainers, students (encrypted ID/bank numbers, import of referral lists with duplicate checks), batches (enrol students, drop-outs, generated day-by-day schedule, holidays).
- **Phase 1b:** day board, trainer check-in/out with distance, one-tap attendance, stamped class photos to Drive, daily reports, attendance register.
- **Phase 1c:** kit issue with signature or tick and per-centre stock, external test/course results (manual or import), placement support log, follow-ups for absentees and drop-outs.

Other modules show as "coming soon" in the menu.

## Try it now (demo mode)

```powershell
python -m http.server 8080 -d web
```

Open <http://localhost:8080> and pick a demo role. With no `API_URL` in `web/config.js`, all data stays in your browser.

## Go live

Follow [docs/SETUP.md](docs/SETUP.md).

## Layout

```
shared/core.js      all data rules (permissions, validation, batches, import…) — single source of truth
shared/seed.js      starting data (lists, centres, course, project)
backend/Platform.gs Google adapter: Sheets, Drive, encryption, sign-in, setup, backups
tools/build.ps1     builds build/CohortEngine.gs (paste into Apps Script) and web/js/core.gen.js
tests/              node tests/core.test.mjs ; node tests/platform.test.js
web/                Web app (GitHub Pages)
  config.js         API URL + Google client ID   (add ?demo to the address for browser-only demo mode)
  js/core.gen.js    generated copy of shared/ used by demo mode
  js/pages/         pages
docs/SETUP.md       go-live guide
.github/workflows/  Pages deployment
```

After changing anything in `shared/` or `backend/`, run `tools\build.ps1` and the tests, then update Apps Script (docs/SETUP.md).
