import { execSync } from 'child_process';
import http from 'http';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { setAIProviderForTesting, type AIProvider } from '../src/ai/aiProvider.js';
import {
  clusterOutputSchema,
  diagramOutputSchema,
  validateClusterOutput,
  validateDiagramOutput,
} from '../src/ai/aiSchemas.js';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { boardRoomManager } from '../src/realtime/boardRoomManager.js';
import { writeObjectToYMap } from '../src/realtime/yjsObjectSync.js';
import { AppError } from '../src/utils/errors.js';

const MESSAGE_SYNC = 0;

function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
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

async function connectEventsWs(wsBaseUrl: string, token: string) {
  const ws = new WebSocket(`${wsBaseUrl}/ws/events?token=${encodeURIComponent(token)}`);
  const events: Array<{ type: string; payload?: any; boardId?: string }> = [];
  ws.on('message', (raw: Buffer) => {
    try {
      events.push(JSON.parse(raw.toString('utf8')));
    } catch {
      // ignore
    }
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  return {
    ws,
    events,
    subscribeBoard: (boardId: string) =>
      ws.send(JSON.stringify({ type: 'subscribe_board', boardId })),
    close: () =>
      new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

async function connectYjsWs(wsBaseUrl: string, boardId: string, token: string) {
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

  const onUpdate = (u: Uint8Array, origin: unknown) => {
    if (origin === 'remote') return;
    if (ws.readyState === WebSocket.OPEN) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MESSAGE_SYNC);
      syncProtocol.writeUpdate(enc, u);
      ws.send(encoding.toUint8Array(enc));
    }
  };
  ydoc.on('update', onUpdate);

  return {
    ydoc,
    close: () =>
      new Promise<void>((resolve) => {
        ydoc.off('update', onUpdate);
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

describe('MIRRO Module 6: AI Facilitator', () => {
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

  afterEach(() => {
    setAIProviderForTesting(null);
  });

  afterAll(async () => {
    await boardRoomManager.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it('validates AI schemas and rejects hallucinated IDs, invalid connectors, and bad dimensions', () => {
    expect(() =>
      validateClusterOutput(
        clusterOutputSchema.parse({
          themes: [{ name: 'Auth', noteIds: ['unknown-id'], reasoning: 'test' }],
        }),
        ['n1', 'n2']
      )
    ).toThrow(/unknown sticky note ID/i);

    expect(() =>
      validateDiagramOutput(
        diagramOutputSchema.parse({
          title: 'Bad Connector',
          objects: [
            { id: 'r1', type: 'rectangle', x: 0, y: 0, w: 120, h: 80, text: 'A' },
            {
              id: 'c1',
              type: 'connector',
              x: 0,
              y: 0,
              w: 100,
              h: 0,
              style: { startObjectId: 'r1', endObjectId: 'missing-id' },
            },
          ],
        })
      )
    ).toThrow(/unknown endObjectId/i);

    expect(() =>
      validateDiagramOutput(
        diagramOutputSchema.parse({
          title: 'Bad Dimensions',
          objects: [{ id: 'r1', type: 'rectangle', x: 0, y: 0, w: 5, h: 5, text: 'Tiny' }],
        })
      )
    ).toThrow(/invalid dimensions/i);
  });

  it('handles missing API key gracefully and supports cancel/retry + RBAC', async () => {
    const evalRes = await request(baseUrl).post('/api/eval/session');
    const { board_id, owner_token, editor_token, viewer_token } = evalRes.body;

    // Viewer cannot start diagram or summary jobs
    const viewerDiag = await request(baseUrl)
      .post(`/api/boards/${board_id}/ai/diagram`)
      .set('Authorization', `Bearer ${viewer_token}`)
      .send({ prompt: 'Login flow diagram' });
    expect(viewerDiag.status).toBe(403);

    // Without AI_API_KEY, job transitions to FAILED with clear configuration message
    const noKeyRes = await request(baseUrl)
      .post(`/api/boards/${board_id}/ai/diagram`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ prompt: 'User onboarding flowchart' });
    expect(noKeyRes.status).toBe(202);
    const jobId = noKeyRes.body.data.job.id as string;

    await waitFor(async () => {
      return false;
    }, 10).catch(() => {});

    let finalJob: any;
    await waitFor(() => {
      return true;
    });
    for (let i = 0; i < 20; i++) {
      const check = await request(baseUrl)
        .get(`/api/ai/jobs/${jobId}`)
        .set('Authorization', `Bearer ${editor_token}`);
      if (check.body.data.job.status === 'FAILED') {
        finalJob = check.body.data.job;
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(finalJob?.status).toBe('FAILED');
    expect(finalJob?.error).toMatch(/not configured/i);

    // Mocked slow provider for cancel & retry
    const slowProvider: AIProvider = {
      name: 'mock-slow',
      model: 'mock',
      async generateStructured(_sys, _usr, schema, signal) {
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, 400);
          signal?.addEventListener('abort', () => {
            clearTimeout(t);
            reject(new AppError('Cancelled', 504, 'AI_TIMEOUT'));
          });
        });
        return schema.parse({
          title: 'Retried Flow',
          objects: [{ id: 'd1', type: 'rectangle', x: 0, y: 0, w: 180, h: 90, text: 'Start' }],
        });
      },
    };
    setAIProviderForTesting(slowProvider);

    const retryRes = await request(baseUrl)
      .post(`/api/ai/jobs/${jobId}/retry`)
      .set('Authorization', `Bearer ${editor_token}`);
    expect(retryRes.status).toBe(202);

    const cancelRes = await request(baseUrl)
      .post(`/api/ai/jobs/${jobId}/cancel`)
      .set('Authorization', `Bearer ${owner_token}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.job.status).toBe('CANCELLED');
  });

  it('runs clustering, text-to-diagram, summary jobs with real-time WS events, Yjs CRDT sync, and Undo', async () => {
    const evalRes = await request(baseUrl).post('/api/eval/session');
    const { board_id, owner_token, editor_token } = evalRes.body;

    // Seed 3 sticky notes
    const n1 = await request(baseUrl)
      .post(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ type: 'sticky', x: 50, y: 50, w: 200, h: 150, text: 'Onboarding is confusing' });
    const n2 = await request(baseUrl)
      .post(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ type: 'sticky', x: 300, y: 50, w: 200, h: 150, text: 'Users drop off at signup' });
    const n3 = await request(baseUrl)
      .post(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ type: 'sticky', x: 550, y: 50, w: 200, h: 150, text: 'Push alerts arrive late' });

    const noteIds = [n1.body.id, n2.body.id, n3.body.id] as string[];

    const mockProvider: AIProvider = {
      name: 'mock-ai',
      model: 'mock-v1',
      async generateStructured(sys, _usr, schema) {
        if (sys.includes('Cluster') || sys.includes('sticky notes')) {
          return schema.parse({
            themes: [
              {
                name: 'Onboarding',
                description: 'Signup and onboarding friction',
                noteIds: [noteIds[0], noteIds[1]],
                reasoning: 'Both relate to initial user signup.',
              },
              {
                name: 'Notifications',
                description: 'Alert delivery latency',
                noteIds: [noteIds[2]],
                reasoning: 'Relates to push alerts.',
              },
            ],
          });
        }
        if (sys.includes('diagram')) {
          return schema.parse({
            title: 'Auth Flow',
            objects: [
              { id: 'box-1', type: 'rectangle', x: 0, y: 0, w: 180, h: 90, text: 'Login' },
              { id: 'box-2', type: 'rectangle', x: 260, y: 0, w: 180, h: 90, text: 'Dashboard' },
              {
                id: 'conn-1',
                type: 'connector',
                x: 90,
                y: 45,
                w: 260,
                h: 0,
                style: { startObjectId: 'box-1', endObjectId: 'box-2', endX: 350, endY: 45 },
              },
            ],
          });
        }
        return schema.parse({
          overview: 'Board covers onboarding friction and notification delays.',
          themes: ['Onboarding', 'Notifications'],
          observations: ['3 sticky notes captured'],
          blockers: ['Late push alerts'],
          openQuestions: ['Which alert provider is used?'],
          actionItems: [
            {
              title: 'Audit onboarding funnel',
              description: 'Review drop-off metrics',
              priority: 'HIGH',
              suggestedOwner: null,
              suggestedDeadline: null,
            },
          ],
          nextSteps: ['Schedule design review'],
        });
      },
    };
    setAIProviderForTesting(mockProvider);

    const eventsWs = await connectEventsWs(wsBaseUrl, owner_token);
    eventsWs.subscribeBoard(board_id);
    await waitFor(() => eventsWs.events.some((e) => e.type === 'subscribed'));

    // 1. Trigger clustering job
    const clusterRes = await request(baseUrl)
      .post(`/api/boards/${board_id}/ai/cluster`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ noteIds });
    expect(clusterRes.status).toBe(202);
    const clusterJobId = clusterRes.body.data.job.id as string;

    await waitFor(() =>
      eventsWs.events.some(
        (e) => e.type === 'ai:job_completed' && e.payload?.job?.id === clusterJobId
      )
    );

    const clusterCheck = await request(baseUrl)
      .get(`/api/ai/jobs/${clusterJobId}`)
      .set('Authorization', `Bearer ${owner_token}`);
    expect(clusterCheck.body.data.job.result.themes).toHaveLength(2);

    // 2. Trigger diagram job
    const diagramRes = await request(baseUrl)
      .post(`/api/boards/${board_id}/ai/diagram`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ prompt: 'Create login to dashboard flow' });
    expect(diagramRes.status).toBe(202);
    const diagramJobId = diagramRes.body.data.job.id as string;

    await waitFor(() =>
      eventsWs.events.some(
        (e) => e.type === 'ai:job_completed' && e.payload?.job?.id === diagramJobId
      )
    );

    // 3. Trigger summary job
    const summaryRes = await request(baseUrl)
      .post(`/api/boards/${board_id}/ai/summarize`)
      .set('Authorization', `Bearer ${owner_token}`);
    expect(summaryRes.status).toBe(202);
    const summaryJobId = summaryRes.body.data.job.id as string;

    await waitFor(() =>
      eventsWs.events.some(
        (e) => e.type === 'ai:job_completed' && e.payload?.job?.id === summaryJobId
      )
    );

    // 4. Verify Yjs CRDT integration + UndoManager on AI diagram insertion
    const editorYjs = await connectYjsWs(wsBaseUrl, board_id, editor_token);
    const ownerYjs = await connectYjsWs(wsBaseUrl, board_id, owner_token);
    await waitFor(() => editorYjs.ydoc.getMap('objects').size === 3);

    const undoManager = new Y.UndoManager(editorYjs.ydoc.getMap('objects'), {
      trackedOrigins: new Set(['mirro-local-user']),
      captureTimeout: 400,
    });

    const diagJob = (
      await request(baseUrl)
        .get(`/api/ai/jobs/${diagramJobId}`)
        .set('Authorization', `Bearer ${editor_token}`)
    ).body.data.job;

    // Apply AI diagram in one atomic Yjs transaction
    editorYjs.ydoc.transact(() => {
      for (const spec of diagJob.result.objects) {
        writeObjectToYMap(
          editorYjs.ydoc,
          {
            id: `ai-${spec.id}`,
            boardId: board_id,
            type: spec.type,
            x: spec.x + 800,
            y: spec.y,
            w: spec.w,
            h: spec.h,
            text: spec.text || '',
            zIndex: 20,
            style: spec.style || {},
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          'mirro-local-user'
        );
      }
    }, 'mirro-local-user');

    // Broadcasts to connected collaborator & persists to REST API
    await waitFor(() => ownerYjs.ydoc.getMap('objects').size === 6);

    const restObjs = await request(baseUrl)
      .get(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${owner_token}`);
    expect(restObjs.body.objects).toHaveLength(6);

    // Single Undo cleanly removes all 3 AI-generated objects without touching original 3 stickies
    undoManager.undo();
    await waitFor(() => ownerYjs.ydoc.getMap('objects').size === 3);
    expect(ownerYjs.ydoc.getMap('objects').has(noteIds[0])).toBe(true);

    undoManager.destroy();
    await editorYjs.close();
    await ownerYjs.close();
    await eventsWs.close();
  });
});
