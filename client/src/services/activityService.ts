import apiClient, { unwrap } from './apiClient';

export interface AdminAuditLogUser {
  id: string;
  name: string;
  email: string;
  avatar?: string | null;
  role: string;
}

export interface AdminAuditLogItem {
  id: string;
  userId: string;
  action: string;
  entityType: string;
  entityId: string;
  description: string;
  metadata?: Record<string, any> | null;
  createdAt: string;
  user?: AdminAuditLogUser | null;
}

export interface AdminAuditActionStat {
  action: string;
  count: number;
}

export interface AdminAuditTopUser {
  userId: string;
  name: string;
  email: string;
  role: string;
  avatar?: string | null;
  count: number;
}

export interface AdminAuditSummary {
  totalLast7Days: number;
  byAction: AdminAuditActionStat[];
  topUsers: AdminAuditTopUser[];
}

export interface AdminAuditLogResponse {
  items: AdminAuditLogItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: AdminAuditSummary;
}

export interface AdminAuditLogQuery {
  q?: string;
  userId?: string;
  action?: string;
  entityType?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export const activityService = {
  async getAuditLogs(params: AdminAuditLogQuery = {}): Promise<AdminAuditLogResponse> {
    const cleanParams: Record<string, string | number> = {};
    if (params.q?.trim()) cleanParams.q = params.q.trim();
    if (params.userId && params.userId !== 'ALL') cleanParams.userId = params.userId;
    if (params.action && params.action !== 'ALL') cleanParams.action = params.action;
    if (params.entityType && params.entityType !== 'ALL') cleanParams.entityType = params.entityType;
    if (params.from) cleanParams.from = params.from;
    if (params.to) cleanParams.to = params.to;
    if (params.page) cleanParams.page = params.page;
    if (params.pageSize) cleanParams.pageSize = params.pageSize;

    const res = await apiClient.get('/activity/audit', { params: cleanParams });
    return unwrap<AdminAuditLogResponse>(res);
  },
};
