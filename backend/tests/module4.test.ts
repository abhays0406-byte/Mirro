import { execSync } from 'child_process';
import http from 'http';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { boardRoomManager } from '../src/realtime/boardRoomManager.js';
import {
  appendIncrementalUpdate,
  compactBoardUpdates,
  createSnapshot,
  recoverBoardDoc,
} from '../src/realtime/persistenceService.js';
import { readAllObjectsFromYDoc, writeObjectToYMap } from '../src/realtime/yjsObjectSync.js';

const MESSAGE_SYNC = 0;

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

async function connectSyncClient(wsBaseUrl: string, boardId: string, token: string) {
  const ydoc = new Y.Doc();
  const ws = new WebSocket(`${wsBaseUrl}/ws/boards/${boardId}?token=${encodeURIComponent(token)}`);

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
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(encoder, ydoc);
      ws.send(encoding.toUint8Array(encoder));
      resolve();
    });
    ws.once('error', reject);
  });

  return {
    ws,
    ydoc,
    close: () =>
      new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

describe('MIRRO Module 4: Persistence, Snapshots, Compaction, Version History & Restore', () => {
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

  it('persists incremental updates, deduplicates snapshots, compacts safely, and recovers from corrupted snapshot', async () => {
    const evalRes = await request(baseUrl).post('/api/eval/session');
    const boardId = evalRes.body.board_id as string;

    const doc = new Y.Doc();
    const capturedUpdates: Uint8Array[] = [];
    doc.on('update', (u: Uint8Array) => capturedUpdates.push(u));

    // Create 5 objects -> 5 incremental updates
    for (let i = 1; i <= 5; i++) {
      writeObjectToYMap(doc, {
        id: `inc-${i}`,
        boardId,
        type: 'sticky',
        x: i * 40,
        y: 100,
        w: 150,
        h: 120,
        text: `Item ${i}`,
        zIndex: i,
        style: {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    for (const u of capturedUpdates) {
      const res = await appendIncrementalUpdate(boardId, u);
      expect(res.skipped).toBe(false);
    }

    // Duplicate update is skipped
    const dupUpdate = await appendIncrementalUpdate(boardId, capturedUpdates[0]);
    expect(dupUpdate.skipped).toBe(true);

    // Create snapshot & verify deduplication
    const snap1 = await createSnapshot(boardId, doc);
    expect(snap1.deduplicated).toBe(false);
    const snap1Dup = await createSnapshot(boardId, doc);
    expect(snap1Dup.deduplicated).toBe(true);

    // Add 2 more updates after snapshot
    const postSnapUpdates: Uint8Array[] = [];
    const postListener = (u: Uint8Array) => postSnapUpdates.push(u);
    doc.on('update', postListener);
    writeObjectToYMap(doc, {
      id: 'inc-6',
      boardId,
      type: 'rectangle',
      x: 300,
      y: 200,
      w: 160,
      h: 100,
      text: 'After Snapshot',
      zIndex: 6,
      style: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    for (const u of postSnapUpdates) {
      await appendIncrementalUpdate(boardId, u);
    }

    // Compact with retention=2: deletes older updates covered by snap1, keeps post-snapshot updates
    const { deletedCount } = await compactBoardUpdates(boardId, 2);
    expect(deletedCount).toBe(3);

    // Inject a corrupted newer snapshot to verify fallback recovery
    await prisma.boardSnapshot.create({
      data: {
        boardId,
        sequence: snap1.snapshot.sequence + 100,
        state: Buffer.from([255, 254, 253, 0, 1]), // invalid Yjs binary
        stateHash: 'corrupted-hash',
        objectCount: 0,
      },
    });

    // Recover should fall back to snap1 + replay inc-6
    const recovered = await recoverBoardDoc(boardId);
    const objects = readAllObjectsFromYDoc(recovered.ydoc, boardId);
    expect(objects).toHaveLength(6);
    expect(objects.find((o) => o.id === 'inc-6')?.text).toBe('After Snapshot');

    recovered.ydoc.destroy();
    doc.destroy();
  });

  it('supports version history, cross-board protection, permissions, preview, and live WS restore', async () => {
    const eval1 = await request(baseUrl).post('/api/eval/session');
    const eval2 = await request(baseUrl).post('/api/eval/session');
    const { board_id, owner_token, editor_token, commenter_token, viewer_token } = eval1.body;
    const otherBoardId = eval2.body.board_id as string;

    // 1. Add initial object via REST
    await request(baseUrl)
      .post(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ type: 'sticky', x: 50, y: 50, w: 180, h: 140, text: 'Version 1 Note' });

    // 2. Viewer/Commenter cannot create versions
    const viewerVer = await request(baseUrl)
      .post(`/api/boards/${board_id}/versions`)
      .set('Authorization', `Bearer ${viewer_token}`)
      .send({ label: 'Blocked' });
    expect(viewerVer.status).toBe(403);

    const commenterVer = await request(baseUrl)
      .post(`/api/boards/${board_id}/versions`)
      .set('Authorization', `Bearer ${commenter_token}`)
      .send({ label: 'Blocked' });
    expect(commenterVer.status).toBe(403);

    // 3. Owner creates manual version v1
    const v1Res = await request(baseUrl)
      .post(`/api/boards/${board_id}/versions`)
      .set('Authorization', `Bearer ${owner_token}`)
      .send({ label: 'v1.0 Milestone', description: 'Initial sticky' });
    expect(v1Res.status).toBe(201);
    const v1Id = v1Res.body.data.version.id as string;

    // 4. Modify board: add a second object
    await request(baseUrl)
      .post(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ type: 'rectangle', x: 300, y: 120, w: 200, h: 120, text: 'Later Box' });

    // 5. Viewer can list and preview v1
    const listRes = await request(baseUrl)
      .get(`/api/boards/${board_id}/versions?page=1&limit=10`)
      .set('Authorization', `Bearer ${viewer_token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.versions).toHaveLength(1);

    const previewRes = await request(baseUrl)
      .get(`/api/boards/${board_id}/versions/${v1Id}/preview`)
      .set('Authorization', `Bearer ${viewer_token}`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.objects).toHaveLength(1);
    expect(previewRes.body.data.objects[0].text).toBe('Version 1 Note');

    // Cross-board version access is blocked
    const crossBoard = await request(baseUrl)
      .get(`/api/boards/${otherBoardId}/versions/${v1Id}`)
      .set('Authorization', `Bearer ${eval2.body.owner_token}`);
    expect(crossBoard.status).toBe(404);

    // Viewer cannot restore
    const viewerRestore = await request(baseUrl)
      .post(`/api/boards/${board_id}/versions/${v1Id}/restore`)
      .set('Authorization', `Bearer ${viewer_token}`);
    expect(viewerRestore.status).toBe(403);

    // 6. Connect live WebSocket client, restore v1, verify real-time propagation
    const wsClient = await connectSyncClient(wsBaseUrl, board_id, viewer_token);
    await waitFor(() => wsClient.ydoc.getMap('objects').size === 2);

    const restoreRes = await request(baseUrl)
      .post(`/api/boards/${board_id}/versions/${v1Id}/restore`)
      .set('Authorization', `Bearer ${editor_token}`);
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.data.objectCount).toBe(1);

    await waitFor(() => wsClient.ydoc.getMap('objects').size === 1);
    const remaining = readAllObjectsFromYDoc(wsClient.ydoc, board_id);
    expect(remaining[0].text).toBe('Version 1 Note');

    // Safety backup + Restore entry recorded in version history
    const afterRestoreList = await request(baseUrl)
      .get(`/api/boards/${board_id}/versions`)
      .set('Authorization', `Bearer ${owner_token}`);
    expect(afterRestoreList.body.data.versions.length).toBeGreaterThanOrEqual(3);
    expect(afterRestoreList.body.data.versions[0].kind).toBe('RESTORE');

    await wsClient.close();
  });

  it('benchmarks loading a 2,000-object board in under 2 seconds', async () => {
    const evalRes = await request(baseUrl).post('/api/eval/session');
    const boardId = evalRes.body.board_id as string;

    const doc = new Y.Doc();
    doc.transact(() => {
      for (let i = 0; i < 2000; i++) {
        writeObjectToYMap(doc, {
          id: `bench-${i}`,
          boardId,
          type: i % 2 === 0 ? 'sticky' : 'rectangle',
          x: (i % 50) * 240,
          y: Math.floor(i / 50) * 180,
          w: 200,
          h: 140,
          text: `Object ${i}`,
          zIndex: i,
          style: { fill: '#FEF08A' },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      }
    });

    await createSnapshot(boardId, doc, { force: true });
    doc.destroy();

    const start = performance.now();
    const recovered = await recoverBoardDoc(boardId);
    const objects = readAllObjectsFromYDoc(recovered.ydoc, boardId);
    const elapsedMs = performance.now() - start;

    console.log(`[Benchmark] Recovered & parsed 2,000-object board in ${elapsedMs.toFixed(2)}ms`);

    expect(objects).toHaveLength(2000);
    expect(elapsedMs).toBeLessThan(2000);

    recovered.ydoc.destroy();
  });
});
