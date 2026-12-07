export type AppRole = 'ADMIN' | 'MANAGER' | 'EMPLOYEE';

export const roleTheme = {
  ADMIN: {
    accent: '#7c3aed',
    accentStrong: '#5b21b6',
    accentSoft: 'rgba(124, 58, 237, 0.12)',
    accentDark: '#c4b5fd',
  },
  MANAGER: {
    accent: '#2563eb',
    accentStrong: '#1d4ed8',
    accentSoft: 'rgba(37, 99, 235, 0.12)',
    accentDark: '#93c5fd',
  },
  EMPLOYEE: {
    accent: '#0f766e',
    accentStrong: '#115e59',
    accentSoft: 'rgba(15, 118, 110, 0.12)',
    accentDark: '#5eead4',
  },
} satisfies Record<AppRole, {
  accent: string;
  accentStrong: string;
  accentSoft: string;
  accentDark: string;
}>;

export const useRoleTheme = (role?: AppRole) => roleTheme[role ?? 'EMPLOYEE'];

export const roleLabels: Record<AppRole, string> = {
  ADMIN: 'QUẢN TRỊ VIÊN',
  MANAGER: 'QUẢN LÝ',
  EMPLOYEE: 'NHÂN VIÊN',
};
