import React, { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { CalendarDays, CheckSquare, ClipboardCheck, FolderKanban, Menu, Plus, Target, X } from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import type { AppRole } from '@/hooks/useRoleTheme';
import { ShellActions, ShellRoot, ShellUserMenu, type ShellUser } from './RoleShellShared';

interface EmployeeShellProps {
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

const employeeLinks = [
  { label: 'Hôm nay', path: '/my-work', icon: CheckSquare },
  { label: 'Dự án', path: '/projects', icon: FolderKanban },
  { label: 'Lịch', path: '/calendar', icon: CalendarDays },
  { label: 'KPI & Lương của tôi', path: '/kpi', icon: Target },
  { label: 'Đề xuất', path: '/approvals', icon: ClipboardCheck },
];

const EmployeeShell: React.FC<EmployeeShellProps> = ({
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
  const navigate = useNavigate();

  const links = (mobile = false) => employeeLinks.map(({ label, path, icon: Icon }) => (
    <NavLink
      key={path}
      to={path}
      title={label}
      onClick={() => mobile && setMenuOpen(false)}
      className={({ isActive }) => `inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium transition ${
        isActive
          ? 'role-accent-bg-soft role-accent-text'
          : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span>{label}</span>
    </NavLink>
  ));

  return (
    <ShellRoot
      role={role}
      style={style}
      className="role-shell-employee flex h-dvh min-h-screen flex-col overflow-hidden bg-[#f7f5ef] text-slate-800 dark:bg-[#101a1a] dark:text-slate-100"
      activityFeedOpen={activityFeedOpen}
      onCloseActivity={onCloseActivity}
    >
      <header className="sticky top-0 z-30 border-b border-amber-900/10 bg-[#fffdf8]/95 px-3 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/90 sm:px-6">
        <div className="mx-auto flex min-h-16 max-w-[1500px] items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/my-work')}
            className="flex shrink-0 items-center gap-2.5 rounded-xl text-left"
            aria-label="TaskFlow AI - Hôm nay"
          >
            <span className="role-accent-gradient flex h-9 w-9 items-center justify-center rounded-2xl text-sm font-black text-white shadow-sm">T</span>
            <span className="hidden sm:block">
              <span className="block text-sm font-bold tracking-tight text-slate-900 dark:text-white">TaskFlow</span>
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">Không gian cá nhân</span>
            </span>
          </button>

          <nav aria-label="Điều hướng không gian cá nhân" className="ml-3 hidden min-w-0 flex-1 items-center justify-center gap-1 overflow-x-auto xl:flex">
            {links()}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <div className="hidden items-center gap-1 xl:flex">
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
              className="rounded-xl p-2 text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800 xl:hidden"
              aria-label={menuOpen ? 'Đóng menu' : 'Mở menu'}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="border-t border-amber-900/10 py-3 dark:border-white/10 xl:hidden">
            <nav aria-label="Điều hướng không gian cá nhân" className="mx-auto flex max-w-[1500px] flex-wrap gap-2">
              {links(true)}
              <span className="ml-auto flex items-center gap-1">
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
        <div className="mx-auto min-h-full w-full max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>

      <button
        type="button"
        onClick={() => navigate('/calendar?createTask=1')}
        className="role-accent-gradient fixed bottom-5 right-5 z-20 inline-flex items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold text-white shadow-xl transition hover:-translate-y-0.5 hover:shadow-2xl focus:outline-none focus:ring-4 focus:ring-teal-500/25"
      >
        <Plus className="h-5 w-5" />
        <span className="hidden sm:inline">Thêm việc</span>
      </button>
    </ShellRoot>
  );
};

export default EmployeeShell;
