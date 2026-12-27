import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  LayoutGrid,
  Loader2,
  MailPlus,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  UserMinus,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { Navbar } from '../components/Navbar';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import type { Role, Workspace, WorkspaceInvitation } from '../types';
import type { Board } from '../types/board';

type TabKey = 'overview' | 'members' | 'settings';

export function WorkspaceDetailPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [boards, setBoards] = useState<Board[]>([]);
  const [invitations, setInvitations] = useState<WorkspaceInvitation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  // Board creation & rename
  const [createBoardOpen, setCreateBoardOpen] = useState(false);
  const [newBoardTitle, setNewBoardTitle] = useState('');
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [renamingBoardId, setRenamingBoardId] = useState<string | null>(null);
  const [renameBoardValue, setRenameBoardValue] = useState('');

  // Settings form
  const [wsName, setWsName] = useState('');
  const [wsDescription, setWsDescription] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Delete confirmation
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deletingWs, setDeletingWs] = useState(false);

  // Invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('EDITOR');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!workspaceId) return;
    setIsLoading(true);
    setError(null);
    try {
      const [{ workspace: ws }, boardsRes] = await Promise.all([
        api.workspaces.get(workspaceId),
        api.boards.list(workspaceId),
      ]);
      setWorkspace(ws);
      setBoards(boardsRes.boards);
      setWsName(ws.name);
      setWsDescription(ws.description || '');

      if (ws.permissions.canInviteMembers) {
        const invRes = await api.workspaces.listInvitations(workspaceId);
        setInvitations(invRes.invitations);
      } else {
        setInvitations([]);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load workspace');
    } finally {
      setIsLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleCreateBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId || !newBoardTitle.trim()) return;
    setCreatingBoard(true);
    try {
      const { board } = await api.boards.create(workspaceId, { title: newBoardTitle.trim() });
      setBoards((prev) => [board, ...prev]);
      setNewBoardTitle('');
      setCreateBoardOpen(false);
      showToast(`Board "${board.title}" created`, 'success');
      navigate(`/boards/${board.id}`);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to create board', 'error');
    } finally {
      setCreatingBoard(false);
    }
  };

  const handleRenameBoard = async (boardId: string) => {
    const trimmed = renameBoardValue.trim();
    setRenamingBoardId(null);
    if (!trimmed) return;
    try {
      const { board: updated } = await api.boards.update(boardId, { title: trimmed });
      setBoards((prev) => prev.map((b) => (b.id === boardId ? { ...b, title: updated.title, updatedAt: updated.updatedAt } : b)));
      showToast('Board renamed', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to rename board', 'error');
    }
  };

  const handleDuplicateBoard = async (boardId: string) => {
    try {
      const { board } = await api.boards.duplicate(boardId);
      setBoards((prev) => [board, ...prev]);
      showToast(`Duplicated "${board.title}"`, 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to duplicate board', 'error');
    }
  };

  const handleDeleteBoard = async (boardId: string, title: string) => {
    try {
      await api.boards.delete(boardId);
      setBoards((prev) => prev.filter((b) => b.id !== boardId));
      showToast(`Deleted "${title}"`, 'info');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to delete board', 'error');
    }
  };

  const handleUpdateSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId) return;
    setSavingSettings(true);
    try {
      const { workspace: updated } = await api.workspaces.update(workspaceId, {
        name: wsName.trim(),
        description: wsDescription.trim() || null,
      });
      setWorkspace((prev) => (prev ? { ...prev, ...updated } : updated));
      showToast('Workspace settings updated', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to update settings', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (!workspaceId || !workspace) return;
    if (deleteConfirm !== workspace.name) return;
    setDeletingWs(true);
    try {
      await api.workspaces.delete(workspaceId);
      showToast(`Workspace "${workspace.name}" deleted`, 'info');
      navigate('/dashboard', { replace: true });
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to delete workspace', 'error');
      setDeletingWs(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId) return;
    setSendingInvite(true);
    try {
      const { invitation } = await api.workspaces.createInvitation(workspaceId, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setInvitations((prev) => [invitation, ...prev]);
      setInviteEmail('');
      showToast(`Invitation sent to ${invitation.email}`, 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to send invitation', 'error');
    } finally {
      setSendingInvite(false);
    }
  };

  const handleRevokeInvitation = async (invitationId: string) => {
    if (!workspaceId) return;
    try {
      await api.workspaces.revokeInvitation(workspaceId, invitationId);
      setInvitations((prev) =>
        prev.map((inv) => (inv.id === invitationId ? { ...inv, status: 'REVOKED' } : inv))
      );
      showToast('Invitation revoked', 'info');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to revoke invitation', 'error');
    }
  };

  const handleCopyInviteLink = async (token: string) => {
    const url = `${window.location.origin}/invitations/${token}`;
    await navigator.clipboard.writeText(url);
    setCopiedToken(token);
    showToast('Invite link copied to clipboard', 'success');
    setTimeout(() => setCopiedToken(null), 2000);
  };

  const handleRoleChange = async (memberId: string, role: Role) => {
    if (!workspaceId) return;
    try {
      const { member } = await api.workspaces.updateMemberRole(workspaceId, memberId, role);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members?.map((m) => (m.id === memberId ? member : m)),
            }
          : prev
      );
      showToast(`Updated ${member.user.name}'s role to ${role}`, 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to update role', 'error');
    }
  };

  const handleRemoveMember = async (memberId: string, memberName: string, isSelf: boolean) => {
    if (!workspaceId) return;
    try {
      await api.workspaces.removeMember(workspaceId, memberId);
      if (isSelf) {
        showToast('You left the workspace', 'info');
        navigate('/dashboard', { replace: true });
      } else {
        setWorkspace((prev) =>
          prev
            ? {
                ...prev,
                memberCount: prev.memberCount - 1,
                members: prev.members?.filter((m) => m.id !== memberId),
              }
            : prev
        );
        showToast(`Removed ${memberName} from workspace`, 'info');
      }
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to remove member', 'error');
    }
  };

  const handleTransferOwnership = async (newOwnerId: string, newOwnerName: string) => {
    if (!workspaceId) return;
    try {
      await api.workspaces.transferOwnership(workspaceId, newOwnerId);
      showToast(`Ownership transferred to ${newOwnerName}`, 'success');
      await loadWorkspace();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Failed to transfer ownership',
        'error'
      );
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Workspaces
        </Link>

        {isLoading ? (
          <div className="mt-8 flex items-center justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
          </div>
        ) : error || !workspace ? (
          <div className="mt-8 rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
            <p className="text-sm font-medium text-rose-800">{error || 'Workspace not found'}</p>
            <Link
              to="/dashboard"
              className="mt-4 inline-flex items-center rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Return to Dashboard
            </Link>
          </div>
        ) : (
          <>
            {/* Workspace Header */}
            <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-3 flex-wrap">
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    {workspace.name}
                  </h1>
                  <RoleBadge role={workspace.myRole} />
                </div>
                <p className="mt-1 text-sm text-slate-500">
                  {workspace.description || 'Collaborative whiteboard workspace'}
                </p>
              </div>
              <div className="text-xs text-slate-500">
                {workspace.memberCount} {workspace.memberCount === 1 ? 'member' : 'members'} ·
                Created {new Date(workspace.createdAt).toLocaleDateString()}
              </div>
            </div>

            {/* Tabs */}
            <div className="mt-6 flex border-b border-slate-200 gap-6 overflow-x-auto">
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className={`inline-flex items-center gap-2 border-b-2 py-3 text-sm font-medium whitespace-nowrap transition-colors ${
                  activeTab === 'overview'
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Sparkles className="h-4 w-4" />
                Overview & Boards
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('members')}
                className={`inline-flex items-center gap-2 border-b-2 py-3 text-sm font-medium whitespace-nowrap transition-colors ${
                  activeTab === 'members'
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Users className="h-4 w-4" />
                Members & Invitations
              </button>
              {workspace.permissions.canManageWorkspace && (
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className={`inline-flex items-center gap-2 border-b-2 py-3 text-sm font-medium whitespace-nowrap transition-colors ${
                    activeTab === 'settings'
                      ? 'border-indigo-600 text-indigo-600'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Settings className="h-4 w-4" />
                  Settings
                </button>
              )}
            </div>

            {/* Tab Content */}
            {activeTab === 'overview' && (
              <div className="mt-6 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">
                      Whiteboards ({boards.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Click any board to open the infinite canvas editor.
                    </p>
                  </div>
                  {workspace.permissions.canEditBoards && (
                    <button
                      type="button"
                      onClick={() => setCreateBoardOpen(true)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 transition-colors"
                    >
                      <Plus className="h-4 w-4" />
                      New Board
                    </button>
                  )}
                </div>

                {createBoardOpen && (
                  <form
                    onSubmit={handleCreateBoard}
                    className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center"
                  >
                    <input
                      autoFocus
                      type="text"
                      value={newBoardTitle}
                      onChange={(e) => setNewBoardTitle(e.target.value)}
                      placeholder="Enter board title (e.g. Sprint Architecture)"
                      className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      required
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCreateBoardOpen(false);
                          setNewBoardTitle('');
                        }}
                        className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={creatingBoard}
                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                      >
                        {creatingBoard && <Loader2 className="h-4 w-4 animate-spin" />}
                        Create & Open
                      </button>
                    </div>
                  </form>
                )}

                {boards.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                      <LayoutGrid className="h-6 w-6" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-slate-900">No boards yet</h3>
                    <p className="mt-1.5 text-sm text-slate-500 max-w-sm mx-auto">
                      {workspace.permissions.canEditBoards
                        ? 'Create your first whiteboard to start sketching ideas, diagrams, and sticky notes.'
                        : 'No boards have been created in this workspace yet.'}
                    </p>
                    {workspace.permissions.canEditBoards && (
                      <button
                        type="button"
                        onClick={() => setCreateBoardOpen(true)}
                        className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors"
                      >
                        <Plus className="h-4 w-4" />
                        Create First Board
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                    {boards.map((board) => {
                      const previews = board.previewObjects || [];
                      return (
                        <div
                          key={board.id}
                          className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs hover:border-indigo-300 hover:shadow-md transition-all"
                        >
                          {/* Mini SVG Thumbnail Preview */}
                          <Link
                            to={`/boards/${board.id}`}
                            className="relative h-40 bg-canvas-dots border-b border-slate-100 flex items-center justify-center overflow-hidden p-3"
                          >
                            {previews.length === 0 ? (
                              <span className="text-xs font-medium text-slate-400">
                                Empty canvas
                              </span>
                            ) : (
                              <svg viewBox="0 0 400 220" className="h-full w-full">
                                {previews.slice(0, 15).map((obj, idx) => (
                                  <rect
                                    key={obj.id || idx}
                                    x={Math.max(10, Math.min(320, (obj.x % 300) + 40))}
                                    y={Math.max(10, Math.min(160, (obj.y % 150) + 30))}
                                    width={Math.max(18, Math.min(80, obj.w / 4))}
                                    height={Math.max(14, Math.min(60, obj.h / 4))}
                                    rx={obj.type === 'ellipse' ? 24 : 4}
                                    fill={obj.style?.fill || '#FEF08A'}
                                    stroke={obj.style?.stroke || '#94A3B8'}
                                    strokeWidth={1.5}
                                  />
                                ))}
                              </svg>
                            )}
                            <span className="absolute right-2.5 top-2.5 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-slate-600 shadow-xs">
                              {board.objectCount ?? previews.length} items
                            </span>
                          </Link>

                          <div className="p-4 flex flex-col justify-between flex-1 gap-3">
                            <div>
                              {renamingBoardId === board.id ? (
                                <input
                                  autoFocus
                                  value={renameBoardValue}
                                  onChange={(e) => setRenameBoardValue(e.target.value)}
                                  onBlur={() => void handleRenameBoard(board.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') void handleRenameBoard(board.id);
                                    if (e.key === 'Escape') setRenamingBoardId(null);
                                  }}
                                  className="w-full rounded-lg border border-indigo-300 px-2.5 py-1 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                              ) : (
                                <Link
                                  to={`/boards/${board.id}`}
                                  className="block text-base font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors truncate"
                                >
                                  {board.title}
                                </Link>
                              )}
                              <p className="mt-1 text-xs text-slate-500 truncate">
                                By {board.createdBy.name} · Updated{' '}
                                {new Date(board.updatedAt).toLocaleDateString()}
                              </p>
                            </div>

                            {workspace.permissions.canEditBoards && (
                              <div className="flex items-center justify-end gap-1 border-t border-slate-100 pt-2.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingBoardId(board.id);
                                    setRenameBoardValue(board.title);
                                  }}
                                  title="Rename board"
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDuplicateBoard(board.id)}
                                  title="Duplicate board"
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteBoard(board.id, board.title)}
                                  title="Delete board"
                                  className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 transition-colors"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'members' && (
              <div className="mt-6 space-y-8">
                {/* Invite Form (OWNER only) */}
                {workspace.permissions.canInviteMembers && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-6">
                    <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <MailPlus className="h-5 w-5 text-indigo-600" />
                      Invite Member
                    </div>
                    <p className="mt-1 text-sm text-slate-500">
                      Send an invitation link with a specific workspace role.
                    </p>

                    <form
                      onSubmit={handleInvite}
                      className="mt-4 flex flex-col sm:flex-row gap-3"
                    >
                      <input
                        type="email"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="colleague@company.com"
                        className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        required
                      />
                      <select
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value as Role)}
                        className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      >
                        <option value="EDITOR">Editor</option>
                        <option value="COMMENTER">Commenter</option>
                        <option value="VIEWER">Viewer</option>
                        <option value="OWNER">Owner</option>
                      </select>
                      <button
                        type="submit"
                        disabled={sendingInvite}
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors"
                      >
                        {sendingInvite && <Loader2 className="h-4 w-4 animate-spin" />}
                        Send Invite
                      </button>
                    </form>
                  </div>
                )}

                {/* Members List */}
                <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                  <div className="border-b border-slate-100 px-6 py-4 flex items-center justify-between">
                    <h2 className="text-base font-semibold text-slate-900">
                      Workspace Members ({workspace.members?.length || 0})
                    </h2>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {workspace.members?.map((member) => {
                      const isSelf = member.userId === user?.id;
                      const isOwner = member.userId === workspace.ownerId;
                      return (
                        <div
                          key={member.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-4"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <Avatar name={member.user.name} avatar={member.user.avatar} />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-semibold text-slate-900 truncate">
                                  {member.user.name}
                                </p>
                                {isSelf && (
                                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                                    You
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 truncate">{member.user.email}</p>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 flex-wrap">
                            {workspace.permissions.canManageMembers ? (
                              <select
                                value={member.role}
                                onChange={(e) =>
                                  handleRoleChange(member.id, e.target.value as Role)
                                }
                                aria-label={`Role for ${member.user.name}`}
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                              >
                                <option value="OWNER">Owner</option>
                                <option value="EDITOR">Editor</option>
                                <option value="COMMENTER">Commenter</option>
                                <option value="VIEWER">Viewer</option>
                              </select>
                            ) : (
                              <RoleBadge role={member.role} />
                            )}

                            {workspace.permissions.canManageMembers && !isOwner && !isSelf && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleTransferOwnership(member.userId, member.user.name)
                                }
                                title="Transfer workspace ownership"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 transition-colors"
                              >
                                <Crown className="h-3.5 w-3.5" />
                                Make Owner
                              </button>
                            )}

                            {(workspace.permissions.canManageMembers || isSelf) && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleRemoveMember(member.id, member.user.name, isSelf)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition-colors"
                              >
                                <UserMinus className="h-3.5 w-3.5" />
                                {isSelf ? 'Leave' : 'Remove'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Invitations List (OWNER only) */}
                {workspace.permissions.canInviteMembers && (
                  <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                    <div className="border-b border-slate-100 px-6 py-4">
                      <h2 className="text-base font-semibold text-slate-900">
                        Invitations ({invitations.length})
                      </h2>
                    </div>

                    {invitations.length === 0 ? (
                      <div className="px-6 py-8 text-center text-sm text-slate-500">
                        No invitations sent yet.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {invitations.map((inv) => (
                          <div
                            key={inv.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4"
                          >
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-slate-900">
                                  {inv.email}
                                </span>
                                <RoleBadge role={inv.role} />
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                    inv.status === 'PENDING'
                                      ? 'bg-indigo-50 text-indigo-700'
                                      : inv.status === 'ACCEPTED'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {inv.status}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5">
                                Invited by {inv.invitedBy.name} · Expires{' '}
                                {new Date(inv.expiresAt).toLocaleDateString()}
                              </p>
                            </div>

                            {inv.status === 'PENDING' && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleCopyInviteLink(inv.token)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                                >
                                  {copiedToken === inv.token ? (
                                    <>
                                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                                      Copied
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3.5 w-3.5" />
                                      Copy Link
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRevokeInvitation(inv.id)}
                                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition-colors"
                                >
                                  Revoke
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'settings' && workspace.permissions.canManageWorkspace && (
              <div className="mt-6 max-w-2xl space-y-6">
                <form
                  onSubmit={handleUpdateSettings}
                  className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <h2 className="text-base font-semibold text-slate-900">General Settings</h2>

                  <div>
                    <label
                      htmlFor="settings-name"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Workspace name
                    </label>
                    <input
                      id="settings-name"
                      type="text"
                      value={wsName}
                      onChange={(e) => setWsName(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      required
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="settings-desc"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Description
                    </label>
                    <textarea
                      id="settings-desc"
                      rows={3}
                      value={wsDescription}
                      onChange={(e) => setWsDescription(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 resize-none"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {savingSettings && <Loader2 className="h-4 w-4 animate-spin" />}
                      Save Settings
                    </button>
                  </div>
                </form>

                {workspace.permissions.canDeleteWorkspace && (
                  <div className="rounded-2xl border border-rose-200 bg-white p-6 space-y-4">
                    <div>
                      <h2 className="text-base font-semibold text-rose-700">Danger Zone</h2>
                      <p className="mt-1 text-sm text-slate-600">
                        Deleting this workspace permanently removes all members and invitations.
                        Type <strong>{workspace.name}</strong> to confirm.
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3">
                      <input
                        type="text"
                        value={deleteConfirm}
                        onChange={(e) => setDeleteConfirm(e.target.value)}
                        placeholder={workspace.name}
                        className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                      />
                      <button
                        type="button"
                        disabled={deleteConfirm !== workspace.name || deletingWs}
                        onClick={handleDeleteWorkspace}
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50 transition-colors"
                      >
                        {deletingWs ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                        Delete Workspace
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
