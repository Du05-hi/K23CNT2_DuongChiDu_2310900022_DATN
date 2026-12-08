import React, { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Bot, CalendarDays, ClipboardCheck, FolderKanban, LayoutDashboard, Menu, Target, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { NavLink } from 'react-router-dom';
import { apiClient, unwrap } from '@/services/apiClient';
import type { AppRole } from '@/hooks/useRoleTheme';
import { ShellActions, ShellRoot, ShellUserMenu, type ShellUser } from './RoleShellShared';

interface ManagerDashboardMenuData {
  approvalQueue?: unknown[];
}

interface ManagerShellProps {
  children: ReactNode;
  user?: ShellUser | null;
  role: AppRole;
  style: CSSProperties;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onLogout: () => void;
  activityFeedOpen: boolean;
  onToggleActivity: () => void;
  onCloseActivity: () => void;
}

const managerLinks = [
  { label: 'Tổng quan', path: '/manager', icon: LayoutDashboard },
  { label: 'Dự án', path: '/projects', icon: FolderKanban },
  { label: 'Lịch', path: '/calendar', icon: CalendarDays },
  { label: 'KPI & Lương phòng ban', path: '/kpi', icon: Target },
  { label: 'Duyệt đơn', path: '/approvals', icon: ClipboardCheck, approval: true },
  { label: 'AI Assistant', path: '/ai-assistant', icon: Bot },
];

const ManagerShell: React.FC<ManagerShellProps> = ({
  children,
  user,
  role,
  style,
  theme,
  onToggleTheme,
  onLogout,
  activityFeedOpen,
  onToggleActivity,
  onCloseActivity,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const { data: dashboard, isError } = useQuery({
    queryKey: ['role-dashboard'],
    queryFn: async () => {
      const response = await apiClient.get<ManagerDashboardMenuData>('/users/role-dashboard');
      return unwrap<ManagerDashboardMenuData>(response);
    },
  });
  const approvalCount = dashboard?.approvalQueue?.length;

  const links = (mobile = false) => managerLinks.map(({ label, path, icon: Icon, approval }) => (
    <NavLink
      key={path}
      to={path}
      title={label}
      onClick={() => mobile && setMenuOpen(false)}
      className={({ isActive }) => `inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-semibold transition ${
        isActive
          ? 'role-accent-bg-soft role-accent-text'
          : 'text-slate-600 hover:bg-blue-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span>{label}</span>
      {approval && (
        <span className="min-w-5 rounded-full bg-rose-100 px-1.5 py-0.5 text-center text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
          {isError ? '!' : approvalCount ?? '—'}
        </span>
      )}
    </NavLink>
  ));

  return (
    <ShellRoot
      role={role}
      style={style}
      className="role-shell-manager flex h-dvh min-h-screen flex-col overflow-hidden bg-slate-100 text-slate-800 dark:bg-slate-950 dark:text-slate-100"
      activityFeedOpen={activityFeedOpen}
      onCloseActivity={onCloseActivity}
    >
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 px-3 shadow-sm backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/95 sm:px-5">
        <div className="mx-auto flex min-h-16 max-w-[1800px] items-center gap-2">
          <div className="flex shrink-0 items-center gap-2.5">
            <span className="role-accent-gradient flex h-9 w-9 items-center justify-center rounded-xl text-sm font-black text-white shadow-sm">T</span>
            <span className="hidden sm:block">
              <span className="block text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">TaskFlow AI</span>
              <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">Bảng chỉ huy</span>
            </span>
          </div>

          <nav aria-label="Điều hướng bảng chỉ huy" className="ml-3 hidden min-w-0 flex-1 items-center justify-center gap-0.5 overflow-x-auto xl:flex">
            {links()}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1">
            <div className="hidden xl:flex">
              <ShellActions
                theme={theme}
                onToggleTheme={onToggleTheme}
                activityFeedOpen={activityFeedOpen}
                onToggleActivity={onToggleActivity}
              />
            </div>
            <ShellUserMenu user={user} onLogout={onLogout} compact />
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 xl:hidden"
              aria-label={menuOpen ? 'Đóng menu' : 'Mở menu'}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="border-t border-slate-200 py-3 dark:border-slate-800 xl:hidden">
            <nav aria-label="Điều hướng bảng chỉ huy" className="mx-auto flex max-w-[1800px] flex-wrap gap-2">
              {links(true)}
              <span className="ml-auto flex items-center">
                <ShellActions
                  theme={theme}
                  onToggleTheme={onToggleTheme}
                  activityFeedOpen={activityFeedOpen}
                  onToggleActivity={onToggleActivity}
                />
              </span>
            </nav>
          </div>
        )}
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto min-h-full w-full max-w-[1800px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>
    </ShellRoot>
  );
};

export default ManagerShell;
