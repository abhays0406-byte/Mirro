import { execSync } from 'child_process';
import http from 'http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { boardRoomManager } from '../src/realtime/boardRoomManager.js';
import { createAndDeliverNotification } from '../src/services/notificationService.js';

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

async function connectEventsWs(wsBaseUrl: string, token: string) {
  const ws = new WebSocket(`${wsBaseUrl}/ws/events?token=${encodeURIComponent(token)}`);
  const events: Array<{ type: string; payload?: any; boardId?: string; code?: string }> = [];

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
    ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
  });

  return {
    ws,
    events,
    subscribeBoard: (boardId: string) => {
      ws.send(JSON.stringify({ type: 'subscribe_board', boardId }));
    },
    close: () =>
      new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

describe('MIRRO Module 5: Comments, Threads, Mentions & Notifications', () => {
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

  it('supports board & object comments, replies, editing, deletion, resolve/reopen, and RBAC', async () => {
    const eval1 = await request(baseUrl).post('/api/eval/session');
    const eval2 = await request(baseUrl).post('/api/eval/session');
    const { board_id, owner_token, editor_token, commenter_token, viewer_token } = eval1.body;
    const otherBoardId = eval2.body.board_id as string;

    // 1. Viewer cannot create a comment
    const viewerPost = await request(baseUrl)
      .post(`/api/boards/${board_id}/comments`)
      .set('Authorization', `Bearer ${viewer_token}`)
      .send({ content: 'Blocked viewer comment' });
    expect(viewerPost.status).toBe(403);

    // 2. Commenter creates a board-level comment
    const boardCommentRes = await request(baseUrl)
      .post(`/api/boards/${board_id}/comments`)
      .set('Authorization', `Bearer ${commenter_token}`)
      .send({ content: 'Great layout overall!' });
    expect(boardCommentRes.status).toBe(201);
    const boardCommentId = boardCommentRes.body.data.comment.id as string;

    // 3. Editor creates an object-level comment
    const objRes = await request(baseUrl)
      .post(`/api/boards/${board_id}/objects`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ type: 'sticky', x: 100, y: 100, w: 200, h: 150, text: 'Sticky' });
    const objectId = objRes.body.id as string;

    const objCommentRes = await request(baseUrl)
      .post(`/api/boards/${board_id}/comments`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ content: 'Review this sticky note', objectId });
    expect(objCommentRes.status).toBe(201);
    expect(objCommentRes.body.data.comment.objectId).toBe(objectId);

    // 4. Non-author cannot edit Commenter's comment
    const editBlocked = await request(baseUrl)
      .patch(`/api/comments/${boardCommentId}`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ content: 'Tampered' });
    expect(editBlocked.status).toBe(403);

    // Author can edit own comment
    const editOk = await request(baseUrl)
      .patch(`/api/comments/${boardCommentId}`)
      .set('Authorization', `Bearer ${commenter_token}`)
      .send({ content: 'Updated board feedback!' });
    expect(editOk.status).toBe(200);
    expect(editOk.body.data.comment.content).toBe('Updated board feedback!');

    // 5. Threaded reply
    const replyRes = await request(baseUrl)
      .post(`/api/comments/${boardCommentId}/replies`)
      .set('Authorization', `Bearer ${editor_token}`)
      .send({ content: 'Thanks, adjusting spacing now.' });
    expect(replyRes.status).toBe(201);

    // 6. Commenter & Viewer cannot resolve; Editor/Owner can resolve & reopen
    const commenterResolve = await request(baseUrl)
      .post(`/api/comments/${boardCommentId}/resolve`)
      .set('Authorization', `Bearer ${commenter_token}`);
    expect(commenterResolve.status).toBe(403);

    const editorResolve = await request(baseUrl)
      .post(`/api/comments/${boardCommentId}/resolve`)
      .set('Authorization', `Bearer ${editor_token}`);
    expect(editorResolve.status).toBe(200);
    expect(editorResolve.body.data.comment.resolved).toBe(true);

    const ownerReopen = await request(baseUrl)
      .post(`/api/comments/${boardCommentId}/reopen`)
      .set('Authorization', `Bearer ${owner_token}`);
    expect(ownerReopen.status).toBe(200);
    expect(ownerReopen.body.data.comment.resolved).toBe(false);

    // 7. Cross-workspace access prevention
    const crossGet = await request(baseUrl)
      .get(`/api/boards/${otherBoardId}/comments`)
      .set('Authorization', `Bearer ${owner_token}`);
    expect(crossGet.status).toBe(403);

    // 8. Delete own comment
    const delRes = await request(baseUrl)
      .delete(`/api/comments/${boardCommentId}`)
      .set('Authorization', `Bearer ${commenter_token}`);
    expect(delRes.status).toBe(200);
  });

  it('supports @mention autocomplete, workspace isolation, real-time comments, and real-time notifications', async () => {
    const eval1 = await request(baseUrl).post('/api/eval/session');
    const eval2 = await request(baseUrl).post('/api/eval/session');
    const { board_id, owner_token, editor_token } = eval1.body;

    const boardRes = await request(baseUrl)
      .get(`/api/boards/${board_id}`)
      .set('Authorization', `Bearer ${owner_token}`);
    const workspaceId = boardRes.body.data.board.workspaceId as string;

    const editorMe = await request(baseUrl)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${editor_token}`);
    const editorId = editorMe.body.data.user.id as string;

    const outsiderMe = await request(baseUrl)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${eval2.body.owner_token}`);
    const outsiderId = outsiderMe.body.data.user.id as string;

    // 1. Mention member search
    const searchRes = await request(baseUrl)
      .get(`/api/workspaces/${workspaceId}/members/search?q=Editor`)
      .set('Authorization', `Bearer ${owner_token}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.members.some((m: { id: string }) => m.id === editorId)).toBe(true);

    // 2. Mentioning a user outside the workspace is rejected
    const badMention = await request(baseUrl)
      .post(`/api/boards/${board_id}/comments`)
      .set('Authorization', `Bearer ${owner_token}`)
      .send({ content: '@Outsider hi', mentionIds: [outsiderId] });
    expect(badMention.status).toBe(400);
    expect(badMention.body.error.code).toBe('INVALID_MENTION');

    // 3. Connect real-time events WS for editor & outsider
    const editorWs = await connectEventsWs(wsBaseUrl, editor_token);
    const outsiderWs = await connectEventsWs(wsBaseUrl, eval2.body.owner_token);

    editorWs.subscribeBoard(board_id);
    outsiderWs.subscribeBoard(board_id);

    await waitFor(() =>
      editorWs.events.some((e) => e.type === 'subscribed' && e.boardId === board_id)
    );
    await waitFor(() => outsiderWs.events.some((e) => e.type === 'error' && e.code === 'FORBIDDEN'));

    // 4. Owner posts comment mentioning Editor -> real-time comment + real-time notification
    const mentionComment = await request(baseUrl)
      .post(`/api/boards/${board_id}/comments`)
      .set('Authorization', `Bearer ${owner_token}`)
      .send({
        content: '@Eval Editor Please review these sticky notes.',
        mentionIds: [editorId],
      });
    expect(mentionComment.status).toBe(201);

    await waitFor(() => editorWs.events.some((e) => e.type === 'comment:created'));
    await waitFor(() => editorWs.events.some((e) => e.type === 'notification:created'));

    // Outsider must NOT receive comment events for unauthorized board
    expect(outsiderWs.events.some((e) => e.type === 'comment:created')).toBe(false);

    // 5. Notification persistence, unread count, mark as read, mark all read, and deduplication
    const unreadRes = await request(baseUrl)
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${editor_token}`);
    expect(unreadRes.body.data.unreadCount).toBe(1);

    const listNotifs = await request(baseUrl)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${editor_token}`);
    expect(listNotifs.body.data.notifications).toHaveLength(1);
    const notifId = listNotifs.body.data.notifications[0].id as string;

    // Duplicate notification with same dedupKey is ignored
    const dupNotif = await createAndDeliverNotification({
      recipientId: editorId,
      actorId: mentionComment.body.data.comment.authorId,
      type: 'COMMENT_MENTION',
      boardId: board_id,
      commentId: mentionComment.body.data.comment.id,
      message: 'Duplicate',
      dedupKey: `mention:${mentionComment.body.data.comment.id}:${editorId}`,
    });
    expect(dupNotif).toBeNull();

    const markReadRes = await request(baseUrl)
      .patch(`/api/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${editor_token}`);
    expect(markReadRes.status).toBe(200);
    expect(markReadRes.body.data.unreadCount).toBe(0);

    const markAllRes = await request(baseUrl)
      .patch('/api/notifications/read-all')
      .set('Authorization', `Bearer ${editor_token}`);
    expect(markAllRes.status).toBe(200);
    expect(markAllRes.body.data.unreadCount).toBe(0);

    await editorWs.close();
    await outsiderWs.close();
  });
});
