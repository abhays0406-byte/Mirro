import { execSync } from 'child_process';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();

describe('MIRRO Module 1: Auth, Users, Workspaces, RBAC & Invitations', () => {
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
    await prisma.workspaceInvitation.deleteMany();
    await prisma.workspaceMember.deleteMany();
    await prisma.workspace.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function registerUser(name: string, email: string, password = 'Password123') {
    const res = await request(app).post('/api/auth/register').send({ name, email, password });
    return res;
  }

  describe('Authentication & User Management', () => {
    it('registers a new user, hashes password, and never exposes passwordHash', async () => {
      const res = await registerUser('Alice Owner', 'alice@mirro.app');
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe('alice@mirro.app');
      expect(res.body.data.user.passwordHash).toBeUndefined();
      expect(res.body.data.accessToken).toBeDefined();
      expect(res.body.data.refreshToken).toBeDefined();

      const dbUser = await prisma.user.findUnique({ where: { email: 'alice@mirro.app' } });
      expect(dbUser).not.toBeNull();
      expect(dbUser!.passwordHash).not.toBe('Password123');
    });

    it('prevents duplicate email registration', async () => {
      await registerUser('Alice', 'dup@mirro.app');
      const res = await registerUser('Alice 2', 'dup@mirro.app');
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_EXISTS');
    });

    it('logs in with valid credentials and rejects invalid credentials', async () => {
      await registerUser('Bob', 'bob@mirro.app');

      const badRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'bob@mirro.app', password: 'WrongPassword1' });
      expect(badRes.status).toBe(401);

      const unknownRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'nobody@mirro.app', password: 'Password123' });
      expect(unknownRes.status).toBe(401);

      const okRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'bob@mirro.app', password: 'Password123' });
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.accessToken).toBeDefined();
    });

    it('enforces authentication on protected endpoints and supports refresh + logout', async () => {
      const unauth = await request(app).get('/api/auth/me');
      expect(unauth.status).toBe(401);

      const reg = await registerUser('Carol', 'carol@mirro.app');
      const { accessToken, refreshToken } = reg.body.data;

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.email).toBe('carol@mirro.app');

      // Refresh rotates token
      const refreshRes = await request(app).post('/api/auth/refresh').send({ refreshToken });
      expect(refreshRes.status).toBe(200);
      const newRefreshToken = refreshRes.body.data.refreshToken;
      expect(newRefreshToken).not.toBe(refreshToken);

      // Old refresh token is now revoked
      const replayRes = await request(app).post('/api/auth/refresh').send({ refreshToken });
      expect(replayRes.status).toBe(401);

      // Logout revokes the new refresh token
      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .send({ refreshToken: newRefreshToken });
      expect(logoutRes.status).toBe(200);

      const afterLogout = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: newRefreshToken });
      expect(afterLogout.status).toBe(401);
    });

    it('updates profile and securely changes password', async () => {
      const reg = await registerUser('Dan', 'dan@mirro.app');
      const token = reg.body.data.accessToken;

      const profileRes = await request(app)
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Dan Updated', avatar: 'https://example.com/dan.png' });
      expect(profileRes.status).toBe(200);
      expect(profileRes.body.data.user.name).toBe('Dan Updated');
      expect(profileRes.body.data.user.avatar).toBe('https://example.com/dan.png');

      const badPw = await request(app)
        .post('/api/users/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPassword: 'Wrong123', newPassword: 'NewPassword456' });
      expect(badPw.status).toBe(400);

      const okPw = await request(app)
        .post('/api/users/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPassword: 'Password123', newPassword: 'NewPassword456' });
      expect(okPw.status).toBe(200);

      const loginNew = await request(app)
        .post('/api/auth/login')
        .send({ email: 'dan@mirro.app', password: 'NewPassword456' });
      expect(loginNew.status).toBe(200);
    });
  });

  describe('Workspaces, RBAC & Invitations', () => {
    it('creates workspace, enforces unauthorized access, and validates all role permissions', async () => {
      const ownerReg = await registerUser('Owner User', 'owner@mirro.app');
      const editorReg = await registerUser('Editor User', 'editor@mirro.app');
      const commenterReg = await registerUser('Commenter User', 'commenter@mirro.app');
      const viewerReg = await registerUser('Viewer User', 'viewer@mirro.app');
      const outsiderReg = await registerUser('Outsider User', 'outsider@mirro.app');

      const ownerToken = ownerReg.body.data.accessToken;
      const editorToken = editorReg.body.data.accessToken;
      const commenterToken = commenterReg.body.data.accessToken;
      const viewerToken = viewerReg.body.data.accessToken;
      const outsiderToken = outsiderReg.body.data.accessToken;

      // Create workspace
      const createRes = await request(app)
        .post('/api/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Design System', description: 'Core UI boards' });
      expect(createRes.status).toBe(201);
      const workspaceId = createRes.body.data.workspace.id;
      expect(createRes.body.data.workspace.myRole).toBe('OWNER');

      // Outsider cannot view workspace
      const outsiderGet = await request(app)
        .get(`/api/workspaces/${workspaceId}`)
        .set('Authorization', `Bearer ${outsiderToken}`);
      expect(outsiderGet.status).toBe(403);

      // Owner invites Editor, Commenter, Viewer
      const inviteEditor = await request(app)
        .post(`/api/workspaces/${workspaceId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: 'editor@mirro.app', role: 'EDITOR' });
      expect(inviteEditor.status).toBe(201);

      const inviteCommenter = await request(app)
        .post(`/api/workspaces/${workspaceId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: 'commenter@mirro.app', role: 'COMMENTER' });
      expect(inviteCommenter.status).toBe(201);

      const inviteViewer = await request(app)
        .post(`/api/workspaces/${workspaceId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: 'viewer@mirro.app', role: 'VIEWER' });
      expect(inviteViewer.status).toBe(201);

      // Wrong user cannot accept Editor's invite
      const wrongAccept = await request(app)
        .post(`/api/invitations/${inviteEditor.body.data.invitation.token}/accept`)
        .set('Authorization', `Bearer ${outsiderToken}`);
      expect(wrongAccept.status).toBe(403);

      // Target users accept their invitations
      const acceptEditor = await request(app)
        .post(`/api/invitations/${inviteEditor.body.data.invitation.token}/accept`)
        .set('Authorization', `Bearer ${editorToken}`);
      expect(acceptEditor.status).toBe(200);
      expect(acceptEditor.body.data.membership.role).toBe('EDITOR');

      const acceptCommenter = await request(app)
        .post(`/api/invitations/${inviteCommenter.body.data.invitation.token}/accept`)
        .set('Authorization', `Bearer ${commenterToken}`);
      expect(acceptCommenter.status).toBe(200);
      expect(acceptCommenter.body.data.membership.role).toBe('COMMENTER');

      const acceptViewer = await request(app)
        .post(`/api/invitations/${inviteViewer.body.data.invitation.token}/accept`)
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(acceptViewer.status).toBe(200);
      expect(acceptViewer.body.data.membership.role).toBe('VIEWER');

      // Re-accepting used invitation fails
      const reAccept = await request(app)
        .post(`/api/invitations/${inviteViewer.body.data.invitation.token}/accept`)
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(reAccept.status).toBe(400);

      // All members can view workspace & permissions match their roles
      const viewerGet = await request(app)
        .get(`/api/workspaces/${workspaceId}`)
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(viewerGet.status).toBe(200);
      expect(viewerGet.body.data.workspace.myRole).toBe('VIEWER');
      expect(viewerGet.body.data.workspace.permissions.canEditBoards).toBe(false);
      expect(viewerGet.body.data.workspace.permissions.canComment).toBe(false);

      const commenterGet = await request(app)
        .get(`/api/workspaces/${workspaceId}`)
        .set('Authorization', `Bearer ${commenterToken}`);
      expect(commenterGet.body.data.workspace.permissions.canComment).toBe(true);
      expect(commenterGet.body.data.workspace.permissions.canEditBoards).toBe(false);

      const editorGet = await request(app)
        .get(`/api/workspaces/${workspaceId}`)
        .set('Authorization', `Bearer ${editorToken}`);
      expect(editorGet.body.data.workspace.permissions.canEditBoards).toBe(true);
      expect(editorGet.body.data.workspace.permissions.canManageMembers).toBe(false);

      // Non-owners cannot update workspace, invite members, or delete workspace
      for (const tok of [editorToken, commenterToken, viewerToken]) {
        const patchRes = await request(app)
          .patch(`/api/workspaces/${workspaceId}`)
          .set('Authorization', `Bearer ${tok}`)
          .send({ name: 'Hacked' });
        expect(patchRes.status).toBe(403);

        const invRes = await request(app)
          .post(`/api/workspaces/${workspaceId}/invitations`)
          .set('Authorization', `Bearer ${tok}`)
          .send({ email: 'new@mirro.app', role: 'VIEWER' });
        expect(invRes.status).toBe(403);

        const delRes = await request(app)
          .delete(`/api/workspaces/${workspaceId}`)
          .set('Authorization', `Bearer ${tok}`);
        expect(delRes.status).toBe(403);
      }

      // Owner can update workspace
      const ownerPatch = await request(app)
        .patch(`/api/workspaces/${workspaceId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Design System v2' });
      expect(ownerPatch.status).toBe(200);
      expect(ownerPatch.body.data.workspace.name).toBe('Design System v2');

      // Owner can delete workspace
      const ownerDel = await request(app)
        .delete(`/api/workspaces/${workspaceId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(ownerDel.status).toBe(200);
    });

    it('rejects expired and invalid invitations', async () => {
      const ownerReg = await registerUser('Owner', 'inv-owner@mirro.app');
      const targetReg = await registerUser('Target', 'inv-target@mirro.app');
      const ownerToken = ownerReg.body.data.accessToken;
      const targetToken = targetReg.body.data.accessToken;

      const wsRes = await request(app)
        .post('/api/workspaces')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Expired Test WS' });
      const workspaceId = wsRes.body.data.workspace.id;

      const invRes = await request(app)
        .post(`/api/workspaces/${workspaceId}/invitations`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: 'inv-target@mirro.app', role: 'EDITOR' });
      const invToken = invRes.body.data.invitation.token;

      // Force expiration in DB
      await prisma.workspaceInvitation.update({
        where: { token: invToken },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      const expiredRes = await request(app)
        .post(`/api/invitations/${invToken}/accept`)
        .set('Authorization', `Bearer ${targetToken}`);
      expect(expiredRes.status).toBe(410);

      const invalidRes = await request(app)
        .post('/api/invitations/nonexistent-token-123/accept')
        .set('Authorization', `Bearer ${targetToken}`);
      expect(invalidRes.status).toBe(404);
    });
  });
});
