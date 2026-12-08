import React from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Bot, CalendarDays, ClipboardCheck, FolderKanban, LayoutDashboard, LogOut, Target, UserRound } from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiClient, unwrap } from '@/services/apiClient';
import type { AppRole } from '@/hooks/useRoleTheme';
import { ShellActions, ShellRoot, type ShellUser } from './RoleShellShared';

interface AdminHealthSummary {
  status?: string;
  database?: { status?: string; latencyMs?: number };
  server?: { uptimeFormatted?: string };
  records?: { activeUsers?: number };
}

interface AdminShellProps {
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

const adminLinks = [
  { label: 'Phòng điều khiển', path: '/admin', icon: LayoutDashboard },
  { label: 'Dự án', path: '/projects', icon: FolderKanban },
  { label: 'Lịch làm việc', path: '/calendar', icon: CalendarDays },
  { label: 'KPI & Lương công ty', path: '/kpi', icon: Target },
  { label: 'Duyệt đơn', path: '/approvals', icon: ClipboardCheck },
  { label: 'AI Assistant', path: '/ai-assistant', icon: Bot },
];

const AdminShell: React.FC<AdminShellProps> = ({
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
  const navigate = useNavigate();
  const { data: health, isError } = useQuery({
    queryKey: ['admin-system-health'],
    queryFn: async () => {
      const response = await apiClient.get<AdminHealthSummary>('/users/system-health');
      return unwrap<AdminHealthSummary>(response);
    },
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
  const isOnline = health?.status === 'ONLINE' && health?.database?.status !== 'ERROR';

  return (
    <ShellRoot
      role={role}
      style={style}
      className="role-shell-admin flex h-dvh min-h-screen overflow-hidden bg-slate-50 font-mono text-slate-900 dark:bg-[#0b0d12] dark:text-slate-100"
      activityFeedOpen={activityFeedOpen}
      onCloseActivity={onCloseActivity}
    >
      <aside className="group fixed inset-y-0 left-0 z-40 flex w-16 flex-col border-r border-slate-200 bg-white shadow-xl transition-[width] duration-200 hover:w-60 dark:border-violet-300/10 dark:bg-[#12131a]">
        <button
          type="button"
          onClick={() => navigate('/admin')}
          className="flex h-16 w-full shrink-0 items-center gap-3 overflow-hidden border-b border-white/10 px-3 text-left"
          title="TaskFlow AI · Phòng điều khiển"
        >
          <span className="role-accent-gradient flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-black text-white">T</span>
          <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-hover:max-w-40 group-hover:opacity-100">
            <span className="block text-sm font-bold tracking-tight text-slate-900 dark:text-white">TaskFlow AI</span>
            <span className="block text-[10px] text-violet-700/70 dark:text-violet-200/60">CONTROL CENTER</span>
          </span>
        </button>

        <nav aria-label="Điều hướng quản trị" className="flex-1 space-y-2 overflow-y-auto px-2 py-4">
          {adminLinks.map(({ label, path, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              title={label}
              className={({ isActive }) => `group/item flex h-11 items-center gap-3 overflow-hidden rounded-xl px-3 transition ${
                isActive
                  ? 'role-accent-bg text-white shadow-lg'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="max-w-0 overflow-hidden whitespace-nowrap text-xs font-semibold opacity-0 transition-all duration-200 group-hover:max-w-44 group-hover:opacity-100">
                {label}
              </span>
            </NavLink>
          ))}
        </nav>

        <div className="space-y-2 border-t border-white/10 p-2">
          <NavLink to="/profile" title="Hồ sơ cá nhân" className="flex h-11 items-center gap-3 overflow-hidden rounded-xl px-3 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white">
            {user?.avatar ? <img src={user.avatar} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" /> : <UserRound className="h-5 w-5 shrink-0" />}
            <span className="max-w-0 overflow-hidden whitespace-nowrap text-xs font-semibold opacity-0 transition-all duration-200 group-hover:max-w-44 group-hover:opacity-100">Hồ sơ cá nhân</span>
          </NavLink>
          <button type="button" onClick={onLogout} title="Đăng xuất" className="flex h-11 w-full items-center gap-3 overflow-hidden rounded-xl px-3 text-rose-300 transition hover:bg-rose-500/10">
            <LogOut className="h-5 w-5 shrink-0" />
            <span className="max-w-0 overflow-hidden whitespace-nowrap text-xs font-semibold opacity-0 transition-all duration-200 group-hover:max-w-44 group-hover:opacity-100">Đăng xuất · {user?.fullName || user?.name || 'Tài khoản'}</span>
          </button>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col pl-16">
        <header className="sticky top-0 z-30 min-h-16 border-b border-slate-200 bg-white/95 px-3 backdrop-blur-xl dark:border-violet-300/10 dark:bg-[#101117]/95 sm:px-5">
          <div className="mx-auto flex min-h-16 max-w-[1900px] flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                <span className={`h-2 w-2 rounded-full ${isError ? 'bg-rose-500' : isOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                {isError ? 'API không khả dụng' : isOnline ? 'Hệ thống trực tuyến' : health ? 'Cần kiểm tra hệ thống' : 'Đang kết nối'}
              </span>
              <span className="hidden sm:inline">
                DB / ping: <strong className="font-mono text-violet-700 dark:text-violet-200">{health?.database?.latencyMs != null ? `${health.database.latencyMs}ms` : '—'}</strong>
              </span>
              <span className="hidden md:inline">
                Người dùng hoạt động: <strong className="font-mono text-slate-700 dark:text-slate-200">{health?.records?.activeUsers ?? '—'}</strong>
              </span>
              <span className="hidden lg:inline">
                Uptime: <strong className="font-mono text-slate-700 dark:text-slate-200">{health?.server?.uptimeFormatted ?? '—'}</strong>
              </span>
            </div>
            <ShellActions
              theme={theme}
              onToggleTheme={onToggleTheme}
              activityFeedOpen={activityFeedOpen}
              onToggleActivity={onToggleActivity}
            />
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto min-h-full w-full max-w-[1900px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>
        </main>
      </div>
    </ShellRoot>
  );
};

export default AdminShell;
