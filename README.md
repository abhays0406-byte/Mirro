# MIRRO — Real-Time Collaborative Whiteboard & AI Facilitator

**MIRRO** is a production-quality, real-time collaborative whiteboard SaaS application built with TypeScript, React, Konva, Yjs CRDTs, WebSockets, Prisma, and an asynchronous AI Facilitator.

## Overview

MIRRO enables distributed teams to brainstorm, diagram, comment, and organize ideas together on an infinite canvas with automatic conflict-free synchronization, offline resilience, version history, threaded discussions, and AI-assisted facilitation.

## Main Features

- **Authentication & Workspaces (Module 1)**: JWT access/refresh token rotation (`httpOnly` cookies + bearer tokens), bcrypt password hashing, user profiles, workspace creation, email invitations with expiring tokens, and 4-tier server-side RBAC (`OWNER`, `EDITOR`, `COMMENTER`, `VIEWER`).
- **Infinite Canvas Engine (Module 2)**: Smooth pointer-centered zoom, hand/Space pan, grid & snap-to-grid, marquee multi-selection, resize `Transformer`, mini-map, PNG export, light/dark themes, and 6 editable object types (`sticky`, `rectangle`, `ellipse`, `text`, `connector`, `frame`).
- **Real-Time Collaboration (Module 3)**: One `Y.Doc` per board over authenticated `/ws/boards/:boardId` WebSockets, nested `Y.Map` CRDT merging, live collaborator cursors & selection highlights via Yjs Awareness, offline `y-indexeddb` persistence, and per-user `Y.UndoManager`.
- **Persistence, Snapshots & Version History (Module 4)**: Deduplicated incremental `BoardUpdate` log, periodic & threshold-based `BoardSnapshot`s, safe compaction with recovery windows, corrupted-snapshot fallback recovery, read-only version previews, and live CRDT version restore.
- **Comments, Threads, Mentions & Notifications (Module 5)**: Board-level and object-level comments, 1-level threaded replies, workspace `@mention` autocomplete, thread resolution/reopening, persistent deduplicated notifications, and real-time `/ws/events` delivery.
- **AI Facilitator (Module 6)**: Asynchronous `AIJob` queue supporting **Sticky Note Clustering**, **Text-to-Diagram**, and **Board Summary & Action Items** (Gemini or OpenAI), with real-time progress events and atomic undoable `Y.Doc` application.

## Technology Stack

- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS v4, React Router v7, Konva / React Konva, Zustand, `yjs`, `y-websocket`, `y-indexeddb`, Lucide Icons
- **Backend**: Node.js 20+, Express, TypeScript, Prisma ORM, `ws`, `yjs`, `y-protocols`, `lib0`, Zod, bcryptjs, JWT, Helmet, Express Rate Limit
- **Database**: SQLite (zero-config local dev) / PostgreSQL 16 (Neon PostgreSQL in production & Docker Compose)
- **Testing**: Vitest, Supertest, `ws`

## Architecture Overview

See [ARCHITECTURE.md](./ARCHITECTURE.md) for detailed diagrams and design tradeoffs.

## Project Directory Structure

```text
MIRRO/
├── backend/
│   ├── prisma/
│   │   ├── migrations/
│   │   └── schema.prisma
│   ├── src/
│   │   ├── ai/            # AIProvider, Zod schemas, AIJobManager
│   │   ├── config/        # Typed environment configuration
│   │   ├── lib/           # Prisma singleton
│   │   ├── middleware/    # Auth, RBAC, rate limiters, error handler
│   │   ├── realtime/      # BoardRoomManager (Yjs WS), EventsHub, Persistence, Worker
│   │   ├── routes/        # Auth, Users, Workspaces, Boards, Objects, Versions, Comments, Notifications, AI, Eval
│   │   ├── services/      # Notification delivery service
│   │   ├── utils/         # JWT, errors, boardAccess, sanitize
│   │   └── validators/    # Zod request schemas
│   ├── tests/             # Integration tests (module1..module6, production)
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── components/    # Navbar, NotificationCenter, canvas/* (Toolbar, Sidebar, Cursors, AI, History, Comments)
│   │   ├── context/       # AuthContext, ToastContext
│   │   ├── lib/           # Fetch API client with auto-refresh
│   │   ├── pages/         # Login, Register, Dashboard, WorkspaceDetail, BoardEditor, InvitationAccept
│   │   ├── store/         # Zustand stores (Board, Presence, RealtimeEvents) & Yjs/REST adapters
│   │   └── types/         # Shared TypeScript interfaces
│   ├── nginx.conf
│   └── Dockerfile
├── docker-compose.yml
├── .env.example
├── .env.production.example
├── ARCHITECTURE.md
└── SUBMISSION_CHECKLIST.md
```

## Prerequisites

- **Node.js** 20+ and **npm** 10+
- Optional for containerized production testing: **Docker** & **Docker Compose**

## Local Installation (Fresh Clone)

```bash
# 1. Install backend and frontend dependencies
npm --prefix backend install
npm --prefix frontend install

# 2. Configure backend environment
cp .env.example backend/.env
```

## Environment Configuration

Edit `backend/.env` (never commit real secrets). Key variables:
- `PORT=4000`, `NODE_ENV=development`
- `DATABASE_URL="file:./dev.db"` (or PostgreSQL URL)
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (must be >= 32 chars in production)
- `CORS_ORIGIN="http://localhost:5173"`, `FRONTEND_URL="http://localhost:5173"`
- `AI_PROVIDER="gemini"` (`gemini` or `openai`), `AI_API_KEY=""`, `AI_MODEL="gemini-3.5-flash-lite"`

## Database Setup & Migrations

- **Production (PostgreSQL)**: `backend/prisma/schema.prisma` targets PostgreSQL with a baseline migration in `backend/prisma/migrations/20261226000000_init_postgresql`.
  ```bash
  cd backend
  npx prisma migrate deploy
  npx prisma generate
  ```
- **Local Zero-Config Dev (SQLite)**: `backend/prisma/schema.sqlite.prisma` and `backend/prisma/migrations_sqlite/` are preserved for local SQLite development and automated tests (`npm --prefix backend test`).

## Running the Application

```bash
# Terminal 1: Start API + WebSocket server (http://localhost:4000)
npm run dev:backend

# Terminal 2: Start Vite dev server (http://localhost:5173, proxies /api and /ws)
npm run dev:frontend
```

## Testing Commands

```bash
# Run all backend, WebSocket, CRDT, recovery, benchmark, and production tests
npm run test:backend

# Build both backend and frontend for production
npm run build
```

## AI Provider Configuration

Set `AI_PROVIDER`, `AI_API_KEY`, and `AI_MODEL` in `backend/.env`.
- **Gemini**: `AI_PROVIDER="gemini"`, `AI_MODEL="gemini-3.5-flash-lite"`
- **OpenAI**: `AI_PROVIDER="openai"`, `AI_MODEL="gpt-4o-mini"`

If `AI_API_KEY` is omitted, the rest of MIRRO runs normally and AI requests return a clear `AI_NOT_CONFIGURED` error without faking results.

## Deployment Instructions

- **Production Deployment (Render + Neon PostgreSQL + Vercel, ₹0 Free Tier)**:
  - Live Frontend: `https://mirro-pied.vercel.app`
  - Live Backend: `https://mirro-backend.onrender.com`
  - See [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md) and [ZERO_BUDGET_DEPLOYMENT_GUIDE.md](./ZERO_BUDGET_DEPLOYMENT_GUIDE.md) for exact settings and migration commands.
- **Docker Compose**:
  ```bash
  cp .env.production.example .env
  # Edit .env with strong JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, POSTGRES_PASSWORD, and optional AI_API_KEY
  docker compose up --build -d
  ```

Health check endpoint: `GET /api/health` (verifies API + database connectivity).

## Demo & Evaluation Instructions

- **Interactive Demo**: Open `https://mirro-pied.vercel.app`, register an account on `/register`, create a workspace and board, and open the board in a second browser window (or invite another account) to test live Yjs cursors, comments, version history, and AI Facilitation. *(No hardcoded demo user credentials are shipped.)*
- **Automated Evaluation API**: `POST /api/eval/session` creates an isolated board and four role-scoped tokens (`owner_token`, `editor_token`, `commenter_token`, `viewer_token`) for testing `GET/POST/PATCH /api/boards/:boardId/objects`.

## Known Limitations

- **Single-Instance Real-Time Coordination**: `BoardRoomManager`, `RealtimeEventsHub`, `BackgroundPersistenceWorker`, and `AIJobManager` run in-process. Horizontal scaling across multiple Node.js instances requires adding a shared Redis pub/sub backplane for Yjs/event relay and distributed job locking.
- **Free-Tier Hosting Limits (Render + Neon + Vercel + Gemini)**:
  - **Render Free Web Service**: Spins down after 15 minutes of inactivity; the first request after idle takes ~30–50 seconds to cold-start.
  - **Neon Free PostgreSQL**: Subject to free-tier storage and compute-hour quotas.
  - **Gemini Free Tier**: Subject to per-minute and daily rate limits; `AI_NOT_CONFIGURED` or rate-limit errors are surfaced gracefully without breaking whiteboard editing.
- **Live External AI Testing**: Automated Vitest suites use deterministic mocked AI providers; live Gemini (`gemini-3.5-flash-lite`) integration was separately verified end-to-end against Neon PostgreSQL with a configured `AI_API_KEY`.

## AI Usage Disclosure

AI engineering assistance was used during development to scaffold TypeScript modules, Prisma schemas, React components, integration test suites, and documentation, with all code, migrations, builds, and test suites verified and debugged against the running codebase.
