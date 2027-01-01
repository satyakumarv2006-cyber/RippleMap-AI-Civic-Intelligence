# RippleMap AI

**Fix the problem. Prevent its return.**

RippleMap AI is a deployed civic intelligence prototype that helps citizens report public infrastructure issues and helps authorized administrators monitor, investigate and resolve them. It goes beyond individual complaint tracking by identifying nearby, same-category recurring reports and geographical concentrations of civic issues.

**Developer:** Vasa Satya Kumar  
**Release status:** Deployed prototype — production smoke tests passed on 1 January 2027  
**Live demo:** [RippleMap AI](https://curly-brook-e02a.satyakumarv2006.workers.dev/)

> This is an independent educational project, not an official municipal reporting channel or emergency service.

## Features

### Citizen reporting
- Submit civic issues without creating an account.
- Supported categories: potholes/road damage, garbage accumulation, water leakage, broken streetlights, and other public issues.
- Select an issue location using the interactive map, GPS, or India-focused place search. Selecting an area in search moves the map; the citizen must still pinpoint the actual issue.
- Capture or select a photo, preview it, and optionally use Gemini to suggest a category from the description or from the description and photo together.
- Choose the final issue category manually. AI suggestions are optional; photo analysis requires affirmative consent.
- Cloudflare Turnstile and server-side rate limiting protect public submission.

### Civic intelligence dashboard
- Live statistics, interactive Leaflet map, colour-coded markers and hotspot areas.
- Same-category recurrence detection within 50 metres of previous reports.
- Hotspot detection groups at least three reports within a 200-metre radius of an anchor; reports are assigned to at most one hotspot.
- Recent reports support search, category/status filters, sorting, pagination (12 cards per page), and manual refresh.
- Automatic refresh cooldown reduces redundant retrieval requests.

### Administrator portal
- Supabase Authentication plus a database-backed administrator membership check.
- Review reports and temporarily access private report photos through signed URLs.
- Move issues through Reported, Under Investigation and Resolved.
- Delete reports with confirmation and remove their associated photos only when no other report references them.

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, vanilla JavaScript |
| Mapping | Leaflet, OpenStreetMap |
| Place search | Geoapify via a Supabase Edge Function |
| AI category suggestions | Gemini via a Supabase Edge Function |
| Database | Supabase PostgreSQL with PostGIS |
| Authentication | Supabase Auth |
| Photo storage | Supabase Storage, private bucket |
| Server-side logic | Supabase Edge Functions (TypeScript/Deno) |
| Bot protection | Cloudflare Turnstile |
| Frontend hosting | Cloudflare Workers Static Assets |
| Version control | Git |

## System architecture

```mermaid
flowchart TD
    U[Citizen browser] --> F[Cloudflare static frontend]
    A[Authorized administrator] --> F
    F -->|Public report reads| DB[(Supabase PostgreSQL + PostGIS)]
    F -->|Authenticated administration| AUTH[Supabase Auth]
    AUTH -->|Membership and RLS checks| DB
    F -->|Submit report| S[submit-report]
    S -->|Verify CAPTCHA| T[Cloudflare Turnstile]
    S -->|Rate limit and recurrence RPCs| DB
    S -->|Validated photo| B[(Private Supabase Storage)]
    S -->|Validated report| DB
    F -->|Optional classification| C[classify-complaint]
    C --> G[Gemini]
    F -->|Explicit place search| P[search-places]
    P --> GEO[Geoapify]
    F -->|Authorized signed photo access| B
```

Public report reads are governed by the database's grants and Row Level Security (RLS) policies. The database remains the source of truth. Edge Functions validate requests and keep privileged credentials out of the browser.

## Project structure

```text
RippleMap_AI_Supabase_Upgrade/
├── index.html                         # Public dashboard
├── report.html                        # Citizen reporting
├── admin.html                         # Admin login and report management
├── css/
│   ├── style.css
│   └── admin.css
├── js/
│   ├── admin.js
│   ├── ai-classifier.js
│   ├── app.js
│   ├── camera.js
│   ├── dashboard.js
│   ├── hotspot-panel.js
│   ├── hotspots.js
│   ├── location-search.js
│   ├── map.js
│   ├── recurrence.js
│   ├── reports.js
│   ├── storage.js
│   └── supabase-config.js
├── supabase/
│   ├── config.toml
│   ├── schema.sql
│   └── functions/
│       ├── _shared/
│       ├── classify-complaint/
│       ├── search-places/
│       └── submit-report/
├── .gitignore
└── README.md
```

The public hosting package contains only the three HTML files and the `css/` and `js/` directories (18 files at the initial release). Local utilities, SQL, backend source, credentials and Git metadata are not included.

## Run locally

Prerequisites: VS Code with Live Server (or an equivalent local HTTP server), internet access, and a configured Supabase project.

1. Open the project folder in VS Code.
2. Verify `js/supabase-config.js` points to the intended Supabase project and uses only a publishable client key.
3. Start Live Server from `index.html`.
4. Open the local dashboard, reporting page and admin page. The testing environment used `http://127.0.0.1:5500/`.
5. Use an authorized administrator account to access the admin portal. Do not create or grant additional administrator accounts merely for a public demo.

Local development uses the connected Supabase backend; it is not an isolated offline database. Use a separate development project for destructive experiments.

### Backend configuration

The deployed project requires the `reports`, `admin_users` and `report_submission_limits` tables, the recurrence spatial index and RPC, the rate-limit RPC, administrator verification function, RLS policies and the private `ripplemap-report-photos` bucket.

The three Edge Functions are deployed separately from the static website. Server-side secrets used by the implemented backend include:

- `TURNSTILE_SECRET_KEY`
- `RATE_LIMIT_SALT`
- `GEMINI_API_KEY`
- `AI_CLASSIFICATION_SIGNING_KEY`
- `GEOAPIFY_API_KEY`

Set these securely in the Supabase Edge Function secrets interface. Never add their values to JavaScript, Markdown, screenshots or Git commits. The frontend contains a Supabase publishable key and Turnstile site key, not their privileged counterparts.

**Reproducibility note:** The local repository contains `supabase/schema.sql`, but the deployed database has been upgraded through multiple SQL Editor steps. Do not assume that this file is a complete migration history. Before recreating the project in a fresh database, capture and review a schema-only export or proper migrations for all live tables, indexes, functions, grants and policies. Database rows, administrator memberships, private photos and secret values need separate protected backup/recovery procedures. Do not publish those backups.

## Update the live website

1. Back up changes and test locally before publishing.
2. Review and commit changes to Git. The initial release checkpoint is `4c0cec9`.
3. From the project root in Windows Command Prompt, create a new ZIP from the latest committed frontend:

   ```cmd
   git archive --format=zip --output="%USERPROFILE%\Downloads\RippleMap_AI_frontend.zip" HEAD index.html report.html admin.html css js
   ```

4. Use `tar -tf "%USERPROFILE%\Downloads\RippleMap_AI_frontend.zip"` to review the package.
5. Upload the frontend-only ZIP (or its extracted folder) as a new deployment of the existing Cloudflare Worker. Do not upload the entire project directory.
6. When a hostname changes, authorize the exact new hostname in the existing Turnstile widget and test both obtaining a token and a controlled report submission.
7. If backend code changes, deploy the relevant Edge Function from the linked Supabase project and test it separately. Review SQL changes before applying them to the live database.

The repository currently has a local Git checkpoint. A GitHub remote was not required for the initial Cloudflare deployment.

## Verification summary

The following checks were completed during development or release testing, based on recorded test results and user-confirmed live tests.

| Check | Result |
|---|---|
| Public submission, dashboard and admin lifecycle | Passed locally and on the deployed website |
| Live dashboard report retrieval | 9 existing reports loaded |
| Recurrence matching | Nearby same-category matches; different-category and distant cases checked |
| Hotspot calculation | Duplicate assignments eliminated in tested scenarios; shared calculation across dashboard |
| Dashboard retrieval benchmark | 5 runs, one request per run for 9 reports; average 313.04 ms |
| Dashboard pagination | 35-report test: 12, 12 and 11 cards |
| Mobile layout | No horizontal overflow at the tested 390 px viewport |
| Basic keyboard accessibility | Visible focus/navigation checked across all three pages |
| Database RLS and RPC permissions | RLS enabled on 3 public tables; restricted RPCs verified |
| Guest authorization | Public reports readable; admin membership and photo listing protected |
| Private photo bucket | Private; 5 MiB maximum; JPEG, PNG, WebP |
| Production HTTPS and Turnstile | Passed |
| Production test cleanup | 9 original reports, 0 production test reports, 0 orphan photos |

The earlier two-request baseline was 808.30 ms in one measured run. The 313.04 ms five-run average indicates an approximately 61% observed reduction for that test dataset; it is not a general performance guarantee.

## Security and responsible use

- Public report descriptions and exact issue coordinates are intended to be publicly visible. Do not submit private addresses, identifying details, faces or licence plates.
- Photos are stored privately and accessible to authorized administrators; temporary signed URLs must be treated as sensitive while valid.
- Text sent for optional AI classification and photos sent with consent are processed by Gemini. Place queries are processed by Geoapify.
- CAPTCHA, rate limiting, server validation, admin membership checks and RLS are layered controls, not a guarantee against every possible attack.
- Recheck access policies, provider quotas, dependencies, signed URL handling and abuse monitoring periodically. Do not disable protection to resolve a temporary service problem.
- Hotspots indicate concentrations of reports, not verified emergencies. AI suggestions and recurrence matches are support signals rather than definitive diagnosis or repair decisions.

## Current limitations and future work

- This is an educational prototype, not an operational government service. It does not automatically dispatch civic authorities.
- Recurrence and hotspot detection use distance/category heuristics. Simultaneous submissions or changing report locations may require additional reconciliation.
- The tested dataset is small; larger-scale performance, load testing, formal accessibility conformance, independent penetration testing and disaster-recovery verification remain future work.
- Planned extensions could include jurisdiction-aware routing, citizen reference-number tracking, structured repair history, multilingual support, and an administrative analytics dashboard.

## Acknowledgements

Leaflet, OpenStreetMap contributors, Supabase, Cloudflare, Google Gemini and Geoapify provide the underlying libraries and services used by the project. Their applicable service terms, quotas and attribution requirements should be respected.
