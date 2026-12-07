import React from 'react';
import type { AppRole } from '@/hooks/useRoleTheme';
import { roleLabels } from '@/hooks/useRoleTheme';

interface RoleBadgeProps {
  role: AppRole;
}

const RoleBadge: React.FC<RoleBadgeProps> = ({ role }) => (
  <span className="role-badge">{roleLabels[role]}</span>
);

export default RoleBadge;
