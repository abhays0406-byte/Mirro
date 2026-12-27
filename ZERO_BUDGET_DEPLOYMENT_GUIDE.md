# MIRRO — ₹0 / $0 Zero-Budget Production Deployment Guide

Deploy the complete **MIRRO** application (React + Vite frontend, Node.js + Express + WebSockets + Yjs backend, PostgreSQL database, and Gemini AI Facilitator) for **₹0 / $0 per month** with **no credit card required**.

---

## 1. Selected Free Hosting Stack & Why

| Layer | Platform | Monthly Cost | Credit Card Required? | Why Selected for MIRRO |
| :--- | :--- | :---: | :---: | :--- |
| **Frontend** | **Vercel (Hobby)** | ₹0 ($0) | **No** | Native Vite SPA hosting, 100 GB/mo bandwidth, automatic HTTPS, zero overage billing. |
| **Backend + WebSockets** | **Render (Free Web Service)** | ₹0 ($0) | **No** | Supports Node.js + persistent `wss://` WebSockets (no Docker needed), 750 free hrs/mo, 1 instance (matches MIRRO's in-process Yjs rooms & workers). |
| **PostgreSQL** | **Neon (Free Tier)** | ₹0 ($0) | **No** | **Never expires** (unlike Render Free Postgres which deletes after 30 days), 1 GB storage, 100 CU-hours/mo, scales to zero after 5 min idle. |
| **AI Facilitator** | **Google AI Studio (Gemini API Free Tier)** | ₹0 ($0) | **No** | Compatible with MIRRO's `GeminiAIProvider` (`gemini-3.5-flash-lite`), free RPM/TPM/RPD quota. |

**Total Monthly Cost**: **₹0 ($0)** — **No credit card required on any service.**

---

## 2. Official Pricing Links

- **Vercel Pricing**: https://vercel.com/pricing
- **Render Pricing**: https://render.com/pricing
- **Neon Pricing**: https://neon.tech/pricing
- **Google AI Studio / Gemini Pricing**: https://ai.google.dev/pricing

---

## 3. Free-Tier Restrictions & Honest Limitations

1. **Render Free Web Service**:
   - **512 MB RAM**, **0.1 CPU**, **5 GB/month outbound bandwidth**, **750 instance hours/month**.
   - **15-Minute Inactivity Sleep**: Spins down after 15 minutes with no HTTP or WebSocket traffic. First request after sleep takes **~50–60 seconds** (cold start). Active WebSocket messages keep it awake.
   - **Single Instance**: MIRRO's Yjs rooms, background compaction, and AI job queue run in-process, so keep **Instance Count = 1**.
2. **Neon Free PostgreSQL**:
   - **1 GB storage**, **100 CU-hours/month**, **5 GB egress/month**.
   - Scales compute to zero after 5 minutes of inactivity (~1s wake-up on first query).
3. **Vercel Hobby**:
   - **100 GB Fast Data Transfer/month**, **1M CDN requests/month**, **non-commercial/personal/demo use only**. Pauses until next billing cycle if exceeded (no surprise bills).
4. **Google Gemini Free Tier**:
   - Enforces per-project **RPM, TPM, and RPD** rate limits (`429` if exceeded). Prompts/responses on the free tier may be used by Google to improve products.
5. **Incognito Browser & Third-Party Cookies**:
   - Chrome Incognito blocks third-party cookies by default. Using **Vercel's same-origin `/api/*` rewrite** (included in Step 5 below) makes `mirro_refresh_token` a **first-party cookie**, so login & session refresh work in Incognito!

---

## 4. Account Creation Instructions (All Free, No Card)

1. **GitHub**: Ensure you are signed in to https://github.com/abhays0406-byte/Mirro (`main` branch).
2. **Neon**: Sign up at https://neon.tech using **Continue with GitHub**.
3. **Render**: Sign up at https://render.com using **GitHub**.
4. **Vercel**: Sign up at https://vercel.com using **Continue with GitHub**.
5. **Google AI Studio** (optional, for AI Facilitator): Sign in at https://aistudio.google.com with a Google account.

---

## 5. Exact Dashboard Settings & Environment Variables

### A. Neon PostgreSQL Settings
- **Project Name**: `mirro-prod`
- **Postgres Version**: `16`
- **Region**: Choose closest to your Render region (e.g., `US East (Ohio)` or `Singapore`).
- Copy the **Pooled** or **Direct** connection string (`postgresql://...?sslmode=require`). Never commit or share this string.

### B. Render Backend Web Service Settings
- **Repository**: `abhays0406-byte/Mirro`
- **Branch**: `main`
- **Root Directory**: `backend`
- **Runtime**: `Node`
- **Build Command**: `npm install --include=dev && npx prisma generate && npm run build`
- **Start Command**: `npm start`
- **Instance Type**: `Free` (`$0/month`)
- **Health Check Path**: `/api/health`

**Render Environment Variables** (add under **Environment**):

| Key | Value |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Your Neon PostgreSQL connection string (`postgresql://...?sslmode=require`) |
| `JWT_ACCESS_SECRET` | Random 64-char hex string (generate locally, never reuse dev secret) |
| `JWT_REFRESH_SECRET` | Different random 64-char hex string |
| `JWT_ACCESS_EXPIRES_IN` | `15m` |
| `JWT_REFRESH_EXPIRES_IN` | `7d` |
| `CORS_ORIGIN` | `https://<your-vercel-domain>.vercel.app` |
| `FRONTEND_URL` | `https://<your-vercel-domain>.vercel.app` |
| `AI_PROVIDER` | `gemini` |
| `AI_API_KEY` | Your Google AI Studio API key (leave blank if not using AI yet) |
| `AI_MODEL` | `gemini-3.5-flash-lite` |

### C. Vercel Frontend Settings
- **Repository**: `abhays0406-byte/Mirro`
- **Root Directory**: `frontend`
- **Framework Preset**: `Vite`
- **Build Command**: `npm run build`
- **Output Directory**: `dist`

**Vercel Environment Variables**:

| Key | Value |
| :--- | :--- |
| `VITE_API_BASE_URL` | `""` *(empty — uses same-origin `/api/*` rewrite in `vercel.json` so cookies work in Incognito!)* |
| `VITE_WS_BASE_URL` | `wss://<your-render-service>.onrender.com` |

**Incognito-Safe `frontend/vercel.json` Proxy**:
Once Render gives you your backend URL (e.g., `https://mirro-backend.onrender.com`), update `frontend/vercel.json` with your exact Render URL above the SPA fallback and push to `main`:
```json
{
  "rewrites": [
    {
      "source": "/api/(.*)",
      "destination": "https://<your-render-service>.onrender.com/api/$1"
    },
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ]
}
```
*(If you prefer direct cross-origin requests without editing `vercel.json`, set `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`, but note Incognito browsers may block third-party refresh cookies after the 15-minute access token expires.)*

---

## 6. Database Migration Commands

Run this **once** from your local machine's `backend/` folder using your Neon `DATABASE_URL` to create all 14 tables:

```powershell
cd backend
$env:DATABASE_URL="postgresql://<user>:<password>@<neon-host>/<db>?sslmode=require"
npx prisma migrate deploy
npx prisma generate
```

Expected output: `1 migration found in prisma/migrations`, `Applying migration 20261226000000_init_postgresql`, `All migrations have been successfully applied.`

---

## 7. Beginner-Friendly Step-by-Step Deployment Checklist

### Step 1: Create Free PostgreSQL on Neon
- **Open**: https://console.neon.tech
- **Click**: **New Project** → Name: `mirro-prod` → **Create project**.
- **Copy**: Click **Connection string** (keep `sslmode=require`).
- **If it fails**: Verify your password/URL has no spaces or missing `?sslmode=require`.

### Step 2: Apply Prisma Migrations to Neon
- **Open**: Terminal in `MIRRO/backend`
- **Run**:
  ```powershell
  $env:DATABASE_URL="<paste-your-neon-url>"
  npx prisma migrate deploy
  ```
- **Success looks like**: `All migrations have been successfully applied.`
- **If it fails**: Check that `backend/prisma/schema.prisma` has `provider = "postgresql"` and your internet connection is active.

### Step 3: Deploy Backend on Render
- **Open**: https://dashboard.render.com
- **Click**: **New +** → **Web Service** → Select `abhays0406-byte/Mirro`.
- **Enter**:
  - Root Directory: `backend`
  - Build Command: `npm install --include=dev && npx prisma generate && npm run build`
  - Start Command: `npm start`
  - Instance Type: **Free**
  - Advanced → Health Check Path: `/api/health`
- **Add Environment Variables**: All variables from Section 5B (use temporary `https://localhost` for `CORS_ORIGIN`/`FRONTEND_URL` until Step 4, then update them).
- **Click**: **Create Web Service**.
- **Success looks like**: Logs show `MIRRO API & WebSocket server running on http://localhost:... (production)` and status becomes **Live**.
- **Verify**: Open `https://<your-render-service>.onrender.com/api/health` in your browser → should show `"status":"ok","database":"connected"`.

### Step 4: Get Free Gemini API Key (Optional for AI Facilitator)
- **Open**: https://aistudio.google.com/app/apikey
- **Click**: **Create API key** → Copy key.
- **Enter** in Render Environment Variables: `AI_API_KEY` = `<your-key>`, `AI_PROVIDER` = `gemini`, `AI_MODEL` = `gemini-3.5-flash-lite`.

### Step 5: Deploy Frontend on Vercel
- **Open**: https://vercel.com/new
- **Click**: Import `abhays0406-byte/Mirro`.
- **Enter**:
  - Root Directory: `frontend`
  - Framework Preset: `Vite`
  - Build Command: `npm run build`
  - Output Directory: `dist`
  - Environment Variable: `VITE_WS_BASE_URL` = `wss://<your-render-service>.onrender.com`
  - Environment Variable: `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com` *(or leave empty if you add the `/api/(.*)` rewrite to `frontend/vercel.json`)*.
- **Click**: **Deploy**.
- **Success looks like**: Vercel shows **Congratulations!** and gives you `https://<your-app>.vercel.app`.

### Step 6: Connect Frontend & Backend Origins
- **Open**: Render Dashboard → your `mirro-backend` service → **Environment**.
- **Update**:
  - `CORS_ORIGIN` = `https://<your-app>.vercel.app`
  - `FRONTEND_URL` = `https://<your-app>.vercel.app`
- **Click**: **Save Changes** (Render automatically restarts).

---

## 8. Post-Deployment Verification (Incognito Browser)

1. Open an **Incognito** window and visit `https://<your-app>.vercel.app`.
2. *(Wait ~50s if Render free tier was sleeping.)*
3. **Auth**: Register a new account → refresh the page → confirm you stay logged in.
4. **Workspace & Board**: Create a workspace → create a board → add sticky notes, shapes, and connectors.
5. **Real-Time WebSockets**: Open the same board in a second browser/incognito profile (invite as `EDITOR`) → verify TopBar shows `Synced`, remote cursors move live, and edits appear without refreshing.
6. **Version History & Comments**: Save a named version, post a comment with `@mention`, and check the Notification bell.
7. **AI Facilitator** (if `AI_API_KEY` set): Run **Board Summary** or **Text-to-Diagram** and verify `Ctrl+Z` undo.

---

## 9. Redeployment, Monitoring & Avoiding Accidental Charges

- **Redeploying**: Pushing to `main` on GitHub automatically triggers a redeploy on both Vercel and Render.
- **Monitoring Free Usage**:
  - **Render**: Dashboard → Workspace → **Usage** (watch 5 GB bandwidth & 750 hrs).
  - **Neon**: Console → Project → **Usage** (watch 1 GB storage & 100 CU-hrs).
  - **Vercel**: Dashboard → **Usage** (watch 100 GB Fast Data Transfer).
  - **Gemini**: https://aistudio.google.com/rate-limit.
- **Avoiding Charges**: None of these 4 services require a credit card on their free tiers. Do **not** add a payment method; if a limit is reached, the service pauses instead of billing you.
