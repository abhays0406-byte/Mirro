import {
  ArrowRight,
  FolderKanban,
  Loader2,
  MailCheck,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreateWorkspaceModal } from '../components/CreateWorkspaceModal';
import { Navbar } from '../components/Navbar';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import type { Role, Workspace, WorkspaceInvitation } from '../types';

export function DashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [invitations, setInvitations] = useState<WorkspaceInvitation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | Role>('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [acceptingToken, setAcceptingToken] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [wsRes, invRes] = await Promise.all([
        api.workspaces.list(),
        api.invitations.my(),
      ]);
      setWorkspaces(wsRes.workspaces);
      setInvitations(invRes.invitations);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load workspaces');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAcceptInvite = async (token: string) => {
    setAcceptingToken(token);
    try {
      const res = await api.invitations.accept(token);
      showToast(`Joined "${res.workspace.name}"!`, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to accept invitation', 'error');
    } finally {
      setAcceptingToken(null);
    }
  };

  const filteredWorkspaces = useMemo(() => {
    return workspaces.filter((ws) => {
      const matchesSearch =
        ws.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (ws.description || '').toLowerCase().includes(searchQuery.toLowerCase());
      const matchesRole = roleFilter === 'ALL' || ws.myRole === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [workspaces, searchQuery, roleFilter]);

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Welcome back, {user?.name?.split(' ')[0]}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Select a workspace to collaborate or create a new one for your team.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 transition-colors"
          >
            <Plus className="h-4 w-4" />
            New Workspace
          </button>
        </div>

        {/* Pending Invitations Banner */}
        {invitations.length > 0 && (
          <div className="mt-6 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 sm:p-5">
            <div className="flex items-center gap-2 text-indigo-900 font-semibold text-sm mb-3">
              <MailCheck className="h-4 w-4 text-indigo-600" />
              Pending Workspace Invitations ({invitations.length})
            </div>
            <div className="space-y-2.5">
              {invitations.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-white px-4 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-900 text-sm">
                        {inv.workspace?.name}
                      </span>
                      <RoleBadge role={inv.role} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Invited by {inv.invitedBy.name} · Expires{' '}
                      {new Date(inv.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={acceptingToken === inv.token}
                    onClick={() => handleAcceptInvite(inv.token)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors shrink-0"
                  >
                    {acceptingToken === inv.token && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    Accept & Join
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search workspaces..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
            {(['ALL', 'OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'] as const).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setRoleFilter(role)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  roleFilter === role
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                {role === 'ALL' ? 'All Roles' : role.charAt(0) + role.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        {isLoading ? (
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-44 rounded-2xl border border-slate-200 bg-white p-6 animate-pulse"
              >
                <div className="h-5 w-2/3 rounded bg-slate-200" />
                <div className="mt-3 h-4 w-full rounded bg-slate-100" />
                <div className="mt-2 h-4 w-4/5 rounded bg-slate-100" />
                <div className="mt-8 h-6 w-24 rounded-full bg-slate-100" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="mt-8 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
            <p className="text-sm font-medium text-rose-800">{error}</p>
            <button
              type="button"
              onClick={() => void loadData()}
              className="mt-3 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Retry
            </button>
          </div>
        ) : filteredWorkspaces.length === 0 ? (
          <div className="mt-12 rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <FolderKanban className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900">
              {workspaces.length === 0 ? 'No workspaces yet' : 'No matching workspaces'}
            </h3>
            <p className="mt-1.5 text-sm text-slate-500 max-w-sm mx-auto">
              {workspaces.length === 0
                ? 'Create your first workspace to start building whiteboards and inviting collaborators.'
                : 'Try adjusting your search query or role filter.'}
            </p>
            {workspaces.length === 0 && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors"
              >
                <Plus className="h-4 w-4" />
                Create Your First Workspace
              </button>
            )}
          </div>
        ) : (
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredWorkspaces.map((ws) => (
              <Link
                key={ws.id}
                to={`/workspaces/${ws.id}`}
                className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs hover:border-indigo-300 hover:shadow-md transition-all"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-base font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors line-clamp-1">
                      {ws.name}
                    </h2>
                    <RoleBadge role={ws.myRole} />
                  </div>
                  <p className="mt-2 text-sm text-slate-500 line-clamp-2 min-h-[40px]">
                    {ws.description || 'No description provided.'}
                  </p>
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-slate-400" />
                    {ws.memberCount} {ws.memberCount === 1 ? 'member' : 'members'}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-indigo-600 opacity-0 group-hover:opacity-100 transition-opacity">
                    Open
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>

      <CreateWorkspaceModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(ws) => setWorkspaces((prev) => [ws, ...prev])}
      />
    </div>
  );
}
