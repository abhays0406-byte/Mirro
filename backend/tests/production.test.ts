import { execSync } from 'child_process';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { boardRoomManager } from '../src/realtime/boardRoomManager.js';

const app = createApp();

describe('MIRRO Production Readiness: Health, Security Headers & Evaluation Contract', () => {
  beforeAll(async () => {
    execSync('npx prisma db push --schema=prisma/schema.sqlite.prisma --force-reset --skip-generate', {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: 'file:./test.db' },
    });
  });

  afterAll(async () => {
    await boardRoomManager.shutdown();
    await prisma.$disconnect();
  });

  it('returns 200 on GET /api/health with connected database and helmet security headers', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.database).toBe('connected');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it('preserves exact evaluation API contracts and role enforcement', async () => {
    const evalRes = await request(app).post('/api/eval/session');
    expect(evalRes.status).toBe(201);
    const { board_id, owner_token, editor_token, commenter_token, viewer_token } = evalRes.body;
    expect(typeof board_id).toBe('string');
    expect(typeof owner_token).toBe('string');
    expect(typeof editor_token).toBe('string');
    expect(typeof commenter_token).toBe('string');
    expect(typeof viewer_token).toBe('string');

    const postRes = await request(app)
      .post(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ type: 'sticky', x: 100, y: 100, w: 200, h: 150, text: 'Eval Note' });
    expect(postRes.status).toBe(201);
    expect(typeof postRes.body.id).toBe('string');

    const patchRes = await request(app)
      .patch(`/api/boards/${board_id}/objects/${postRes.body.id}`)
      .set('Authorization', `Bearer ${owner_token}`)
      .send({ text: 'Updated Eval Note', x: 150 });
    expect(patchRes.status).toBe(200);

    const getRes = await request(app)
      .get(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${viewer_token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.objects).toHaveLength(1);
    expect(getRes.body.objects[0]).toMatchObject({
      id: postRes.body.id,
      type: 'sticky',
      x: 150,
      y: 100,
      w: 200,
      h: 150,
      text: 'Updated Eval Note',
    });

    for (const roToken of [viewer_token, commenter_token]) {
      const blocked = await request(app)
        .post(`/api/boards/${board_id}/objects`)
        .set('Authorization', `Bearer ${roToken}`)
        .send({ type: 'sticky', x: 0, y: 0, w: 100, h: 100 });
      expect(blocked.status).toBe(403);
    }
  });
});
