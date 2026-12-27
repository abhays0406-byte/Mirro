import { execSync } from 'child_process';
import http from 'http';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { boardRoomManager } from '../src/realtime/boardRoomManager.js';
import { writeObjectToYMap } from '../src/realtime/yjsObjectSync.js';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;

interface TestWsClient {
  ws: WebSocket;
  ydoc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  close: () => Promise<void>;
}

function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve, reject) => {
    if (predicate()) return resolve();
    const start = Date.now();
    const interval = setInterval(() => {
      if (predicate()) {
        clearInterval(interval);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(interval);
        reject(new Error('Timed out waiting for condition'));
      }
    }, 25);
  });
}

async function connectYjsClient(
  wsBaseUrl: string,
  boardId: string,
  token: string
): Promise<TestWsClient> {
  const ydoc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(ydoc);
  const ws = new WebSocket(`${wsBaseUrl}/ws/boards/${boardId}?token=${encodeURIComponent(token)}`);

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));
    ws.once('unexpected-response', (_req, res) => {
      reject(new Error(`HTTP ${res.statusCode}`));
    });
  });

  const onYDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === 'remote') return;
    if (ws.readyState === WebSocket.OPEN) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MESSAGE_SYNC);
      syncProtocol.writeUpdate(enc, update);
      ws.send(encoding.toUint8Array(enc));
    }
  };
  ydoc.on('update', onYDocUpdate);

  const onAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown
  ) => {
    if (origin === 'remote') return;
    if (ws.readyState === WebSocket.OPEN) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        enc,
        awarenessProtocol.encodeAwarenessUpdate(awareness, added.concat(updated, removed))
      );
      ws.send(encoding.toUint8Array(enc));
    }
  };
  awareness.on('update', onAwarenessUpdate);

  ws.on('message', (data: Buffer) => {
    const decoder = decoding.createDecoder(new Uint8Array(data));
    const msgType = decoding.readVarUint(decoder);
    if (msgType === MESSAGE_SYNC) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.readSyncMessage(decoder, encoder, ydoc, 'remote');
      if (encoding.length(encoder) > 1 && ws.readyState === WebSocket.OPEN) {
        ws.send(encoding.toUint8Array(encoder));
      }
    } else if (msgType === MESSAGE_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(
        awareness,
        decoding.readVarUint8Array(decoder),
        'remote'
      );
    }
  });

  return {
    ws,
    ydoc,
    awareness,
    close: () =>
      new Promise<void>((resolve) => {
        ydoc.off('update', onYDocUpdate);
        awareness.off('update', onAwarenessUpdate);
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

describe('MIRRO Module 3: Realtime Yjs Collaboration Engine', () => {
  let server: http.Server;
  let baseUrl: string;
  let wsBaseUrl: string;

  beforeAll(async () => {
    execSync('npx prisma db push --schema=prisma/schema.sqlite.prisma --force-reset --skip-generate', {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: 'file:./test.db' },
    });

    const app = createApp();
    server = http.createServer(app);
    boardRoomManager.attach(server);

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await boardRoomManager.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it('validates POST /api/eval/session, WS auth, and unauthorized access', async () => {
    const evalRes = await request(baseUrl).post('/api/eval/session');
    expect(evalRes.status).toBe(201);
    const { board_id, owner_token, editor_token, commenter_token, viewer_token } = evalRes.body;
    expect(board_id).toBeDefined();
    expect(owner_token).toBeDefined();
    expect(editor_token).toBeDefined();
    expect(commenter_token).toBeDefined();
    expect(viewer_token).toBeDefined();

    // Missing/invalid token rejected with 401
    await expect(connectYjsClient(wsBaseUrl, board_id, 'invalid-jwt')).rejects.toThrow('HTTP 401');

    // Outsider user rejected with 403
    const outsider = await request(baseUrl).post('/api/auth/register').send({
      name: 'Outsider',
      email: 'ws-outsider@mirro.app',
      password: 'Password123',
    });
    await expect(
      connectYjsClient(wsBaseUrl, board_id, outsider.body.data.accessToken)
    ).rejects.toThrow('HTTP 403');
  });

  it('enforces Viewer and Commenter write restrictions over WebSocket', async () => {
    const evalRes = await request(baseUrl).post('/api/eval/session');
    const { board_id, owner_token, viewer_token, commenter_token } = evalRes.body;

    const ownerClient = await connectYjsClient(wsBaseUrl, board_id, owner_token);
    const viewerClient = await connectYjsClient(wsBaseUrl, board_id, viewer_token);
    const commenterClient = await connectYjsClient(wsBaseUrl, board_id, commenter_token);

    // Viewer & Commenter attempt to create objects via Y.Doc
    writeObjectToYMap(viewerClient.ydoc, {
      id: 'viewer-hack-1',
      boardId: board_id,
      type: 'sticky',
      x: 10,
      y: 10,
      w: 100,
      h: 100,
      text: 'Viewer Hack',
      zIndex: 1,
      style: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    writeObjectToYMap(commenterClient.ydoc, {
      id: 'commenter-hack-1',
      boardId: board_id,
      type: 'sticky',
      x: 20,
      y: 20,
      w: 100,
      h: 100,
      text: 'Commenter Hack',
      zIndex: 2,
      style: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await new Promise((r) => setTimeout(r, 200));

    // Owner's doc & REST API must NOT contain viewer/commenter writes
    expect(ownerClient.ydoc.getMap('objects').has('viewer-hack-1')).toBe(false);
    expect(ownerClient.ydoc.getMap('objects').has('commenter-hack-1')).toBe(false);

    const restObjs = await request(baseUrl)
      .get(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${owner_token}`);
    expect(restObjs.body.objects).toHaveLength(0);

    await ownerClient.close();
    await viewerClient.close();
    await commenterClient.close();
  });

  it('synchronizes creation, concurrent edits on same & different objects, deletion, and collaborative undo/redo', async () => {
    const evalRes = await request(baseUrl).post('/api/eval/session');
    const { board_id, owner_token, editor_token } = evalRes.body;

    const clientA = await connectYjsClient(wsBaseUrl, board_id, owner_token);
    const clientB = await connectYjsClient(wsBaseUrl, board_id, editor_token);

    const undoA = new Y.UndoManager(clientA.ydoc.getMap('objects'), {
      trackedOrigins: new Set(['local-a']),
      captureTimeout: 0,
    });

    // 1. Client A creates object 1 -> propagates to Client B
    writeObjectToYMap(
      clientA.ydoc,
      {
        id: 'obj-1',
        boardId: board_id,
        type: 'sticky',
        x: 100,
        y: 100,
        w: 200,
        h: 150,
        text: 'Initial',
        zIndex: 1,
        style: { fill: '#FEF08A' },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      'local-a'
    );

    await waitFor(() => clientB.ydoc.getMap('objects').has('obj-1'));

    // 2. Simultaneous independent edits & concurrent edits to the same object
    clientA.ydoc.transact(() => {
      const m = clientA.ydoc.getMap<Y.Map<unknown>>('objects').get('obj-1')!;
      m.set('x', 300);
      m.set('y', 250);
    }, 'local-a');

    clientB.ydoc.transact(() => {
      const m = clientB.ydoc.getMap<Y.Map<unknown>>('objects').get('obj-1')!;
      m.set('text', 'Updated by B');
      const style = m.get('style') as Y.Map<unknown>;
      style.set('fill', '#BBF7D0');
    }, 'local-b');

    writeObjectToYMap(
      clientB.ydoc,
      {
        id: 'obj-2',
        boardId: board_id,
        type: 'rectangle',
        x: 500,
        y: 100,
        w: 180,
        h: 120,
        text: 'From B',
        zIndex: 2,
        style: {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      'local-b'
    );

    await waitFor(() => {
      const mapA = clientA.ydoc.getMap<Y.Map<unknown>>('objects');
      const obj1A = mapA.get('obj-1');
      return Boolean(
        mapA.has('obj-2') &&
          obj1A?.get('text') === 'Updated by B' &&
          obj1A?.get('x') === 300
      );
    });

    const obj1B = clientB.ydoc.getMap<Y.Map<unknown>>('objects').get('obj-1')!;
    expect(obj1B.get('x')).toBe(300);
    expect(obj1B.get('text')).toBe('Updated by B');
    expect((obj1B.get('style') as Y.Map<unknown>).get('fill')).toBe('#BBF7D0');

    // 3. Collaborative Undo/Redo: Client A undoes only its own move, leaving obj-2 & B's text intact
    undoA.undo();
    await waitFor(() => obj1B.get('x') === 100);
    expect(clientB.ydoc.getMap('objects').has('obj-2')).toBe(true);

    undoA.redo();
    await waitFor(() => obj1B.get('x') === 300);

    // 4. Deletion propagation
    clientB.ydoc.transact(() => {
      clientB.ydoc.getMap('objects').delete('obj-2');
    }, 'local-b');
    await waitFor(() => !clientA.ydoc.getMap('objects').has('obj-2'));

    // 5. REST & CRDT consistency
    const restGet = await request(baseUrl)
      .get(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${owner_token}`);
    expect(restGet.status).toBe(200);
    expect(restGet.body.objects).toHaveLength(1);
    expect(restGet.body.objects[0].id).toBe('obj-1');
    expect(restGet.body.objects[0].x).toBe(300);

    const restPost = await request(baseUrl)
      .post(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ type: 'ellipse', x: 50, y: 50, w: 120, h: 120, text: 'REST Oval' });
    expect(restPost.status).toBe(201);
    const restObjId = restPost.body.id as string;

    await waitFor(() => clientA.ydoc.getMap('objects').has(restObjId));

    undoA.destroy();
    await clientA.close();
    await clientB.close();
  });

  it('synchronizes Awareness cursors, cleans up on disconnect, and merges offline edits on reconnect', async () => {
    const evalRes = await request(baseUrl).post('/api/eval/session');
    const { board_id, owner_token, editor_token } = evalRes.body;

    const clientA = await connectYjsClient(wsBaseUrl, board_id, owner_token);
    let clientB = await connectYjsClient(wsBaseUrl, board_id, editor_token);

    // Awareness cursor sync
    clientA.awareness.setLocalState({
      user: { id: 'u-a', name: 'Alice', color: '#4F46E5' },
      cursor: { x: 420, y: 180 },
      selection: ['obj-1'],
    });

    await waitFor(() => {
      const states = clientB.awareness.getStates();
      return Array.from(states.values()).some(
        (s) => (s.cursor as { x: number } | undefined)?.x === 420
      );
    });

    // Offline edit & reconnect CRDT merge
    const offlineDoc = clientB.ydoc;
    await clientB.close();

    // Wait for A's awareness to remove B
    await waitFor(() => clientA.awareness.getStates().size === 1);

    // Client B makes an edit while offline
    writeObjectToYMap(offlineDoc, {
      id: 'offline-obj',
      boardId: board_id,
      type: 'text',
      x: 220,
      y: 330,
      w: 200,
      h: 48,
      text: 'Created Offline',
      zIndex: 5,
      style: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    // Reconnect a new client carrying offlineDoc state (simulating IndexedDB hydration + WS sync)
    clientB = await connectYjsClient(wsBaseUrl, board_id, editor_token);
    Y.applyUpdate(clientB.ydoc, Y.encodeStateAsUpdate(offlineDoc));

    await waitFor(() => clientA.ydoc.getMap('objects').has('offline-obj'));
    expect(
      clientA.ydoc.getMap<Y.Map<unknown>>('objects').get('offline-obj')?.get('text')
    ).toBe('Created Offline');

    await clientA.close();
    await clientB.close();
  });

  it('supports at least 10 concurrent WebSocket editors on the same board', async () => {
    const evalRes = await request(baseUrl).post('/api/eval/session');
    const { board_id, editor_token } = evalRes.body;

    const clients = await Promise.all(
      Array.from({ length: 10 }, () => connectYjsClient(wsBaseUrl, board_id, editor_token))
    );

    clients.forEach((client, idx) => {
      writeObjectToYMap(client.ydoc, {
        id: `concurrent-${idx}`,
        boardId: board_id,
        type: 'sticky',
        x: idx * 50,
        y: 100,
        w: 150,
        h: 120,
        text: `Note ${idx}`,
        zIndex: idx,
        style: {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });

    await waitFor(() =>
      clients.every((c) => c.ydoc.getMap('objects').size === 10)
    );

    await Promise.all(clients.map((c) => c.close()));
  });
});
