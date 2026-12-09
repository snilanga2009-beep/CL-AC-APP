# Ceylon Spark & Cool — Cleaning & AC Service Scheduling Platform

Complete Cleaning and Air-Conditioning Service Scheduling Application built with **Next.js (App Router)**, **React 19**, **TypeScript**, and **PostgreSQL 17**, tailored for **Asia/Colombo (`UTC+05:30`)** operations.

- **Office Admin & Dispatch Console (`/admin`)**: Password + RFC 6238 TOTP MFA, Live SSE Job Monitor (with reconnect replay & polling fallback), Unified 4-View Calendar (Day, Week, Month, Agenda) with drag-to-reschedule and GiST server-enforced non-overlapping multi-worker assignment, Customers & Multi-Site Directory, AC Equipment Registry & per-unit service history, Recurring Service Plans (Fixed-Calendar 90-day rolling window + Completion-Based AC Preventive mode), Audit History, and Admin CSV Reports.
- **Field-Worker Mobile PWA (`/app`)**: Installable Android/iPhone PWA with Web App Manifest, PNG icons, Service Worker, Text.lk Bearer-token SMS OTP login, thumb-friendly Today / Upcoming / Job Details / Searchable My History views, online-first server confirmation, offline screen with preserved local checklist drafts, zero camera/photo upload inputs, and complete local staff data wipe on sign-out.
- **PostgreSQL Background Worker (`src/worker/run.ts`)**: `FOR UPDATE SKIP LOCKED` task queue for SMS OTP dispatch and idempotent rolling-window recurring visit generation.

---

## 1. Quick Start (Docker Compose OR Native Local PostgreSQL)

### Option A: Using Docker Compose
```bash
cp .env.example .env
docker compose up --build -d
docker compose exec web npm run db:seed
```
- Web & API: `http://localhost:3000` (`/admin` and `/app`)
- PostgreSQL 17: `localhost:5439`
- Background Worker: runs automatically in the `cls_worker` container

### Option B: Local Development without Docker (Native PostgreSQL 15–17)
```bash
cp .env.example .env
npm install

# Start an isolated user-space PostgreSQL cluster in .pgdata on port 5439 (or point DATABASE_URL to your own Postgres)
npm run db:local:start

# Run SQL migrations and seed Colombo demo data
npm run db:migrate
npm run db:seed

# Start Next.js app and (optionally in a second terminal) standalone background worker
npm run dev
npm run worker
```

### Verification Commands
```bash
npm test              # Runs full integration & concurrency test suite against PostgreSQL
npm run build         # Production Next.js TypeScript + standalone build
npm run demo:flow     # Executes end-to-end twice-weekly 2-cleaner plan -> mobile OTP -> live SSE -> history demo
```

---

## 2. Demo Credentials (Seeded by `npm run db:seed`)

### Office Portal (`/admin/login` — Password + TOTP MFA)
| Role | Email | Password | TOTP Base32 Secret |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@ceylonspark.lk` | `Admin@2026!` | `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP` |
| **Dispatcher** | `dispatch@ceylonspark.lk` | `Dispatch@2026!` | `KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU` |

*(In `NODE_ENV=development`, `/admin/login` includes a convenient **"Fill Demo TOTP (Dev)"** button; in `production`, use Google Authenticator / Authy with the provisioned secret.)*

### Field-Worker Mobile PWA (`/app/login` — Pre-Registered Sri Lankan Mobile + SMS OTP)
| Role | Name | Registered Mobile |
| :--- | :--- | :--- |
| **Cleaner** | Kasun Silva | `+94771112233` |
| **Cleaner** | Nimali Fernando | `+94772223344` |
| **Cleaner** | Tharindu Bandara | `+94773334455` |
| **AC Technician** | Chaminda Rajapaksha | `+94774445566` |
| **AC Technician** | Ashan Wickramasinghe | `+94775556677` |

*(When `SMS_PROVIDER=mock` in local development, `/app/login` displays an in-app Mock SMS Handset pill without ever logging OTP codes to stdout or storing plaintext OTPs in PostgreSQL.)*

---

## 3. Text.lk SMS Staging Verification Checklist (Real Sri Lankan Number)

Before switching staging/production traffic to live SMS OTP delivery:

1. **Configure Environment Variables on Server Only**:
   ```env
   NODE_ENV=production
   SMS_PROVIDER=textlk
   TEXTLK_API_URL=https://app.text.lk/api/v3/sms/send
   TEXTLK_API_TOKEN=<your_text_lk_oauth2_bearer_token>
   TEXTLK_SENDER_ID=<your_approved_11_char_sender_id>
   OTP_HMAC_SECRET=<32_byte_random_hex_secret>
   ```
2. **Pre-Register Test Mobile Number**:
   - Sign in to `/admin/users` as an `ADMIN` and register a real Sri Lankan mobile number (e.g. `+9477XXXXXXX` or `077XXXXXXX`) with role `CLEANER` or `TECHNICIAN`.
3. **Verify Live Delivery & Endpoint Contract**:
   - Open `/app/login`, enter the registered number, and tap **Send SMS OTP Code**.
   - Confirm the SMS arrives on the Sri Lankan handset under your approved `TEXTLK_SENDER_ID` within ~5–15 seconds.
   - Confirm `/api/dev/sandbox` returns `404` when `NODE_ENV=production` or `SMS_PROVIDER=textlk`.
4. **Verify Security Controls**:
   - Confirm server logs contain **zero** 6-digit OTP codes and **zero** `Bearer` tokens.
   - Verify `otp_challenges.code_hmac` in PostgreSQL contains only a 64-hex-char `HMAC-SHA256` digest.
   - Attempt a resend within 60 seconds and confirm `429` throttling responds cleanly.
   - Complete sign-in with the received SMS code, then try submitting the same code a second time to confirm `401 OTP_ALREADY_USED`.

---

## 4. Mobile Device Checks (Android Chrome & iPhone Safari)

Run these physical device checks over HTTPS (or via local tunnel / LAN HTTPS proxy pointing to port `3000`):

### Android (Chrome)
- [ ] Navigate to `https://<your-domain>/app/login` in Chrome for Android.
- [ ] Verify `/manifest.webmanifest` and `/sw.js` load cleanly in Chrome DevTools → Application.
- [ ] Tap **"Install CLS Field App to Home Screen"** (or Chrome menu → **Add to Home screen / Install app**) and verify the standalone app launches directly into `/app` without browser chrome and displays the `CLS Field` icon.
- [ ] Open an assigned job, toggle 2 checklist items, enable **Airplane Mode**, and confirm:
  - The yellow **Offline** banner appears and status buttons show **"Needs Connection"**.
  - Reloading or navigating while offline renders the cached **Offline Screen** listing the preserved device checklist draft.
- [ ] Disable Airplane Mode, tap **Sync Now** / **Complete Job**, and confirm the green **"Server confirmed"** banner appears only after the HTTP 200 response AND the office `/admin` Live Monitor updates simultaneously without manual refresh.
- [ ] Tap **Sign Out** and confirm `localStorage` (`cls_field_*`) and runtime caches are wiped.

### iPhone (iOS Safari)
- [ ] Open `https://<your-domain>/app` in Safari on iPhone.
- [ ] Tap the **Share** icon → **Add to Home Screen** and confirm the `180x180` Apple Touch Icon (`/icons/apple-touch-icon.png`) and title **`CLS Field`** populate automatically.
- [ ] Launch **`CLS Field`** from the iOS Home Screen and confirm `apple-mobile-web-app-capable` full-screen standalone display mode and thumb-reachable sticky bottom navigation.
- [ ] Verify numeric keypad (`inputMode="numeric"`) opens automatically on the 6-digit SMS OTP input and `tel:` link dials the site contact number.
- [ ] Toggle Airplane Mode during an active job edit to confirm local draft preservation, reconnect recovery, and absence of any camera/photo upload prompts.
