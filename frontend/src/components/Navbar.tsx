import { ChevronDown, KeyRound, LayoutGrid, LogOut, User as UserIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Avatar } from './Avatar';
import { NotificationCenter } from './NotificationCenter';
import { ProfileModal } from './ProfileModal';

export function Navbar() {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileModal, setProfileModal] = useState<{
    open: boolean;
    tab: 'profile' | 'password';
  }>({ open: false, tab: 'profile' });
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    showToast('Signed out of MIRRO', 'info');
    navigate('/login');
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6">
            <Link to="/dashboard" className="flex items-center gap-2.5 group">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs group-hover:bg-indigo-700 transition-colors">
                <LayoutGrid className="h-5 w-5" />
              </div>
              <span className="text-lg font-bold tracking-tight text-slate-900">MIRRO</span>
            </Link>
            <nav className="hidden sm:flex items-center gap-1">
              <Link
                to="/dashboard"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
              >
                Workspaces
              </Link>
            </nav>
          </div>

          {user && (
            <div className="flex items-center gap-3">
              <NotificationCenter />
              <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="flex items-center gap-2.5 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-3 hover:border-slate-300 hover:bg-slate-50 transition-all"
              >
                <Avatar name={user.name} avatar={user.avatar} size="sm" />
                <span className="hidden sm:block text-sm font-medium text-slate-700 max-w-[140px] truncate">
                  {user.name}
                </span>
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                  <div className="border-b border-slate-100 px-3 py-2.5">
                    <p className="text-sm font-semibold text-slate-900 truncate">{user.name}</p>
                    <p className="text-xs text-slate-500 truncate">{user.email}</p>
                  </div>

                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setProfileModal({ open: true, tab: 'profile' });
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <UserIcon className="h-4 w-4 text-slate-400" />
                      Edit Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setProfileModal({ open: true, tab: 'password' });
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <KeyRound className="h-4 w-4 text-slate-400" />
                      Change Password
                    </button>
                  </div>

                  <div className="border-t border-slate-100 pt-1">
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 transition-colors"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
            </div>
          )}
        </div>
      </header>

      <ProfileModal
        isOpen={profileModal.open}
        initialTab={profileModal.tab}
        onClose={() => setProfileModal((prev) => ({ ...prev, open: false }))}
      />
    </>
  );
}
