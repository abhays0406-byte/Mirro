import { AlertTriangle, CheckCircle2, LayoutGrid, Loader2, LogIn } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import type { WorkspaceInvitation } from '../types';

export function InvitationAcceptPage() {
  const { token } = useParams<{ token: string }>();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [invitation, setInvitation] = useState<WorkspaceInvitation | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isAccepting, setIsAccepting] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;

    (async () => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await api.invitations.preview(token);
        if (active) setInvitation(res.invitation);
      } catch (err) {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Invitation not found');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [token]);

  const handleAccept = async () => {
    if (!token) return;
    setIsAccepting(true);
    setError(null);
    try {
      const res = await api.invitations.accept(token);
      showToast(`Joined "${res.workspace.name}" successfully!`, 'success');
      navigate(`/workspaces/${res.workspace.id}`, { replace: true });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to accept invitation';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setIsAccepting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas-dots flex flex-col justify-center px-4 py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mb-6">
        <Link to="/" className="inline-flex items-center gap-2.5 justify-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md">
            <LayoutGrid className="h-6 w-6" />
          </div>
          <span className="text-2xl font-bold tracking-tight text-slate-900">MIRRO</span>
        </Link>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xl shadow-slate-200/50">
          {isLoading || authLoading ? (
            <div className="flex flex-col items-center py-8 gap-3">
              <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
              <p className="text-sm text-slate-500">Verifying invitation...</p>
            </div>
          ) : error && !invitation ? (
            <div className="text-center py-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <h1 className="mt-4 text-lg font-semibold text-slate-900">Invalid Invitation</h1>
              <p className="mt-2 text-sm text-slate-500">{error}</p>
              <Link
                to="/dashboard"
                className="mt-6 inline-flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Go to Dashboard
              </Link>
            </div>
          ) : invitation ? (
            <div>
              <div className="text-center">
                <span className="inline-flex items-center rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                  Workspace Invitation
                </span>
                <h1 className="mt-4 text-xl font-bold text-slate-900">
                  Join {invitation.workspace?.name}
                </h1>
                {invitation.workspace?.description && (
                  <p className="mt-1.5 text-sm text-slate-500">
                    {invitation.workspace.description}
                  </p>
                )}
              </div>

              <div className="mt-6 rounded-xl border border-slate-100 bg-slate-50 p-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Invited by</span>
                  <span className="font-medium text-slate-900">{invitation.invitedBy.name}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Assigned role</span>
                  <RoleBadge role={invitation.role} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Invited email</span>
                  <span className="font-medium text-slate-900">{invitation.email}</span>
                </div>
              </div>

              {invitation.status !== 'PENDING' ? (
                <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-800">
                  This invitation is <strong>{invitation.status.toLowerCase()}</strong> and can no
                  longer be accepted.
                </div>
              ) : !isAuthenticated ? (
                <div className="mt-6 space-y-3">
                  <p className="text-xs text-center text-slate-500">
                    Sign in or create an account with <strong>{invitation.email}</strong> to accept.
                  </p>
                  <Link
                    to="/login"
                    state={{ from: location }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                  >
                    <LogIn className="h-4 w-4" />
                    Sign In to Accept
                  </Link>
                  <Link
                    to="/register"
                    state={{ from: location }}
                    className="flex w-full items-center justify-center rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Create Account
                  </Link>
                </div>
              ) : (
                <div className="mt-6 space-y-3">
                  {error && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                      {error}
                    </div>
                  )}
                  {user?.email.toLowerCase() !== invitation.email.toLowerCase() && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                      You are signed in as <strong>{user?.email}</strong>, but this invite was sent
                      to <strong>{invitation.email}</strong>.
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={isAccepting}
                    onClick={handleAccept}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {isAccepting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Accept Invitation
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
