# CohortEngine — setup guide (Phase 0)

This connects CohortEngine to Google (data + sign-in) and publishes it on GitHub Pages.
It takes about 45 minutes and is done once. You need:

- The **Gmail account that will own CohortEngine's data**. Turn on 2-Step Verification for it and add a recovery phone/email that belongs to the organisation.
- Your **GitHub account**.

Until these steps are done, the app runs in **demo mode** (data stays in your browser only).

---

## How the pieces fit

```
Browser (GitHub Pages)  ──►  Apps Script web app  ──►  Google Sheet "CohortEngine Data"
 web/ folder                   backend/ folder           Google Drive "CohortEngine Files"
 staff sign in with Google     checks sign-in + roles
```

The browser never opens the Sheet or Drive directly. Only the Apps Script (running as the CohortEngine Gmail) does.

---

## Step 1 — Publish the web app on GitHub Pages

1. Create a new repository on GitHub, e.g. `cohortengine`.
   - On a free GitHub plan, Pages needs a **public** repository. That's fine: the repository holds **code only**. Student data lives in Google, never in GitHub. `.gitignore` keeps the spec, reference screenshots and other private files out.
2. Push this project folder to the repository (`main` branch).
3. On GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. The workflow in `.github/workflows/pages.yml` publishes the `web/` folder. After a minute, the site is live at
   `https://<your-github-username>.github.io/<repository-name>/`
   Note this address. It's your **app URL**.

## Step 2 — Create the Google sign-in client ID

Sign in to Google **as the CohortEngine Gmail** for steps 2–4.

1. Open <https://console.cloud.google.com/> and create a project named **CohortEngine**.
2. **APIs & Services → OAuth consent screen** (or "Google Auth Platform → Branding"):
   - App name **CohortEngine**, user support email = the CohortEngine Gmail, developer contact = the same.
   - Audience / user type: **External**.
   - Scopes: none extra (sign-in only uses email + profile).
   - **Publish the app** ("In production"). Basic sign-in needs no Google verification. If you leave it in "Testing", only listed test users can sign in.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type **Web application**, name `CohortEngine web`.
   - **Authorized JavaScript origins**:
     - `https://<your-github-username>.github.io`
     - `http://localhost:8080` (for testing on your computer)
   - No redirect URIs needed.
4. Copy the **Client ID** (ends with `.apps.googleusercontent.com`).

## Step 3 — Create the Apps Script back end

1. Open <https://script.google.com/> → **New project**. Rename it **CohortEngine API**.
2. **Project Settings** (gear icon) → tick **Show "appsscript.json" manifest file in editor**.
3. Build the back end on your computer: `powershell -ExecutionPolicy Bypass -File tools\build.ps1`. This creates `build\CohortEngine.gs`, one file containing the shared rules (`shared/`) and the Google adapter (`backend/Platform.gs`).
4. Back in the Apps Script **Editor**:
   - Open `appsscript.json` and replace its content with `backend/appsscript.json`.
   - Open `Code.gs`, select all and paste the whole of `build\CohortEngine.gs`. Open the file as UTF-8, or characters like “–” get garbled.
   - Click **Save**.
4. **Project Settings → Script properties → Add script property**:

   | Property | Value |
   |---|---|
   | `ADMIN_EMAIL` | Google email of the first Super Admin (the person who will set things up) |
   | `ADMIN_NAME` | Their name (optional) |
   | `GOOGLE_CLIENT_ID` | The Client ID from step 2 |

5. In the editor, choose the function **`setup`** in the toolbar and click **Run**.
   - Google asks for permission: **Review permissions → choose the CohortEngine Gmail → Advanced → Go to CohortEngine API (unsafe) → Allow**. It says "unsafe" only because it's your own unverified script.
   - The log ends with links to the new **CohortEngine Data** spreadsheet and **CohortEngine Files** folder.
6. Choose **`installTriggers`** → **Run** once. This schedules a nightly backup of the spreadsheet (kept for 30 days in `CohortEngine Files/Backups`).

Running `setup` again later is safe. It only adds missing tabs, columns and seed data.

## Step 4 — Deploy the back end as a web app

1. **Deploy → New deployment → ⚙ Select type → Web app**.
   - Description: `CohortEngine API`
   - **Execute as: Me** (the CohortEngine Gmail)
   - **Who has access: Anyone**. Required so the GitHub page can reach it. Every request still needs a valid Google sign-in of a registered, active user.
2. **Deploy** → copy the **Web app URL** (ends with `/exec`).

**When the back end code changes later:**
1. Run `tools\build.ps1`.
2. Paste `build\CohortEngine.gs` over `Code.gs`, then save.
3. Run `setup` once. It adds any new sheet tabs and columns and keeps all data.
4. **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**. The URL stays the same.

**Encryption key:** ID and bank numbers are encrypted with the script property `ENC_KEY`, which `setup` creates. Run `showEncryptionKey` once and keep the value offline (for example in a password manager). Without it, those numbers cannot be read back from a backup.

## Step 5 — Connect the web app

1. Edit `web/config.js`:
   ```js
   window.COHORT_CONFIG = {
     API_URL: 'https://script.google.com/macros/s/XXXX/exec',
     GOOGLE_CLIENT_ID: 'XXXX.apps.googleusercontent.com'
   };
   ```
2. Commit and push. GitHub Pages redeploys automatically.
3. Open your app URL and **Sign in with Google** as the `ADMIN_EMAIL` account.

## Step 6 — First things to do in the app

1. **Settings → Organisation**: phone, email, PAN, signatory name.
2. **Projects → JRP-2026**: enter the sanctioned amount and check the targets.
3. **Centres**: add each Employment Exchange's contact person, address and map location.
4. **Users → Add user**: each staff member with the Google email they'll sign in with, their role and centres. For Employment Exchange or department officials, use the **Viewer** role and tick only their centre(s)/project.

---

## Testing on your computer

```powershell
python -m http.server 8080 -d web
```
Then open <http://localhost:8080>. With an empty `API_URL` this is demo mode.

## Rules to keep the data safe

- **Never share the "CohortEngine Data" spreadsheet or the Drive folder** with anyone. Give people access through CohortEngine user accounts instead.
- Don't rename tabs or header cells in the spreadsheet. Adding rows by hand is not recommended; use the app (it keeps the audit log).
- Deactivate accounts of people who leave, the same day.
- Keep the CohortEngine Gmail password and 2-Step Verification with at least two trusted people.
- Nothing secret is in `web/config.js`. The Client ID and API URL are meant to be public; access control happens in the back end.
