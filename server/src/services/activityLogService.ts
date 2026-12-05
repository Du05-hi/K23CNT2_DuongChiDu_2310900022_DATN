import { prisma } from '../config/prisma';
import { maskSensitive } from '../utils/maskSensitive';

export interface LogActivityParams {
  userId: string;
  action: string;
  entityType: 'PROJECT' | 'TASK' | 'SUBTASK' | 'COMMENT' | 'USER' | 'KPI' | string;
  entityId: string;
  description: string;
  metadata?: Record<string, any> | null;
}

export interface ActivityLogFilters {
  projectId?: string;
  userId?: string;
  entityType?: string;
  limit?: number;
  offset?: number;
}

/**
 * Ghi nhận nhật ký hoạt động hệ thống
 */
export async function logActivity(params: LogActivityParams) {
  try {
    const sanitizedMetadata =
      params.metadata && typeof params.metadata === 'object'
        ? maskSensitive(params.metadata)
        : undefined;

    const activityLog = await prisma.activityLog.create({
      data: {
        userId: params.userId,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        description: params.description,
        metadata: sanitizedMetadata as any,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            role: true,
          },
        },
      },
    });

    return activityLog;
  } catch (error: any) {
    console.error('Lỗi khi ghi ActivityLog:', error?.message || error);
    throw error;
  }
}

/**
 * Lấy danh sách nhật ký hoạt động có phân trang và bộ lọc, tự động join User
 */
export async function getActivityLogs(filters: ActivityLogFilters = {}) {
  const limit = Math.max(1, filters.limit || 20);
  const offset = Math.max(0, filters.offset || 0);

  const whereClause: any = {};

  if (filters.userId) {
    whereClause.userId = filters.userId;
  }

  if (filters.entityType) {
    whereClause.entityType = filters.entityType;
  }

  // Nếu lọc theo projectId: có thể entityType = 'PROJECT' và entityId = projectId,
  // hoặc metadata chứa projectId
  if (filters.projectId) {
    whereClause.OR = [
      {
        entityType: 'PROJECT',
        entityId: filters.projectId,
      },
      {
        metadata: {
          path: ['projectId'],
          equals: filters.projectId,
        },
      },
    ];
  }

  const [logs, total] = await Promise.all([
    prisma.activityLog.findMany({
      where: whereClause,
      take: limit,
      skip: offset,
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            role: true,
          },
        },
      },
    }),
    prisma.activityLog.count({
      where: whereClause,
    }),
  ]);

  return {
    logs: logs.map((log) => ({
      ...log,
      metadata: log.metadata ? maskSensitive(log.metadata) : log.metadata,
    })),
    total,
    page: Math.floor(offset / limit) + 1,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

export interface AuditLogQueryFilters {
  q?: string;
  userId?: string;
  action?: string;
  entityType?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

function parseBoundaryDate(value: string, boundary: 'start' | 'end'): Date {
  const dateOnlyMatch = /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
  if (dateOnlyMatch) {
    return new Date(
      boundary === 'start'
        ? `${value.trim()}T00:00:00.000Z`
        : `${value.trim()}T23:59:59.999Z`
    );
  }
  return new Date(value);
}

/**
 * Dựng điều kiện lọc Prisma `where` cho nhật ký kiểm toán từ query parameters.
 */
export function buildAuditLogWhere(filters: AuditLogQueryFilters = {}): Record<string, any> {
  const where: Record<string, any> = {};

  const q = filters.q?.trim();
  if (q) {
    where.OR = [
      { description: { contains: q } },
      { action: { contains: q } },
      { entityType: { contains: q } },
      { entityId: { contains: q } },
      {
        user: {
          is: {
            OR: [{ name: { contains: q } }, { email: { contains: q } }],
          },
        },
      },
    ];
  }

  if (filters.userId && filters.userId !== 'ALL') {
    where.userId = filters.userId;
  }

  if (filters.action && filters.action !== 'ALL') {
    where.action = filters.action;
  }

  if (filters.entityType && filters.entityType !== 'ALL') {
    where.entityType = filters.entityType;
  }

  if (filters.from || filters.to) {
    const createdAt: Record<string, Date> = {};
    if (filters.from) {
      const fromDate = parseBoundaryDate(filters.from, 'start');
      if (!Number.isNaN(fromDate.getTime())) {
        createdAt.gte = fromDate;
      }
    }
    if (filters.to) {
      const toDate = parseBoundaryDate(filters.to, 'end');
      if (!Number.isNaN(toDate.getTime())) {
        createdAt.lte = toDate;
      }
    }
    if (Object.keys(createdAt).length > 0) {
      where.createdAt = createdAt;
    }
  }

  return where;
}

/**
 * Truy vấn nhật ký kiểm toán cho ADMIN: phân trang phía server, che dữ liệu nhạy cảm và tổng hợp 7 ngày gần nhất.
 */
export async function getAuditLogsWithSummary(filters: AuditLogQueryFilters = {}) {
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize) || 20));
  const skip = (page - 1) * pageSize;

  const where = buildAuditLogWhere(filters);
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [rawItems, total, actionGroups, userGroups] = await Promise.all([
    prisma.activityLog.findMany({
      where,
      take: pageSize,
      skip,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            role: true,
          },
        },
      },
    }),
    prisma.activityLog.count({ where }),
    prisma.activityLog.groupBy({
      by: ['action'],
      where: { createdAt: { gte: sevenDaysAgo } },
      _count: { _all: true },
      orderBy: { _count: { action: 'desc' } },
    }),
    prisma.activityLog.groupBy({
      by: ['userId'],
      where: { createdAt: { gte: sevenDaysAgo } },
      _count: { _all: true },
      orderBy: { _count: { userId: 'desc' } },
      take: 5,
    }),
  ]);

  const topUserIds = userGroups.map((g) => g.userId);
  const topUserProfiles = topUserIds.length
    ? await prisma.user.findMany({
        where: { id: { in: topUserIds } },
        select: { id: true, name: true, email: true, role: true, avatar: true },
      })
    : [];

  const userProfileMap = new Map(topUserProfiles.map((u) => [u.id, u]));

  const items = rawItems.map((log) => ({
    ...log,
    metadata: log.metadata ? maskSensitive(log.metadata) : log.metadata,
  }));

  const byAction = actionGroups.map((g) => ({
    action: g.action,
    count: g._count._all,
  }));

  const topUsers = userGroups.map((g) => {
    const profile = userProfileMap.get(g.userId);
    return {
      userId: g.userId,
      name: profile?.name || 'Không xác định',
      email: profile?.email || '',
      role: profile?.role || 'EMPLOYEE',
      avatar: profile?.avatar || null,
      count: g._count._all,
    };
  });

  const totalLast7Days = byAction.reduce((sum, item) => sum + item.count, 0);

  return {
    items,
    total,
    page,
    pageSize,
    summary: {
      totalLast7Days,
      byAction,
      topUsers,
    },
  };
}
