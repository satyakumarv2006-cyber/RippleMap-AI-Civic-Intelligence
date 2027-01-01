# RippleMap AI — Supabase AI setup and shared-storage plan

## What this upgrade changes
- Adds a real zero-shot text classifier endpoint using Hugging Face inference (`facebook/bart-large-mnli`) behind a Supabase Edge Function.
- Hooks report submission to call that function when Supabase is configured. The model's category is saved as the report category, and the original user-selected category plus model score/name are retained for transparency.
- Adds a Supabase reports table and private photo bucket schema for the shared-storage phase.

## Important status truth
- AI classification is **not active until you configure Supabase, set `HF_TOKEN`, and deploy the Edge Function**.
- The existing dashboard, map, recurrence detection and admin page still use browser LocalStorage. Shared cloud storage is **not yet wired through all existing dashboard/admin CRUD paths** in this package. The SQL schema is prepared for that next integration, but it does not by itself make reports shared.
- Existing admin page is a prototype, not secure production administration. Do not add public write policies or a service-role key to browser JavaScript.
- Model confidence is a score, not a guarantee of correctness. Review the suggested category.

## Windows setup (PowerShell or Command Prompt)

### 1. Extract and open the project
1. Extract `RippleMap_AI_Supabase_Upgrade.zip` to a normal folder, e.g. `C:\Users\<you>\Documents\RippleMap_AI`.
2. Open that folder in VS Code.
3. Do not open `index.html` with `file://`; use VS Code Live Server or a local static server.

### 2. Create/configure Supabase
1. Create a project at https://supabase.com/dashboard.
2. Open **Project Settings → API** and copy the project URL and publishable/anon key.
3. Edit `js/supabase-config.js` and replace `YOUR_SUPABASE_PROJECT_URL` and `YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY` with those values.
4. Never put a `service_role` key or Hugging Face token in frontend files.

### 3. Install Supabase CLI (Windows)
Recommended if Node.js and npm are installed:
```powershell
npm install --global supabase
supabase --version
```
If npm reports a permissions issue, open a terminal with an appropriate user install or use the official Supabase CLI installation instructions.

### 4. Link and configure the Edge Function
From the project root (the folder containing `supabase`):
```powershell
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase secrets set HF_TOKEN=YOUR_HUGGING_FACE_ACCESS_TOKEN
supabase functions deploy classify-complaint
```
Get a Hugging Face access token from https://huggingface.co/settings/tokens. Use a token permitted to call inference providers. Keep it only in Supabase Edge Function secrets.

If the provider/model is unavailable for your account or is rate-limited, the function returns an error and the report is not saved by the current submit handler; retry after checking the Edge Function logs and Hugging Face access.

### 5. Test AI classification
1. Serve the project with VS Code Live Server.
2. Open `report.html`.
3. Enter a description such as `A deep pothole has formed in the road and two-wheelers are swerving around it`.
4. Submit with a valid location and photo.
5. Confirm the AI status text shows a model category and score. Inspect the browser console and Supabase **Edge Functions → Logs** if it fails.

### 6. Prepare shared storage (schema only in this iteration)
1. In Supabase, open **SQL Editor → New query**.
2. Paste and run `supabase/schema.sql`.
3. This creates the `reports` table with RLS enabled and a private photo bucket. It deliberately creates no permissive policies.
4. Do not expect the current dashboard/admin pages to show cloud reports yet: those pages still call synchronous LocalStorage helpers. The next implementation step must migrate the storage API to async Supabase CRUD and update `js/dashboard.js`, `js/admin.js`, map/hotspot/recurrence readers, and photo handling together, then add RLS policies after an authentication/admin access design is selected.

## Regression checks before publishing
- Existing report form: category, description, location, photo preview/removal, submit/reset.
- Dashboard: report cards, search/filter/sort, map pins, hotspot panel, recurrence cards.
- Admin prototype: status update and delete.
- Verify that an unconfigured Supabase project continues to use the existing LocalStorage path, with a clear message that AI is inactive.


## Camera capture (mobile + laptop)

- `js/camera.js` was inspected and extended while preserving its existing preview, 5 MB validation, remove-photo control, and `window.rippleMapGetSelectedPhoto()` interface.
- `report.html` now offers **Open Camera**, **Capture Photo**, **Close Camera**, and **Choose Existing Photo**. It uses `navigator.mediaDevices.getUserMedia()` and stops camera tracks when the camera closes or the page is left.
- Serve the site from HTTPS (for example, your HTTPS Netlify deployment) or `http://localhost`; camera access is normally blocked on insecure origins. Grant camera permission when prompted. Mobile devices may have rear-camera selection; laptop devices use the webcam. Browser/device behavior can vary.
- The captured photo is attached to the existing file input and then follows the existing report flow. **It is not yet uploaded to Supabase Storage by this camera change.** The private bucket in `supabase/schema.sql` has no upload/read policies yet, and the reports/dashboard/admin pages still use LocalStorage. Do not enable anonymous public write policies merely to make uploads work; first decide an authentication/access model, then add the narrow policies and wire photo uploads plus database CRUD.
