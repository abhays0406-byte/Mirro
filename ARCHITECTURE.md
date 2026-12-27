# MIRRO System Architecture

## 1. High-Level System Architecture

```mermaid
flowchart LR
  Client["React 19 + Konva + Yjs Client"] -->|"HTTPS / REST (/api/*)"| Nginx["Nginx / Reverse Proxy"]
  Client -->|"WSS (/ws/boards/:id)"| Nginx
  Client -->|"WSS (/ws/events)"| Nginx
  Client <-->|"Offline Cache"| IDB["IndexedDB (y-indexeddb)"]

  Nginx --> Express["Express API + Middleware"]
  Nginx --> YjsWS["BoardRoomManager (Yjs WS)"]
  Nginx --> EventsWS["RealtimeEventsHub (/ws/events)"]

  Express --> Prisma["Prisma ORM"]
  YjsWS --> Persistence["PersistenceService (Snapshots & Updates)"]
  Persistence --> Prisma
  Express --> AIWorker["AIJobManager (Async Queue)"]
  AIWorker --> LLM["Gemini / OpenAI REST API"]
  AIWorker --> EventsWS
  Prisma --> DB[("SQLite / PostgreSQL")]
```

## 2. Authentication & Workspace RBAC

- **Authentication**: Users register/login with `bcryptjs` (12 rounds). Short-lived JWT access tokens (`15m`) are sent via `Authorization: Bearer` headers; rotating refresh tokens (`7d`) are stored SHA-256 hashed in `RefreshToken` and set in `httpOnly` cookies (`secure: true, sameSite: 'none'` in production for cross-origin Vercel/Render support).
- **RBAC**: Every workspace, board, object, version, comment, and AI endpoint resolves membership from `WorkspaceMember` server-side:
  - `OWNER`: Full workspace, member, invitation, board, object, version, comment, and AI permissions.
  - `EDITOR`: Create/edit/delete boards, objects, versions, AI jobs, and resolve/reopen comments.
  - `COMMENTER`: Read boards/versions, create/reply/edit/delete own comments, trigger board summaries.
  - `VIEWER`: Read-only access across boards, objects, versions, and comments.

## 3. Yjs CRDT & WebSocket Synchronization

- Each active board has one `Y.Doc` in `BoardRoomManager` with `objects: Y.Map<Y.Map<unknown>>` and nested `style: Y.Map<unknown>`.
- **Conflict Resolution**: Concurrent edits to different objects or independent fields of the same object (e.g., `x,y` vs `text` vs `style.fill`) merge deterministically via Yjs CRDTs.
- **WebSocket RBAC**: `/ws/boards/:boardId?token=<jwt>` authenticates the JWT on HTTP upgrade and blocks `SyncStep2`/`Update` writes from `VIEWER` and `COMMENTER` roles server-side.
- **Awareness**: Throttled world-space cursor coordinates (~40ms) and selection IDs sync via `y-protocols/awareness` into `usePresenceStore` so cursor updates never re-render canvas objects.
- **Offline Support**: `y-indexeddb` persists local updates in IndexedDB (`mirro-board-<boardId>`) and reconciles automatically on reconnect.

## 4. Persistence, Snapshots, Compaction & Recovery

```mermaid
flowchart TD
  Update["Y.Doc Update"] -->|"SHA-256 Dedup + Seq"| BoardUpdate[("BoardUpdate Table")]
  Update -->|"Every N Updates / Interval"| Snap["createSnapshot()"]
  Snap -->|"SHA-256 State Dedup"| SnapshotTable[("BoardSnapshot Table")]
  Snap -->|"deleteMany + createMany"| BoardObj[("BoardObject SQL Projection")]
  SnapshotTable --> Compact["compactBoardUpdates() (Keeps Recovery Window)"]
  BoardObj --> REST["REST /api/boards/:id/objects"]
```

- **Recovery (`recoverBoardDoc`)**: Loads the newest valid `BoardSnapshot` (falling back to earlier snapshots or `Board.yjsState` if corrupted) and replays subsequent `BoardUpdate` records in sequence order.
- **Live Version Restore**: `POST /api/boards/:boardId/versions/:versionId/restore` creates a pre-restore safety snapshot, mutates the **active `Y.Doc`** in-place inside a single CRDT transaction, broadcasts the diff to all connected WebSocket clients, and records a `RESTORE` version entry.

## 5. Comments, Mentions & Notifications

- `Comment` supports board-level (`objectId = null`) and object-level (`objectId`) threads with 1-level replies (`parentId`) and `resolved` state.
- `CommentMention` stores validated workspace member references.
- `Notification` persists events with `dedupKey` uniqueness and delivers real-time updates over `/ws/events?token=<jwt>` (with board-subscription authorization).

## 6. AI Facilitator & Undo Integration

- `AIJobManager` persists `AIJob` rows (`QUEUED` -> `PROCESSING` -> `COMPLETED`/`FAILED`/`CANCELLED`), enforces `AI_MAX_CONCURRENT_JOBS`, deduplicates identical in-flight requests, and broadcasts progress over `/ws/events`.
- Applying clustering or diagrams executes inside a single `ydoc.transact(..., 'mirro-local-user')` via `YjsBoardPersistenceAdapter.applyBatch`, grouping the entire AI change into one undoable step in `Y.UndoManager`.

## 7. Known Scaling Limitations

- All WebSocket rooms, in-process background workers, and AI job queues run in a single Node.js process. Multi-instance horizontal scaling requires adding a Redis pub/sub backplane for Yjs/event fan-out and distributed job locking.
