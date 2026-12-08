import React, { useState, useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  FolderKanban,
  Target,
  Bot,
  User,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  Activity,
  CheckCircle2,
  Clock,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  Calendar as CalendarIcon,
  ClipboardCheck,
} from 'lucide-react';
import {
  useAppDispatch,
  useAppSelector,
  toggleSidebar,
  toggleActivityFeed,
  setTheme,
} from '@/store';
import { useAuth } from '@/hooks/useAuth';
import { apiClient, unwrap } from '@/services/apiClient';
import NotificationBell from '../NotificationBell';
import ActivityAndFocusDrawer from './ActivityAndFocusDrawer';
import RoleBadge from './RoleBadge';
import EmployeeShell from './EmployeeShell';
import ManagerShell from './ManagerShell';
import AdminShell from './AdminShell';
import { useRoleTheme, type AppRole } from '@/hooks/useRoleTheme';

interface LayoutNavItem {
  name: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string | null;
  badgeStyle?: string;
}

export const AppLayout: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { user, logout, fetchCurrentUser } = useAuth();
  const [avatarError, setAvatarError] = useState(false);
  const themePreferenceChanged = useRef(false);
  const initializedRole = useRef<AppRole | null>(null);

  useEffect(() => {
    setAvatarError(false);
  }, [user?.avatar]);

  useEffect(() => {
    const handleProfileUpdated = () => {
      setAvatarError(false);
      fetchCurrentUser();
    };
    window.addEventListener('user-profile-updated', handleProfileUpdated);
    return () => window.removeEventListener('user-profile-updated', handleProfileUpdated);
  }, [fetchCurrentUser]);

  const sidebarOpen = useAppSelector((state) => state.ui.sidebarOpen);
  const activityFeedOpen = useAppSelector((state) => state.ui.activityFeedOpen);
  const currentTheme = useAppSelector((state) => state.ui.theme);
  const role = (user?.role ?? 'EMPLOYEE') as AppRole;
  const theme = useRoleTheme(role);
  const roleStyle = {
    '--role-accent': theme.accent,
    '--role-accent-strong': theme.accentStrong,
    '--role-accent-soft': theme.accentSoft,
    '--role-accent-dark': theme.accentDark,
  } as CSSProperties;
  useEffect(() => {
    if (!user?.role || initializedRole.current === user.role) return;
    initializedRole.current = user.role;
    if (user.role === 'ADMIN' && !themePreferenceChanged.current && currentTheme !== 'dark') {
      dispatch(setTheme('dark'));
    }
  }, [currentTheme, dispatch, user?.role]);

  const handleToggleTheme = () => {
    themePreferenceChanged.current = true;
    dispatch(setTheme(currentTheme === 'dark' ? 'light' : 'dark'));
  };

  const homePath = user?.role === 'ADMIN'
    ? '/admin'
    : user?.role === 'MANAGER'
    ? '/manager'
    : '/my-work';

  // Real-time project count badge
  const { data: projectCount = 0 } = useQuery({
    queryKey: ['sidebar-project-count', user?.id],
    queryFn: async () => {
      try {
        const res = await apiClient.get<any>('/projects');
        const projects = unwrap<unknown>(res);
        return Array.isArray(projects) ? projects.length : 0;
      } catch {
        return 0;
      }
    },
    enabled: Boolean(user?.id) && role !== 'EMPLOYEE',
    staleTime: 30000,
  });

  const homeItem: LayoutNavItem = {
    name: role === 'ADMIN' ? 'Quản trị hệ thống' : role === 'MANAGER' ? 'Tổng quan nhóm' : 'Công việc của tôi',
    path: homePath,
    icon: LayoutDashboard,
  };
  const projectItem: LayoutNavItem = {
    name: 'Dự án',
    path: '/projects',
    icon: FolderKanban,
    badge: projectCount > 0 ? `${projectCount}` : null,
    badgeStyle: 'role-accent-badge font-extrabold',
  };
  const calendarItem: LayoutNavItem = { name: 'Lịch làm việc', path: '/calendar', icon: CalendarIcon };
  const kpiItem: LayoutNavItem = {
    name: role === 'ADMIN' ? 'KPI & Lương công ty' : role === 'MANAGER' ? 'KPI & Lương phòng ban' : 'KPI & Lương của tôi',
    path: '/kpi',
    icon: Target,
  };
  const approvalsItem: LayoutNavItem = {
    name: role === 'EMPLOYEE' ? 'Đề xuất của tôi' : 'Duyệt đơn',
    path: '/approvals',
    icon: ClipboardCheck,
  };
  const aiItem: LayoutNavItem = {
    name: 'AI Assistant',
    path: '/ai-assistant',
    icon: Bot,
    badge: 'AI',
    badgeStyle: 'role-accent-badge font-extrabold',
  };
  const profileItem: LayoutNavItem = { name: role === 'EMPLOYEE' ? 'Hồ sơ' : 'Hồ sơ cá nhân', path: '/profile', icon: User };

  const navGroups: Array<{ title: string; items: LayoutNavItem[] }> = role === 'ADMIN'
    ? [
        { title: 'QUẢN TRỊ', items: [homeItem, kpiItem] },
        { title: 'CÔNG VIỆC', items: [projectItem, calendarItem, approvalsItem, aiItem] },
        { title: '', items: [profileItem] },
      ]
    : role === 'MANAGER'
    ? [
        { title: 'NHÓM', items: [homeItem, kpiItem, approvalsItem] },
        { title: 'CÔNG VIỆC', items: [projectItem, calendarItem, aiItem] },
        { title: '', items: [profileItem] },
      ]
    : [
        { title: 'CÔNG VIỆC CỦA TÔI', items: [homeItem, projectItem, calendarItem] },
        { title: 'CÁ NHÂN', items: [kpiItem, approvalsItem, aiItem, profileItem] },
      ];

  if (role === 'EMPLOYEE') {
    return (
      <EmployeeShell
        role={role}
        style={roleStyle}
        user={user}
        theme={currentTheme}
        onToggleTheme={handleToggleTheme}
        onLogout={() => void logout()}
        activityFeedOpen={activityFeedOpen}
        onToggleActivity={() => dispatch(toggleActivityFeed())}
        onCloseActivity={() => dispatch(toggleActivityFeed(false))}
      >
        <Outlet />
      </EmployeeShell>
    );
  }

  if (role === 'MANAGER') {
    return (
      <ManagerShell
        role={role}
        style={roleStyle}
        user={user}
        theme={currentTheme}
        onToggleTheme={handleToggleTheme}
        onLogout={() => void logout()}
        activityFeedOpen={activityFeedOpen}
        onToggleActivity={() => dispatch(toggleActivityFeed())}
        onCloseActivity={() => dispatch(toggleActivityFeed(false))}
      >
        <Outlet />
      </ManagerShell>
    );
  }

  if (role === 'ADMIN') {
    return (
      <AdminShell
        role={role}
        style={roleStyle}
        user={user}
        theme={currentTheme}
        onToggleTheme={handleToggleTheme}
        onLogout={() => void logout()}
        activityFeedOpen={activityFeedOpen}
        onToggleActivity={() => dispatch(toggleActivityFeed())}
        onCloseActivity={() => dispatch(toggleActivityFeed(false))}
      >
        <Outlet />
      </AdminShell>
    );
  }

  return (
    <div
      data-role={role}
      style={roleStyle}
      className="flex h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans"
    >
      {/* SIDEBAR */}
      <aside
        className={`role-sidebar fixed inset-y-0 left-0 z-40 flex shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md transition-all duration-300 ease-in-out md:static ${
          role === 'ADMIN' ? 'role-sidebar-admin' : ''
        } ${
          sidebarOpen ? 'w-64 translate-x-0' : 'w-20 -translate-x-full md:translate-x-0'
        }`}
      >
        {/* Brand Logo & Mini Collapse Toggle */}
        <div className="flex h-16 items-center justify-between px-3.5 border-b border-slate-200 dark:border-slate-800">
          <div
            onClick={() => navigate(homePath)}
            className="flex items-center gap-3 cursor-pointer select-none overflow-hidden"
          >
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white font-bold shadow-lg"
              style={{ backgroundColor: 'var(--role-accent)' }}
            >
              ⚡
            </div>
            {sidebarOpen && (
              <div className="flex flex-col min-w-0">
                <span className="role-accent-text text-base font-bold truncate">
                  TaskFlow AI
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                  {role === 'ADMIN' ? 'Điều hành hệ thống' : role === 'MANAGER' ? 'Quản lý đội nhóm' : 'Không gian cá nhân'}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1">
            {/* Collapse Toggle for Desktop (Mini Sidebar mode) */}
            <button
              onClick={() => dispatch(toggleSidebar())}
              className="hidden md:flex p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              title={sidebarOpen ? "Thu gọn Sidebar (Mini Mode)" : "Mở rộng Sidebar"}
            >
              {sidebarOpen ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>

            {/* Mobile Close Button */}
            <button
              onClick={() => dispatch(toggleSidebar())}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 md:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 overflow-y-auto p-3">
          {navGroups.map((group, groupIndex) => (
            <section key={`${group.title || 'profile'}-${groupIndex}`} className={groupIndex > 0 ? 'mt-4' : ''}>
              {sidebarOpen && group.title && (
                <h2 className="role-section-title mb-2 px-3 text-xs font-bold tracking-wide">
                  {group.title}
                </h2>
              )}
              <div className="space-y-1.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      title={!sidebarOpen ? `${item.name}${item.badge ? ` [${item.badge}]` : ''}` : undefined}
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all group relative ${
                          isActive
                            ? 'role-nav-active text-white shadow-md'
                            : role === 'ADMIN'
                            ? 'text-slate-200 hover:bg-white/10 hover:text-white'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                        } ${!sidebarOpen && 'justify-center'}`
                      }
                      style={({ isActive }) => isActive ? { backgroundColor: 'var(--role-accent)' } : undefined}
                    >
                      <div className="relative flex items-center justify-center shrink-0">
                        <Icon className="h-5 w-5 shrink-0" />
                        {!sidebarOpen && item.badge && (
                          <span className="absolute -top-1 -right-1.5 h-2 w-2 rounded-full role-accent-bg ring-2 ring-white dark:ring-slate-900" />
                        )}
                      </div>
                      {sidebarOpen && <span className="flex-1 truncate">{item.name}</span>}
                      {sidebarOpen && item.badge && (
                        <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] ${item.badgeStyle}`}>
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </section>
          ))}
        </nav>

        {/* User Mini Profile & Logout */}
        <div className="border-t border-slate-200 dark:border-slate-800 p-3">
          <div
            onClick={() => navigate('/profile')}
            className={`flex items-center gap-3 p-2 rounded-xl cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/60 transition ${
              !sidebarOpen && 'justify-center'
            }`}
          >
            <div className="relative shrink-0">
              {user?.avatar && !avatarError ? (
                <img
                  src={user.avatar}
                  alt={user.fullName || user.name || 'Avatar'}
                  onError={() => setAvatarError(true)}
                  className="role-avatar w-10 h-10 rounded-full object-cover ring-2 shadow shrink-0"
                />
              ) : (
                <div className="role-accent-gradient w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold text-sm shadow shrink-0">
                  {(user?.fullName || user?.name)?.trim().charAt(0).toUpperCase() || 'U'}
                </div>
              )}
              <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />
            </div>
            {sidebarOpen && (
              <div className="flex-1 min-w-0">
                <p className={`text-xs font-semibold truncate ${role === 'ADMIN' ? 'text-white' : 'text-slate-800 dark:text-slate-200'}`}>
                  {user?.fullName || user?.name || 'Tài khoản'}
                </p>
                <RoleBadge role={role} />
              </div>
            )}
            {sidebarOpen && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  logout();
                }}
                title="Đăng xuất"
                className="p-1.5 text-slate-400 hover:text-rose-500 transition"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* MAIN CONTAINER */}
      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
        {/* HEADER TOPBAR */}
        <header className="flex h-16 items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 px-4 md:px-6 backdrop-blur-md z-30">
          <div className="flex items-center gap-3">
            <button
              onClick={() => dispatch(toggleSidebar())}
              className="rounded-lg p-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none transition"
              title="Ẩn/Hiện Sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2">
              <RoleBadge role={role} />
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">TaskFlow AI</span>
            </div>
          </div>

          {/* Top Actions */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Theme Toggle Button */}
            <button
              onClick={handleToggleTheme}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              title="Chuyển đổi giao diện Sáng / Tối"
            >
              {currentTheme === 'dark' ? (
                <Sun className="h-5 w-5 text-amber-400" />
              ) : (
                <Moon className="h-5 w-5 text-slate-600" />
              )}
            </button>

            <NotificationBell />

            {/* Realtime Activity Feed Button */}
            <button
              onClick={() => dispatch(toggleActivityFeed())}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activityFeedOpen
                  ? 'role-nav-active text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
              }`}
              style={activityFeedOpen ? { backgroundColor: 'var(--role-accent)' } : undefined}
            >
              <Activity className="h-4 w-4" />
              <span className="hidden md:inline">Hoạt động</span>
            </button>
          </div>
        </header>

        <div className="role-top-accent" aria-hidden="true" />

        {/* CONTENT AREA */}
        <div className="relative flex flex-1 min-w-0 overflow-hidden">
          {/* Main Route Content */}
          <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-4 md:p-6 lg:p-8">
            <Outlet />
          </main>
        </div>

        {/* SLIDE-OVER DRAWER: NHẬT KÝ HOẠT ĐỘNG LIVE & POMODORO DEEP WORK STUDIO */}
        <ActivityAndFocusDrawer
          isOpen={activityFeedOpen}
          onClose={() => dispatch(toggleActivityFeed(false))}
        />
      </div>
    </div>
  );
};

export default AppLayout;
