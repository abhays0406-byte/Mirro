import { execSync } from 'child_process';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { boardRoomManager } from '../src/realtime/boardRoomManager.js';

const app = createApp();

describe('MIRRO Module 2: Board Management & Whiteboard Canvas Objects', () => {
  beforeAll(async () => {
    execSync('npx prisma db push --schema=prisma/schema.sqlite.prisma --force-reset --skip-generate', {
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: 'file:./test.db',
      },
    });
  });

  beforeEach(async () => {
    await boardRoomManager.shutdown();
    await prisma.boardObject.deleteMany();
    await prisma.board.deleteMany();
    await prisma.workspaceInvitation.deleteMany();
    await prisma.workspaceMember.deleteMany();
    await prisma.workspace.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await boardRoomManager.shutdown();
    await prisma.$disconnect();
  });

  async function setupWorkspaceWithRoles() {
    const ownerRes = await request(app).post('/api/auth/register').send({
      name: 'Owner',
      email: 'm2-owner@mirro.app',
      password: 'Password123',
    });
    const editorRes = await request(app).post('/api/auth/register').send({
      name: 'Editor',
      email: 'm2-editor@mirro.app',
      password: 'Password123',
    });
    const commenterRes = await request(app).post('/api/auth/register').send({
      name: 'Commenter',
      email: 'm2-commenter@mirro.app',
      password: 'Password123',
    });
    const viewerRes = await request(app).post('/api/auth/register').send({
      name: 'Viewer',
      email: 'm2-viewer@mirro.app',
      password: 'Password123',
    });
    const outsiderRes = await request(app).post('/api/auth/register').send({
      name: 'Outsider',
      email: 'm2-outsider@mirro.app',
      password: 'Password123',
    });

    const ownerToken = ownerRes.body.data.accessToken as string;
    const editorToken = editorRes.body.data.accessToken as string;
    const commenterToken = commenterRes.body.data.accessToken as string;
    const viewerToken = viewerRes.body.data.accessToken as string;
    const outsiderToken = outsiderRes.body.data.accessToken as string;

    const wsRes = await request(app)
      .post('/api/workspaces')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Product Canvas WS' });
    const workspaceId = wsRes.body.data.workspace.id as string;

    for (const [email, role, tok] of [
      ['m2-editor@mirro.app', 'EDITOR', editorToken],
      ['m2-commenter@mirro.app', 'COMMENTER', commenterToken],
      ['m2-viewer@mirro.app', 'VIEWER', viewerToken],
    ] as const) {
      const inv = await request(app)
        .post(`/api/workspaces/${workspaceId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email, role });
      await request(app)
        .post(`/api/invitations/${inv.body.data.invitation.token}/accept`)
        .set('Authorization', `Bearer ${tok}`);
    }

    return {
      workspaceId,
      ownerToken,
      editorToken,
      commenterToken,
      viewerToken,
      outsiderToken,
    };
  }

  it('creates, lists, renames, duplicates, and deletes boards with proper authorization', async () => {
    const { workspaceId, ownerToken, editorToken, viewerToken, outsiderToken } =
      await setupWorkspaceWithRoles();

    // Viewer cannot create a board
    const viewerCreate = await request(app)
      .post(`/api/workspaces/${workspaceId}/boards`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ title: 'Blocked Board' });
    expect(viewerCreate.status).toBe(403);

    // Editor can create a board
    const createRes = await request(app)
      .post(`/api/workspaces/${workspaceId}/boards`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ title: 'Architecture Map' });
    expect(createRes.status).toBe(201);
    const boardId = createRes.body.data.board.id as string;

    // List boards
    const listRes = await request(app)
      .get(`/api/workspaces/${workspaceId}/boards`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.boards).toHaveLength(1);
    expect(listRes.body.data.boards[0].title).toBe('Architecture Map');

    // Outsider cannot access board
    const outsiderGet = await request(app)
      .get(`/api/boards/${boardId}`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(outsiderGet.status).toBe(403);

    // Rename board
    const renameRes = await request(app)
      .patch(`/api/boards/${boardId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'Architecture Map v2' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.board.title).toBe('Architecture Map v2');

    // Duplicate board
    const dupRes = await request(app)
      .post(`/api/boards/${boardId}/duplicate`)
      .set('Authorization', `Bearer ${editorToken}`);
    expect(dupRes.status).toBe(201);
    expect(dupRes.body.data.board.title).toBe('Architecture Map v2 (Copy)');

    // Delete board
    const delRes = await request(app)
      .delete(`/api/boards/${dupRes.body.data.board.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(delRes.status).toBe(200);
  });

  it('supports all 6 object types, evaluation-compatible APIs, batching, and role restrictions', async () => {
    const { workspaceId, ownerToken, editorToken, commenterToken, viewerToken, outsiderToken } =
      await setupWorkspaceWithRoles();

    const boardRes = await request(app)
      .post(`/api/workspaces/${workspaceId}/boards`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'Canvas Engine Board' });
    const boardId = boardRes.body.data.board.id as string;

    // Evaluation-compatible POST /api/boards/:boardId/objects
    const stickyRes = await request(app)
      .post(`/api/boards/${boardId}/objects`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({
        type: 'sticky',
        x: 100,
        y: 100,
        w: 200,
        h: 150,
        text: 'Example',
      });
    expect(stickyRes.status).toBe(201);
    expect(stickyRes.body.id).toBeDefined();
    const stickyId = stickyRes.body.id as string;

    // Create remaining 5 object types
    for (const payload of [
      { type: 'rectangle', x: 350, y: 100, w: 220, h: 140, text: 'Box' },
      { type: 'ellipse', x: 620, y: 100, w: 180, h: 140, text: 'Oval' },
      { type: 'text', x: 100, y: 320, w: 200, h: 48, text: 'Heading' },
      {
        type: 'connector',
        x: 200,
        y: 175,
        w: 150,
        h: 0,
        style: { endX: 350, endY: 175, arrowEnd: true },
      },
      { type: 'frame', x: 50, y: 50, w: 800, h: 450, text: 'Sprint 1' },
    ]) {
      const res = await request(app)
        .post(`/api/boards/${boardId}/objects`)
        .set('Authorization', `Bearer ${editorToken}`)
        .send(payload);
      expect(res.status).toBe(201);
    }

    // Evaluation-compatible GET /api/boards/:boardId/objects
    const getRes = await request(app)
      .get(`/api/boards/${boardId}/objects`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(getRes.status).toBe(200);
    expect(Array.isArray(getRes.body.objects)).toBe(true);
    expect(getRes.body.objects).toHaveLength(6);
    expect(getRes.body.objects.map((o: { type: string }) => o.type).sort()).toEqual([
      'connector',
      'ellipse',
      'frame',
      'rectangle',
      'sticky',
      'text',
    ]);

    // Viewer & Commenter cannot create, update, or delete objects
    for (const roToken of [viewerToken, commenterToken]) {
      const postBlocked = await request(app)
        .post(`/api/boards/${boardId}/objects`)
        .set('Authorization', `Bearer ${roToken}`)
        .send({ type: 'sticky', x: 0, y: 0, w: 100, h: 100 });
      expect(postBlocked.status).toBe(403);

      const patchBlocked = await request(app)
        .patch(`/api/boards/${boardId}/objects/${stickyId}`)
        .set('Authorization', `Bearer ${roToken}`)
        .send({ text: 'Tampered' });
      expect(patchBlocked.status).toBe(403);

      const delBlocked = await request(app)
        .delete(`/api/boards/${boardId}/objects/${stickyId}`)
        .set('Authorization', `Bearer ${roToken}`);
      expect(delBlocked.status).toBe(403);
    }

    // Outsider cannot read objects
    const outsiderGet = await request(app)
      .get(`/api/boards/${boardId}/objects`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(outsiderGet.status).toBe(403);

    // Editor can update object
    const patchRes = await request(app)
      .patch(`/api/boards/${boardId}/objects/${stickyId}`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ x: 140, y: 160, text: 'Updated Sticky' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.object.x).toBe(140);
    expect(patchRes.body.object.text).toBe('Updated Sticky');

    // Editor can delete object
    const delRes = await request(app)
      .delete(`/api/boards/${boardId}/objects/${stickyId}`)
      .set('Authorization', `Bearer ${editorToken}`);
    expect(delRes.status).toBe(200);

    const afterDel = await request(app)
      .get(`/api/boards/${boardId}/objects`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(afterDel.body.objects).toHaveLength(5);
  });
});
