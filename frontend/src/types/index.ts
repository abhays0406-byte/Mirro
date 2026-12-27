export type Role = 'OWNER' | 'EDITOR' | 'COMMENTER' | 'VIEWER';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

export interface User {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspacePermissions {
  canViewWorkspace: boolean;
  canEditBoards: boolean;
  canComment: boolean;
  canManageWorkspace: boolean;
  canManageMembers: boolean;
  canInviteMembers: boolean;
  canDeleteWorkspace: boolean;
}

export interface WorkspaceMember {
  id: string;
  workspaceId: string;
  userId: string;
  role: Role;
  joinedAt: string;
  user: User;
}

export interface Workspace {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  owner?: User;
  createdAt: string;
  updatedAt: string;
  myRole: Role;
  permissions: WorkspacePermissions;
  memberCount: number;
  members?: WorkspaceMember[];
}

export interface WorkspaceInvitation {
  id: string;
  workspaceId: string;
  email: string;
  role: Role;
  token: string;
  status: InvitationStatus;
  expiresAt: string;
  acceptedAt?: string | null;
  createdAt: string;
  inviteUrl?: string;
  workspace?: {
    id: string;
    name: string;
    description?: string | null;
  };
  invitedBy: {
    id: string;
    name: string;
    email?: string;
    avatar: string | null;
  };
}
