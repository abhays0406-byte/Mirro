# MIRRO — Non-Docker Deployment Guide (Render + PostgreSQL + Vercel)

This guide documents how to deploy **MIRRO** without Docker using **Render** (Backend API + WebSockets), **Neon PostgreSQL** (or Render PostgreSQL 16+), and **Vercel** (Frontend SPA + `/api/*` proxy).

---

## 1. Verified Codebase Build & Runtime Settings

### Backend (`backend/`)
- **Root Directory**: `backend`
- **Build Command**: `npm install --include=dev && npx prisma generate && npm run build`
  - `npm run build` executes `tsc`, compiling `src/` into `dist/`.
- **Start Command**: `npm start`
  - Executes `node dist/index.js` (`backend/package.json`).
- **Port Binding**: Reads `process.env.PORT` (defaults to `4000`). Render injects `PORT` automatically.
- **Health Check Path**: `/api/health` (verifies Express + `SELECT 1` database connectivity).
- **WebSocket Endpoints**:
  - `wss://<render-domain>/ws/boards/:boardId?token=<jwt>` (Yjs CRDT + Awareness)
  - `wss://<render-domain>/ws/events?token=<jwt>` (Comments, Notifications, AI Job Progress)

### Frontend (`frontend/`)
- **Root Directory**: `frontend`
- **Framework Preset**: `Vite`
- **Build Command**: `npm run build`
  - Executes `tsc -b && vite build` (`frontend/package.json`).
- **Output Directory**: `dist`

---

## 2. Deployment Readiness & Architecture Notes

1. **Prisma PostgreSQL Baseline (`backend/prisma/schema.prisma`)**:
   - `backend/prisma/schema.prisma` and `backend/prisma/migrations/20261226000000_init_postgresql` are configured for **PostgreSQL**.
   - Original SQLite migrations are preserved in `backend/prisma/migrations_sqlite/` alongside `backend/prisma/schema.sqlite.prisma` for local testing.

2. **Cross-Origin `httpOnly` Refresh Cookie (`sameSite: 'none'`)**:
   - `backend/src/utils/jwt.ts` configures `httpOnly: true`, `secure: true`, and `sameSite: 'none'` when `NODE_ENV === 'production'`, enabling cross-site `fetch(..., { credentials: 'include' })` between `https://<app>.vercel.app` and `https://<api>.onrender.com`.
   - *Browser Third-Party Cookie Note*: If targeting browsers that strictly block third-party cookies (e.g., Safari ITP), add a same-origin API rewrite in `frontend/vercel.json` above the SPA fallback:
     ```json
     {
       "rewrites": [
         { "source": "/api/(.*)", "destination": "https://<your-render-backend>.onrender.com/api/$1" },
         { "source": "/(.*)", "destination": "/index.html" }
       ]
     }
     ```
     and leave `VITE_API_BASE_URL` empty (`""`). WebSockets still connect directly via `VITE_WS_BASE_URL=wss://<your-render-backend>.onrender.com`.

3. **Vercel API Proxy & SPA Client-Side Routing (`frontend/vercel.json`)**:
   - `frontend/vercel.json` proxies `/api/(.*)` to `https://mirro-backend.onrender.com/api/$1` and rewrites all other paths `/(.*)` to `/index.html` so deep routes (`/boards/:boardId`, `/invitations/:token`) work on page refresh and `httpOnly` refresh cookies remain same-origin.

4. **Single-Instance Requirement**:
   - `BoardRoomManager`, `RealtimeEventsHub`, `BackgroundPersistenceWorker`, and `AIJobManager` run in-process. Deploy the Render backend as **Instance Count: 1** until Redis pub/sub is added.

---

## 3. PostgreSQL Setup Steps (Render PostgreSQL)

1. In the Render Dashboard, click **New +** -> **PostgreSQL**.
2. Choose a name (e.g., `mirro-db`), region (same region as your backend service), and PostgreSQL 16+.
3. Once provisioned, copy the **Internal Database URL** (for Render backend) and **External Database URL** (if running migrations from your local machine).

---

## 4. Database Migration Instructions (PostgreSQL)

Run the PostgreSQL baseline migration against your Render PostgreSQL database:

```bash
cd backend
DATABASE_URL="postgresql://<user>:<password>@<host>:5432/<db>?sslmode=require" npx prisma migrate deploy
npx prisma generate
```

*(You can also include `npx prisma migrate deploy` in Render's Build Command: `npm install --include=dev && npx prisma generate && npx prisma migrate deploy && npm run build`.)*

---

## 5. Render Backend Deployment Steps

1. In Render Dashboard, click **New +** -> **Web Service** and connect your Git repository.
2. Configure the service:
   - **Name**: `mirro-backend`
   - **Runtime**: `Node`
   - **Root Directory**: `backend`
   - **Build Command**: `npm install --include=dev && npx prisma generate && npm run build`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
   - **Instance Count**: `1` (required for in-memory Yjs rooms & workers)
3. Add **Environment Variables** in Render (never commit real secrets):

| Variable | Example / Description | Required |
| :--- | :--- | :---: |
| `NODE_ENV` | `production` | Yes |
| `DATABASE_URL` | Neon PostgreSQL connection string (`postgresql://...?sslmode=require`) | Yes |
| `JWT_ACCESS_SECRET` | Random string >= 32 characters | Yes |
| `JWT_REFRESH_SECRET` | Different random string >= 32 characters | Yes |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | No |
| `JWT_REFRESH_EXPIRES_IN` | `7d` | No |
| `CORS_ORIGIN` | `https://<your-app>.vercel.app` | Yes |
| `FRONTEND_URL` | `https://<your-app>.vercel.app` | Yes |
| `AUTH_RATE_LIMIT_WINDOW_MS` | `900000` | No |
| `AUTH_RATE_LIMIT_MAX` | `30` | No |
| `WS_MAX_CONNECTIONS_PER_BOARD` | `50` | No |
| `WS_MAX_TOTAL_CONNECTIONS` | `500` | No |
| `SNAPSHOT_INTERVAL_MS` | `300000` | No |
| `SNAPSHOT_UPDATE_THRESHOLD` | `25` | No |
| `COMPACTION_RETENTION_UPDATES` | `10` | No |
| `COMPACTION_INTERVAL_MS` | `600000` | No |
| `AI_PROVIDER` | `gemini` or `openai` | No |
| `AI_API_KEY` | Your Gemini or OpenAI API key | Optional* |
| `AI_MODEL` | `gemini-3.5-flash-lite` or `gpt-4o-mini` | No |
| `AI_TIMEOUT_MS` | `30000` | No |
| `AI_MAX_CONCURRENT_JOBS` | `3` | No |

*\*If `AI_API_KEY` is omitted, the app runs normally and AI Facilitator requests return a clear `AI_NOT_CONFIGURED` error.*

4. Click **Create Web Service** and note your backend URL (e.g., `https://mirro-backend.onrender.com`).

---

## 6. Vercel Frontend Deployment Steps

1. In Vercel Dashboard, click **Add New...** -> **Project** and import your Git repository.
2. Configure **Project Settings**:
   - **Root Directory**: `frontend`
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Add **Environment Variables** in Vercel:

| Variable | Value |
| :--- | :--- |
| `VITE_API_BASE_URL` | Leave unset or `""` (uses same-origin `/api/*` rewrite in `frontend/vercel.json`) |
| `VITE_WS_BASE_URL` | `wss://mirro-backend.onrender.com` |

4. Deploy the project. Once deployed, copy the Vercel production URL (e.g., `https://mirro-app.vercel.app`) and ensure `CORS_ORIGIN` and `FRONTEND_URL` on Render match it exactly.

---

## 7. Post-Deployment Testing Instructions

1. **Health Check**:
   ```bash
   curl https://<your-render-backend>.onrender.com/api/health
   ```
   Verify HTTP `200` with `"status": "ok"` and `"database": "connected"`.
2. **Authentication & Workspace Flow**:
   - Open `https://<your-app>.vercel.app`, register a user, create a workspace, and create a board.
3. **Real-Time Yjs Collaboration & Cursors**:
   - Open the same board in two browsers; verify WebSocket connection status shows `Synced`, remote cursors move in real time, and sticky notes/shapes sync without refresh.
4. **Version History & Comments**:
   - Save a named version, post a comment with `@mention`, and verify notification delivery.
5. **AI Facilitator** (if `AI_API_KEY` is set):
   - Run **Board Summary** or **Text-to-Diagram** and verify real-time job progress and `Ctrl+Z` undo.
