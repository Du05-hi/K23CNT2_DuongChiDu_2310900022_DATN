import cron from 'node-cron';
import { Server } from 'socket.io';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { createNotification, sendRealtimeNotification } from '../services/notificationService';
import { sendDeadlineReminderEmail } from '../services/emailService';

const HOURS_24_MS = 24 * 60 * 60 * 1000;

export interface DeadlineReminderSummary {
  scanned: number;
  reminded: number;
  skipped: number;
  emailed: number;
  errors: number;
}

/**
 * Chạy quét các công việc chưa DONE sắp đến hạn trong 24h hoặc đã quá hạn.
 * Dùng ReminderLog (unique [taskId, userId, type]) để chống gửi trùng trong 24h.
 * Mọi lỗi đều được bắt để không làm sập server.
 */
export async function runDeadlineReminderJob(io?: Server | null): Promise<DeadlineReminderSummary> {
  const summary: DeadlineReminderSummary = {
    scanned: 0,
    reminded: 0,
    skipped: 0,
    emailed: 0,
    errors: 0,
  };

  try {
    const now = new Date();
    const next24h = new Date(now.getTime() + HOURS_24_MS);

    const tasks = await prisma.task.findMany({
      where: {
        status: { not: 'DONE' },
        assigneeId: { not: null },
        dueDate: {
          not: null,
          lte: next24h,
        },
      },
      select: {
        id: true,
        title: true,
        dueDate: true,
        assigneeId: true,
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
          },
        },
      },
    });

    summary.scanned = tasks.length;

    for (const task of tasks) {
      if (!task.assigneeId || !task.dueDate || !task.assignee?.isActive) {
        summary.skipped += 1;
        continue;
      }

      try {
        const isOverdue = task.dueDate.getTime() < now.getTime();
        const reminderType = isOverdue ? 'DEADLINE_OVERDUE' : 'DEADLINE_UPCOMING_24H';

        const existingLog = await prisma.reminderLog.findUnique({
          where: {
            taskId_userId_type: {
              taskId: task.id,
              userId: task.assigneeId,
              type: reminderType,
            },
          },
        });

        if (existingLog && now.getTime() - existingLog.sentAt.getTime() < HOURS_24_MS) {
          summary.skipped += 1;
          continue;
        }

        await prisma.reminderLog.upsert({
          where: {
            taskId_userId_type: {
              taskId: task.id,
              userId: task.assigneeId,
              type: reminderType,
            },
          },
          update: {
            sentAt: now,
          },
          create: {
            taskId: task.id,
            userId: task.assigneeId,
            type: reminderType,
            sentAt: now,
          },
        });

        const formattedDue = task.dueDate.toLocaleString('vi-VN');
        const notification = await createNotification({
          userId: task.assigneeId,
          type: 'DEADLINE_REMINDER',
          title: isOverdue ? 'Cảnh báo công việc quá hạn' : 'Nhắc hạn chót trong 24 giờ tới',
          message: isOverdue
            ? `Công việc "${task.title}" đã quá hạn (${formattedDue}). Vui lòng xử lý sớm.`
            : `Công việc "${task.title}" sắp đến hạn vào lúc ${formattedDue}.`,
          relatedId: task.id,
        });

        sendRealtimeNotification(io, task.assigneeId, notification);
        summary.reminded += 1;

        if (task.assignee.email) {
          const emailSent = await sendDeadlineReminderEmail(
            task.assignee.email,
            task.assignee.name,
            task.title,
            task.dueDate,
            isOverdue
          );
          if (emailSent) summary.emailed += 1;
        }
      } catch (taskErr: any) {
        summary.errors += 1;
        console.error(`[Cron][DeadlineReminder] Lỗi xử lý task ${task.id}:`, taskErr?.message || taskErr);
      }
    }
  } catch (err: any) {
    summary.errors += 1;
    console.error('[Cron][DeadlineReminder] Lỗi toàn cục trong job nhắc deadline:', err?.message || err);
  }

  return summary;
}

/**
 * Khởi động cron job chạy mỗi giờ (phút 0) nếu ENABLE_CRON !== 'false'.
 */
export function startDeadlineReminderJob(io?: Server | null): void {
  if (env.ENABLE_CRON === 'false') {
    console.log('⏸️  [Cron] Nhắc deadline tự động đã tắt (ENABLE_CRON=false).');
    return;
  }

  try {
    cron.schedule('0 * * * *', () => {
      void runDeadlineReminderJob(io);
    });
    console.log('⏰ [Cron] Đã khởi động job nhắc deadline tự động (chạy mỗi giờ).');
  } catch (err: any) {
    console.error('[Cron] Không thể khởi động deadlineReminderJob:', err?.message || err);
  }
}
