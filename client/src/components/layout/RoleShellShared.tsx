import React, { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Activity, LogOut, Moon, Sun, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import NotificationBell from '@/components/NotificationBell';
import ActivityAndFocusDrawer from './ActivityAndFocusDrawer';
import type { AppRole } from '@/hooks/useRoleTheme';
import { roleLabels } from '@/hooks/useRoleTheme';

export interface ShellUser {
  id?: string;
  name?: string;
  fullName?: string;
  avatar?: string | null;
  role?: AppRole;
}

interface ShellRootProps {
  role: AppRole;
  style: CSSProperties;
  className: string;
  activityFeedOpen: boolean;
  onCloseActivity: () => void;
  children: ReactNode;
}

export const ShellRoot: React.FC<ShellRootProps> = ({
  role,
  style,
  className,
  activityFeedOpen,
  onCloseActivity,
  children,
}) => (
  <div data-role={role} style={style} className={className}>
    {children}
    <ActivityAndFocusDrawer isOpen={activityFeedOpen} onClose={onCloseActivity} />
  </div>
);

interface ShellActionsProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  activityFeedOpen: boolean;
  onToggleActivity: () => void;
}

export const ShellActions: React.FC<ShellActionsProps> = ({
  theme,
  onToggleTheme,
  activityFeedOpen,
  onToggleActivity,
}) => (
  <div className="flex shrink-0 items-center gap-1 sm:gap-2">
    <button
      type="button"
      onClick={onToggleTheme}
      className="rounded-xl p-2.5 text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
      aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
      title={theme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
    >
      {theme === 'dark' ? <Sun className="h-5 w-5 text-amber-400" /> : <Moon className="h-5 w-5" />}
    </button>
    <NotificationBell />
    <button
      type="button"
      onClick={onToggleActivity}
      className={`rounded-xl p-2.5 transition ${activityFeedOpen ? 'role-accent-bg-soft role-accent-text' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
      aria-label="Mở luồng hoạt động trực tiếp"
      title="Hoạt động trực tiếp"
    >
      <Activity className="h-5 w-5" />
    </button>
  </div>
);

interface ShellUserMenuProps {
  user?: ShellUser | null;
  onLogout: () => void;
  compact?: boolean;
}

export const ShellUserMenu: React.FC<ShellUserMenuProps> = ({ user, onLogout, compact = false }) => {
  const [isOpen, setIsOpen] = useState(false);
  const name = user?.fullName || user?.name || 'Tài khoản';
  const initials = name.trim().charAt(0).toUpperCase() || 'U';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        className="flex min-w-0 items-center gap-2 rounded-2xl p-1.5 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
        aria-expanded={isOpen}
        aria-label="Mở menu tài khoản"
      >
        {user?.avatar ? (
          <img src={user.avatar} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="role-accent-gradient flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white">
            {initials}
          </span>
        )}
        {!compact && (
          <span className="hidden min-w-0 sm:block">
            <span className="block max-w-32 truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{name}</span>
            <span className="block text-[10px] text-slate-500 dark:text-slate-400">{roleLabels[user?.role ?? 'EMPLOYEE']}</span>
          </span>
        )}
      </button>
      {isOpen && (
        <>
          <button type="button" className="fixed inset-0 z-30 cursor-default" aria-label="Đóng menu tài khoản" onClick={() => setIsOpen(false)} />
          <div className="absolute right-0 z-40 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{name}</p>
              <p className="mt-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">{roleLabels[user?.role ?? 'EMPLOYEE']}</p>
            </div>
            <Link to="/ai-assistant" onClick={() => setIsOpen(false)} className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800">
              <UserRound className="h-4 w-4 role-accent-text" />
              AI Assistant
            </Link>
            <Link to="/profile" onClick={() => setIsOpen(false)} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800">
              <UserRound className="h-4 w-4 text-slate-400" />
              Hồ sơ cá nhân
            </Link>
            <button type="button" onClick={onLogout} className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/30">
              <LogOut className="h-4 w-4" />
              Đăng xuất
            </button>
          </div>
        </>
      )}
    </div>
  );
};
