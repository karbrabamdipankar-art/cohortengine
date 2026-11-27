# CohortEngine

Training management platform for **The Beginners**: students, batches, trainers, attendance, class photos, kits, reports and project finance.

- **Front end:** static web app in `web/`, published with GitHub Pages
- **Back end:** Google Apps Script in `backend/`
- **Data:** Google Sheets; **files:** Google Drive; **sign-in:** Google accounts

## Status

**Phase 0 (foundation)** is built: Google sign-in, roles & permissions, users (with activate/deactivate and view-only accounts), centres, projects, organisation settings, dropdown lists, audit log, nightly backups. The other modules show as "coming soon" in the menu.

## Try it now (demo mode)

```powershell
python -m http.server 8080 -d web
```

Open <http://localhost:8080> and pick a demo role. With no `API_URL` in `web/config.js`, all data stays in your browser.

## Go live

Follow [docs/SETUP.md](docs/SETUP.md).

## Layout

```
backend/            Apps Script back end (paste into script.google.com)
web/                Web app (GitHub Pages)
  config.js         API URL + Google client ID
  js/main.js        start-up
  js/api.js         API client (real or demo)
  js/mock.js        demo-mode back end (browser only)
  js/pages/         pages
docs/SETUP.md       go-live guide
.github/workflows/  Pages deployment
```
