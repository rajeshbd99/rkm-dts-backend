import crypto from 'crypto';
import os from 'os';
import { Types } from 'mongoose';
import { MembershipStatus, OrgRole, OrgStatus } from '../constants/roles';
import { NotFoundError, ValidationError } from '../errors/AppError';
import {
  JobExecutionLogModel,
  JobExecutionStatus,
} from '../models/JobExecutionLog.model';
import { JobLockModel } from '../models/JobLock.model';
import { MonthlyDueModel } from '../models/MonthlyDue.model';
import {
  NotificationCategory,
  NotificationModel,
} from '../models/Notification.model';
import { OrganizationModel } from '../models/Organization.model';
import { OrganizationMembershipModel } from '../models/OrganizationMembership.model';
import { isDueOverdue, toDhakaParts } from '../utils/bdCalendar';
import { paisaToBdtString } from '../utils/money';

const REMINDER_LOCK_TTL_MS = 120_000;

function getReminderInstanceId(): string {
  return `${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
}

export class NotificationService {
  static async listForUser(
    orgId: Types.ObjectId,
    userId: string,
    options?: { unreadOnly?: boolean; page?: number; limit?: number }
  ) {
    const page = options?.page ?? 1;
    const limit = options?.limit ?? 20;
    const filter: Record<string, unknown> = {
      orgId,
      recipientUserId: new Types.ObjectId(userId),
    };
    if (options?.unreadOnly) {
      filter.isRead = false;
    }

    const skip = (page - 1) * limit;
    const [items, total, unreadCount] = await Promise.all([
      NotificationModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      NotificationModel.countDocuments(filter).exec(),
      NotificationModel.countDocuments({
        orgId,
        recipientUserId: new Types.ObjectId(userId),
        isRead: false,
      }).exec(),
    ]);

    return {
      items,
      unreadCount,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  static async markRead(
    orgId: Types.ObjectId,
    userId: string,
    notificationId: string
  ) {
    if (!Types.ObjectId.isValid(notificationId)) {
      throw new ValidationError('Invalid notificationId');
    }

    const updated = await NotificationModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(notificationId),
        orgId,
        recipientUserId: new Types.ObjectId(userId),
      },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    )
      .lean()
      .exec();

    if (!updated) {
      throw new NotFoundError('Notification not found');
    }
    return updated;
  }

  static async markAllRead(orgId: Types.ObjectId, userId: string) {
    const res = await NotificationModel.updateMany(
      {
        orgId,
        recipientUserId: new Types.ObjectId(userId),
        isRead: false,
      },
      { $set: { isRead: true, readAt: new Date() } }
    ).exec();

    return { updatedCount: res.modifiedCount };
  }

  static async runDueReminderJobForOrg(
    orgId: Types.ObjectId,
    options?: {
      now?: Date;
      triggeredBy?: 'STARTUP_CATCHUP' | 'MANUAL_ADMIN' | 'SCHEDULED';
      ownerInstanceId?: string;
    }
  ) {
    const now = options?.now ?? new Date();
    const targetMonthKey = toDhakaParts(now).monthKey;
    const triggeredBy = options?.triggeredBy ?? 'MANUAL_ADMIN';
    const ownerInstanceId = options?.ownerInstanceId ?? getReminderInstanceId();
    const lockKey = `REMINDER_JOB:${orgId.toString()}`;
    const expiresAt = new Date(now.getTime() + REMINDER_LOCK_TTL_MS);

    let acquired = false;
    try {
      const lock = await JobLockModel.findOneAndUpdate(
        {
          lockKey,
          $or: [{ expiresAt: { $lte: now } }, { ownerInstanceId }],
        },
        {
          $set: {
            lockKey,
            ownerInstanceId,
            lockedAt: now,
            expiresAt,
          },
        },
        { upsert: true, new: true }
      ).exec();
      acquired = Boolean(lock);
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr.code !== 11000) throw err;
    }

    if (!acquired) {
      return {
        acquired: false,
        reason: 'LOCKED_BY_ANOTHER_INSTANCE',
        createdNotificationsCount: 0,
        skippedExistingCount: 0,
      };
    }

    const jobLog = await JobExecutionLogModel.create({
      jobName: 'DUE_REMINDER_JOB',
      orgId,
      targetMonthKey,
      status: JobExecutionStatus.RUNNING,
      triggeredBy,
      ownerInstanceId,
      startedAt: now,
    });

    let createdNotificationsCount = 0;
    let skippedExistingCount = 0;

    try {
      const [unpaidDues, members] = await Promise.all([
        MonthlyDueModel.find({
          orgId,
          remainingBalancePaisa: { $gt: 0 },
        })
          .lean()
          .exec(),
        OrganizationMembershipModel.find({
          orgId,
          status: MembershipStatus.ACTIVE,
          role: { $in: [OrgRole.ADMIN, OrgRole.MODERATOR] },
        })
          .lean()
          .exec(),
      ]);

      const adminIds = members
        .filter((m) => m.role === OrgRole.ADMIN)
        .map((m) => m.userId);

      for (const due of unpaidDues) {
        const overdue = isDueOverdue(
          due.remainingBalancePaisa,
          due.overdueStartsAt,
          now
        );
        const category = overdue
          ? NotificationCategory.OVERDUE_ALERT
          : NotificationCategory.DUE_REMINDER;
        const dedupeKey = `${category}:${String(due._id)}:${targetMonthKey}`;
        const amountStr = paisaToBdtString(due.remainingBalancePaisa);

        const recipientSet = new Set<string>(adminIds.map(String));
        if (due.subscriptionSnapshot?.collectorId) {
          recipientSet.add(String(due.subscriptionSnapshot.collectorId));
        }

        for (const recipientId of recipientSet) {
          try {
            await NotificationModel.create({
              orgId,
              recipientUserId: new Types.ObjectId(recipientId),
              category,
              titleBn: overdue
                ? `মেয়াদোত্তীর্ণ বকেয়া (${due.monthKey})`
                : `মাসিক বকেয়া অনুস্মারক (${due.monthKey})`,
              titleEn: overdue
                ? `Overdue Monthly Due (${due.monthKey})`
                : `Monthly Due Reminder (${due.monthKey})`,
              bodyBn: `${due.donorSnapshot.name} (${due.donorSnapshot.donorCode}) — বকেয়া ৳${amountStr}`,
              bodyEn: `${due.donorSnapshot.name} (${due.donorSnapshot.donorCode}) — Outstanding ৳${amountStr}`,
              deepLinkRoute: '/monthly-dues',
              entityType: 'MonthlyDue',
              entityId: String(due._id),
              dedupeKey,
            });
            createdNotificationsCount += 1;
          } catch (err: unknown) {
            const mongoErr = err as { code?: number };
            if (mongoErr.code === 11000) {
              skippedExistingCount += 1;
            } else {
              throw err;
            }
          }
        }
      }

      jobLog.status = JobExecutionStatus.COMPLETED;
      jobLog.completedAt = new Date();
      jobLog.processedSubscriptions = unpaidDues.length;
      jobLog.createdDuesCount = createdNotificationsCount;
      jobLog.skippedExistingCount = skippedExistingCount;
      await jobLog.save();

      return {
        acquired: true,
        jobId: String(jobLog._id),
        targetMonthKey,
        createdNotificationsCount,
        skippedExistingCount,
      };
    } catch (err) {
      jobLog.status = JobExecutionStatus.FAILED;
      jobLog.completedAt = new Date();
      jobLog.errorMessage =
        err instanceof Error ? err.message : 'Reminder job failed';
      await jobLog.save();
      throw err;
    } finally {
      await JobLockModel.deleteOne({ lockKey, ownerInstanceId }).exec();
    }
  }

  static async runCatchUpAllActiveOrgs(now = new Date()) {
    const activeOrgs = await OrganizationModel.find({
      status: OrgStatus.ACTIVE,
    })
      .select('_id')
      .lean()
      .exec();

    const results = [];
    for (const org of activeOrgs) {
      const res = await this.runDueReminderJobForOrg(org._id, {
        now,
        triggeredBy: 'STARTUP_CATCHUP',
      });
      results.push({ orgId: String(org._id), ...res });
    }
    return results;
  }
}
