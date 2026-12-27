import { Role } from '@prisma/client';
import type { IncomingMessage, Server as HttpServer } from 'http';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { WebSocket, WebSocketServer } from 'ws';
import { aiJobManager } from '../ai/aiJobManager.js';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { assertBoardAccess } from '../utils/boardAccess.js';
import { verifyAccessToken } from '../utils/jwt.js';
import { backgroundWorker } from './backgroundWorker.js';
import { eventsHub } from './eventsHub.js';
import {
  appendIncrementalUpdate,
  enqueueBoardTask,
  reconcileBoardObjectsSql,
  recoverBoardDoc,
} from './persistenceService.js';
import {
  deleteObjectFromYMap,
  getObjectsMap,
  type SyncedBoardObject,
  updateObjectInYMap,
  writeObjectToYMap,
} from './yjsObjectSync.js';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;

interface ClientConnection {
  ws: WebSocket;
  userId: string;
  role: Role;
  boardId: string;
  controlledIds: Set<number>;
}

interface BoardRoom {
  boardId: string;
  ydoc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  clients: Set<ClientConnection>;
  dirty: boolean;
  updatesSinceSnapshot: number;
  persistTimer: ReturnType<typeof setTimeout> | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

class BoardRoomManager {
  private rooms = new Map<string, BoardRoom>();
  private loadingRooms = new Map<string, Promise<BoardRoom>>();
  private wss: WebSocketServer | null = null;
  private totalConnections = 0;

  async getOrCreateRoom(boardId: string): Promise<BoardRoom> {
    const existing = this.rooms.get(boardId);
    if (existing) {
      if (existing.cleanupTimer) {
        clearTimeout(existing.cleanupTimer);
        existing.cleanupTimer = null;
      }
      return existing;
    }

    const pending = this.loadingRooms.get(boardId);
    if (pending) return pending;

    const loadPromise = this.loadRoom(boardId);
    this.loadingRooms.set(boardId, loadPromise);
    try {
      const room = await loadPromise;
      this.rooms.set(boardId, room);
      return room;
    } finally {
      this.loadingRooms.delete(boardId);
    }
  }

  private async loadRoom(boardId: string): Promise<BoardRoom> {
    const { ydoc } = await recoverBoardDoc(boardId);

    const awareness = new awarenessProtocol.Awareness(ydoc);
    const room: BoardRoom = {
      boardId,
      ydoc,
      awareness,
      clients: new Set(),
      dirty: false,
      updatesSinceSnapshot: 0,
      persistTimer: null,
      cleanupTimer: null,
    };

    ydoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'db-load' && origin !== 'db-seed') {
        room.dirty = true;
        room.updatesSinceSnapshot += 1;

        void appendIncrementalUpdate(boardId, update).catch((err) => {
          if (env.nodeEnv !== 'test') {
            console.error(`[Realtime] Incremental update failed for ${boardId}:`, err);
          }
        });

        if (room.updatesSinceSnapshot >= env.snapshotUpdateThreshold) {
          room.updatesSinceSnapshot = 0;
          void backgroundWorker
            .runSnapshotJob(boardId, room.ydoc)
            .then(() => backgroundWorker.runCompactionJob(boardId));
        }

        this.schedulePersist(room);
      }

      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const message = encoding.toUint8Array(encoder);

      for (const client of room.clients) {
        if (client !== origin && client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(message);
        }
      }
    });

    awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown
      ) => {
        const changedClients = added.concat(updated, removed);
        if (origin && typeof origin === 'object' && 'controlledIds' in origin) {
          const conn = origin as ClientConnection;
          for (const id of added) conn.controlledIds.add(id);
          for (const id of removed) conn.controlledIds.delete(id);
        }

        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients)
        );
        const message = encoding.toUint8Array(encoder);

        for (const client of room.clients) {
          if (client !== origin && client.ws.readyState === WebSocket.OPEN) {
            client.ws.send(message);
          }
        }
      }
    );

    return room;
  }

  private schedulePersist(room: BoardRoom): void {
    if (room.persistTimer) return;
    room.persistTimer = setTimeout(() => {
      room.persistTimer = null;
      void this.persistRoom(room);
    }, 400);
  }

  async persistRoom(room: BoardRoom): Promise<void> {
    if (!room.dirty) return;
    room.dirty = false;

    try {
      await enqueueBoardTask(room.boardId, async () => {
        const yjsBytes = Buffer.from(Y.encodeStateAsUpdate(room.ydoc));

        await prisma.$transaction(async (tx) => {
          const exists = await tx.board.findUnique({
            where: { id: room.boardId },
            select: { id: true },
          });
          if (!exists) return;

          await tx.board.update({
            where: { id: room.boardId },
            data: { yjsState: yjsBytes, updatedAt: new Date() },
          });

          await reconcileBoardObjectsSql(tx, room.boardId, room.ydoc);
        });
      });
    } catch (err) {
      if (env.nodeEnv !== 'test') {
        console.error(`[Realtime] Failed to persist board ${room.boardId}:`, err);
      }
    }
  }

  /**
   * Restores a historical object set into the active Y.Doc in-place
   * so all connected WebSocket clients receive the CRDT update immediately.
   */
  async restoreBoardObjects(
    boardId: string,
    targetObjects: SyncedBoardObject[]
  ): Promise<void> {
    const room = await this.getOrCreateRoom(boardId);
    room.ydoc.transact(() => {
      const objectsMap = getObjectsMap(room.ydoc);
      const targetIds = new Set(targetObjects.map((o) => o.id));

      for (const existingId of Array.from(objectsMap.keys())) {
        if (!targetIds.has(existingId)) {
          objectsMap.delete(existingId);
        }
      }

      for (const obj of targetObjects) {
        writeObjectToYMap(room.ydoc, obj, 'restore');
      }
    }, 'restore');

    await this.persistRoom(room);
  }

  // Called by REST endpoints to keep active Y.Doc in sync without full reload
  applyRestCreate(boardId: string, obj: SyncedBoardObject): void {
    const room = this.rooms.get(boardId);
    if (!room) return;
    writeObjectToYMap(room.ydoc, obj, 'rest');
  }

  applyRestUpdate(boardId: string, id: string, patch: Partial<SyncedBoardObject>): void {
    const room = this.rooms.get(boardId);
    if (!room) return;
    updateObjectInYMap(room.ydoc, id, patch, 'rest');
  }

  applyRestDelete(boardId: string, id: string): void {
    const room = this.rooms.get(boardId);
    if (!room) return;
    deleteObjectFromYMap(room.ydoc, id, 'rest');
  }

  getActiveRoom(boardId: string): BoardRoom | undefined {
    return this.rooms.get(boardId);
  }

  attach(httpServer: HttpServer): WebSocketServer {
    const wss = new WebSocketServer({ noServer: true });
    this.wss = wss;

    backgroundWorker.start((boardId) => this.rooms.get(boardId)?.ydoc);

    httpServer.on('upgrade', async (req: IncomingMessage, socket, head) => {
      try {
        const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

        if (url.pathname === '/ws/events') {
          await eventsHub.handleUpgrade(req, socket, head);
          return;
        }

        const match = /^\/ws\/boards\/([^/]+)$/.exec(url.pathname);
        if (!match) {
          socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
          socket.destroy();
          return;
        }

        const boardId = decodeURIComponent(match[1]);

        if (this.totalConnections >= env.wsMaxTotalConnections) {
          socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
          socket.destroy();
          return;
        }

        const authHeader = req.headers.authorization;
        const token =
          url.searchParams.get('token') ||
          (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null);

        if (!token) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }

        let userId: string;
        try {
          const decoded = verifyAccessToken(token);
          userId = decoded.sub;
        } catch {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }

        let role: Role;
        try {
          const access = await assertBoardAccess(boardId, userId);
          role = access.role;
        } catch {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }

        const room = await this.getOrCreateRoom(boardId);
        if (room.clients.size >= env.wsMaxConnectionsPerBoard) {
          socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
          socket.destroy();
          return;
        }

        wss.handleUpgrade(req, socket, head, (ws) => {
          this.handleConnection(ws, room, userId, role);
        });
      } catch {
        socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
        socket.destroy();
      }
    });

    return wss;
  }

  private handleConnection(
    ws: WebSocket,
    room: BoardRoom,
    userId: string,
    role: Role
  ): void {
    const conn: ClientConnection = {
      ws,
      userId,
      role,
      boardId: room.boardId,
      controlledIds: new Set(),
    };

    room.clients.add(conn);
    this.totalConnections += 1;

    // Send initial SyncStep1
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, room.ydoc);
    ws.send(encoding.toUint8Array(syncEncoder));

    // Send current awareness states
    const awarenessStates = room.awareness.getStates();
    if (awarenessStates.size > 0) {
      const awEncoder = encoding.createEncoder();
      encoding.writeVarUint(awEncoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        awEncoder,
        awarenessProtocol.encodeAwarenessUpdate(
          room.awareness,
          Array.from(awarenessStates.keys())
        )
      );
      ws.send(encoding.toUint8Array(awEncoder));
    }

    ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
      try {
        const buf = Array.isArray(data)
          ? Buffer.concat(data)
          : data instanceof ArrayBuffer
            ? new Uint8Array(data)
            : new Uint8Array(data);

        const decoder = decoding.createDecoder(buf);
        const messageType = decoding.readVarUint(decoder);

        if (messageType === MESSAGE_SYNC) {
          const peekDecoder = decoding.createDecoder(buf);
          decoding.readVarUint(peekDecoder);
          const syncMessageType = decoding.readVarUint(peekDecoder);

          const isWriteOperation =
            syncMessageType === syncProtocol.messageYjsSyncStep2 ||
            syncMessageType === syncProtocol.messageYjsUpdate;

          if (isWriteOperation && conn.role !== Role.OWNER && conn.role !== Role.EDITOR) {
            return;
          }

          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MESSAGE_SYNC);
          syncProtocol.readSyncMessage(decoder, encoder, room.ydoc, conn);
          if (encoding.length(encoder) > 1) {
            ws.send(encoding.toUint8Array(encoder));
          }
        } else if (messageType === MESSAGE_AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(
            room.awareness,
            decoding.readVarUint8Array(decoder),
            conn
          );
        }
      } catch {
        // Safely ignore malformed messages
      }
    });

    ws.on('close', () => {
      room.clients.delete(conn);
      this.totalConnections = Math.max(0, this.totalConnections - 1);

      if (conn.controlledIds.size > 0) {
        awarenessProtocol.removeAwarenessStates(
          room.awareness,
          Array.from(conn.controlledIds),
          'disconnect'
        );
      }

      if (room.clients.size === 0) {
        room.cleanupTimer = setTimeout(() => {
          void this.cleanupRoom(room.boardId);
        }, 5000);
      }
    });
  }

  private async cleanupRoom(boardId: string): Promise<void> {
    const room = this.rooms.get(boardId);
    if (!room || room.clients.size > 0) return;

    if (room.persistTimer) {
      clearTimeout(room.persistTimer);
      room.persistTimer = null;
    }
    await this.persistRoom(room);
    room.awareness.destroy();
    room.ydoc.destroy();
    this.rooms.delete(boardId);
  }

  async shutdown(): Promise<void> {
    await aiJobManager.shutdown();
    await backgroundWorker.shutdown();
    await eventsHub.shutdown();
    for (const room of this.rooms.values()) {
      if (room.persistTimer) {
        clearTimeout(room.persistTimer);
        room.persistTimer = null;
      }
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }
      await this.persistRoom(room);
      for (const client of room.clients) {
        client.ws.close(1001, 'Server shutting down');
      }
      room.awareness.destroy();
      room.ydoc.destroy();
    }
    this.rooms.clear();
    if (this.wss) {
      await new Promise<void>((resolve) => this.wss!.close(() => resolve()));
      this.wss = null;
    }
  }
}

export const boardRoomManager = new BoardRoomManager();
