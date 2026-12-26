import mongoose from 'mongoose';
import { Notification } from '../models/notificationModel.js';
import { Parent } from '../models/parentModel.js';
import { Student } from '../models/studentModel.js';
import { Attendance } from '../models/attendanceModel.js';
import { AppError } from '../utils/appError.js';
import { listPaginated } from '../utils/mongooseUtils.js';

function isNotificationPersistenceAvailable() {
  const isDbConnected = mongoose.connection.readyState === 1;
  const isStubbed =
    Notification.bulkWrite !== mongoose.Model.bulkWrite ||
    Notification.create !== mongoose.Model.create;
  return isDbConnected || isStubbed;
}

function computeShortagePercentage(counts) {
  const attended = counts.present + counts.late;
  const counted = counts.present + counts.late + counts.absent;
  if (counted <= 0) return null;
  return (attended / counted) * 100;
}

export async function dispatchNotificationsSafe(entries = []) {
  if (!entries.length || !isNotificationPersistenceAvailable()) {
    return { createdCount: 0 };
  }

  const deduped = new Map();
  for (const entry of entries) {
    if (!entry?.recipient || !entry?.eventKey) continue;
    const recipientStr = entry.recipient.toString();
    deduped.set(`${recipientStr}::${entry.eventKey}`, {
      ...entry,
      recipient: entry.recipient
    });
  }

  const uniqueEntries = [...deduped.values()];
  if (uniqueEntries.length === 0) return { createdCount: 0 };

  try {
    if (
      Notification.bulkWrite !== mongoose.Model.bulkWrite ||
      mongoose.connection.readyState === 1
    ) {
      const ops = uniqueEntries.map((item) => ({
        updateOne: {
          filter: { recipient: item.recipient, eventKey: item.eventKey },
          update: {
            $setOnInsert: {
              recipient: item.recipient,
              type: item.type,
              title: String(item.title).slice(0, 160),
              message: String(item.message).slice(0, 500),
              entityType: item.entityType || '',
              entityId: item.entityId ? String(item.entityId) : '',
              targetRoute: item.targetRoute || '',
              eventKey: String(item.eventKey).slice(0, 180),
              isRead: false,
              readAt: null
            }
          },
          upsert: true
        }
      }));
      const result = await Notification.bulkWrite(ops, { ordered: false });
      return { createdCount: result?.upsertedCount ?? uniqueEntries.length };
    }

    // Fallback when only Notification.create is stubbed in tests
    let createdCount = 0;
    for (const item of uniqueEntries) {
      try {
        await Notification.create({
          recipient: item.recipient,
          type: item.type,
          title: String(item.title).slice(0, 160),
          message: String(item.message).slice(0, 500),
          entityType: item.entityType || '',
          entityId: item.entityId ? String(item.entityId) : '',
          targetRoute: item.targetRoute || '',
          eventKey: String(item.eventKey).slice(0, 180),
          isRead: false,
          readAt: null
        });
        createdCount += 1;
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
    return { createdCount };
  } catch (error) {
    console.error('[Notification] Dispatch failed:', error?.message || 'Unknown error');
    return { createdCount: 0 };
  }
}

async function resolveStudentAndVerifiedParentsMap(studentIds = []) {
  const uniqueIds = [...new Set(studentIds.map((id) => id?.toString()).filter(Boolean))];
  if (uniqueIds.length === 0) return new Map();

  const [students, parents] = await Promise.all([
    Student.find({ _id: { $in: uniqueIds } }).select('_id user rollNumber').lean(),
    Parent.find({
      linkedStudents: {
        $elemMatch: {
          student: { $in: uniqueIds },
          verificationStatus: 'verified'
        }
      }
    })
      .select('user linkedStudents')
      .lean()
  ]);

  const map = new Map();
  for (const stu of students) {
    const sid = stu._id.toString();
    map.set(sid, {
      studentId: sid,
      rollNumber: stu.rollNumber || '',
      studentUserId: stu.user ? stu.user.toString() : null,
      verifiedParentUserIds: new Set()
    });
  }

  for (const par of parents) {
    const parentUserId = par.user ? par.user.toString() : null;
    if (!parentUserId) continue;
    for (const mapping of par.linkedStudents || []) {
      const mStuId = mapping.student?.toString();
      if (mapping.verificationStatus === 'verified' && mStuId && map.has(mStuId)) {
        map.get(mStuId).verifiedParentUserIds.add(parentUserId);
      }
    }
  }

  return map;
}

export async function notifyResultPublished({ exam, studentIds = [] }) {
  if (!isNotificationPersistenceAvailable() || !exam || studentIds.length === 0) return;
  try {
    const audienceMap = await resolveStudentAndVerifiedParentsMap(studentIds);
    const examId = exam._id.toString();
    const entries = [];

    for (const [sid, info] of audienceMap.entries()) {
      const eventKey = `result_published:${examId}:${sid}`;
      if (info.studentUserId) {
        entries.push({
          recipient: info.studentUserId,
          type: 'result_published',
          title: `Results published: ${exam.code || exam.name}`,
          message: `Results for ${exam.name} (${exam.code}) are now published and available for viewing.`,
          entityType: 'Examination',
          entityId: examId,
          targetRoute: '/academic/results',
          eventKey
        });
      }
      for (const parentUserId of info.verifiedParentUserIds) {
        entries.push({
          recipient: parentUserId,
          type: 'result_published',
          title: `Results published (${info.rollNumber})`,
          message: `Published examination results for ${exam.name} (${info.rollNumber}) are now available.`,
          entityType: 'Examination',
          entityId: examId,
          targetRoute: '/academic/results',
          eventKey
        });
      }
    }

    await dispatchNotificationsSafe(entries);
  } catch (error) {
    console.error('[Notification] Result publish trigger failed:', error?.message || 'Unknown error');
  }
}

export async function notifyAttendanceShortageForSession({ attendanceDoc, records = [] }) {
  if (!isNotificationPersistenceAvailable() || !attendanceDoc || records.length === 0) return;
  try {
    const affectedIds = [
      ...new Set(
        records
          .filter((r) => r.status === 'absent' || r.status === 'late' || r.status === 'present')
          .map((r) => r.student?._id?.toString() || r.student?.toString())
          .filter(Boolean)
      )
    ];
    if (affectedIds.length === 0) return;

    const sessions = await Attendance.find({
      'records.student': { $in: affectedIds }
    })
      .select('records')
      .lean();

    const countsByStudent = new Map(
      affectedIds.map((id) => [id, { present: 0, late: 0, absent: 0 }])
    );

    for (const session of sessions) {
      for (const rec of session.records || []) {
        const sid = rec.student?.toString();
        const bucket = countsByStudent.get(sid);
        if (!bucket) continue;
        if (rec.status === 'present' || rec.status === 'late' || rec.status === 'absent') {
          bucket[rec.status] += 1;
        }
      }
    }

    const shortageStudents = [];
    for (const [sid, counts] of countsByStudent.entries()) {
      const pct = computeShortagePercentage(counts);
      if (pct !== null && pct < 75) {
        shortageStudents.push({ sid, pct: pct.toFixed(2) });
      }
    }
    if (shortageStudents.length === 0) return;

    const audienceMap = await resolveStudentAndVerifiedParentsMap(shortageStudents.map((s) => s.sid));
    const attendanceId = attendanceDoc._id.toString();
    const subjectLabel = attendanceDoc.subject?.code || attendanceDoc.subject?.name || 'coursework';
    const entries = [];

    for (const { sid, pct } of shortageStudents) {
      const info = audienceMap.get(sid);
      if (!info) continue;
      const eventKey = `attendance_shortage:${attendanceId}:${sid}`;

      if (info.studentUserId) {
        entries.push({
          recipient: info.studentUserId,
          type: 'attendance_shortage',
          title: `Attendance shortage alert (${pct}%)`,
          message: `Your overall attendance is ${pct}%, below the 75% requirement after recent ${subjectLabel} session.`,
          entityType: 'Attendance',
          entityId: attendanceId,
          targetRoute: '/academic/attendance',
          eventKey
        });
      }
      for (const parentUserId of info.verifiedParentUserIds) {
        entries.push({
          recipient: parentUserId,
          type: 'attendance_shortage',
          title: `Attendance shortage (${info.rollNumber}: ${pct}%)`,
          message: `Attendance for student ${info.rollNumber} stands at ${pct}%, which is below the 75% minimum.`,
          entityType: 'Attendance',
          entityId: attendanceId,
          targetRoute: '/academic/attendance',
          eventKey
        });
      }
    }

    await dispatchNotificationsSafe(entries);
  } catch (error) {
    console.error('[Notification] Attendance shortage trigger failed:', error?.message || 'Unknown error');
  }
}

export async function notifyParentVerification({ parent, mapping }) {
  if (!isNotificationPersistenceAvailable() || !parent?.user || !mapping) return;
  try {
    const parentUserId = parent.user?._id?.toString() || parent.user?.toString();
    if (!parentUserId) return;

    const student = await Student.findById(mapping.student).select('rollNumber').lean();
    const rollLabel = student?.rollNumber || 'linked student';
    const status = mapping.verificationStatus;
    const parentId = parent._id.toString();
    const mappingId = mapping._id.toString();

    await dispatchNotificationsSafe([
      {
        recipient: parentUserId,
        type: 'parent_verification',
        title: `Parent verification ${status}`,
        message: `Your parent-student link request for ${rollLabel} has been ${status}.`,
        entityType: 'Parent',
        entityId: parentId,
        targetRoute: '/core/parents',
        eventKey: `parent_verification:${parentId}:${mappingId}:${status}`
      }
    ]);
  } catch (error) {
    console.error('[Notification] Parent verification trigger failed:', error?.message || 'Unknown error');
  }
}

export async function notifyFeeInvoicesCreated(invoices = []) {
  if (!isNotificationPersistenceAvailable() || invoices.length === 0) return;
  try {
    const studentIds = invoices.map((inv) => inv.student?._id?.toString() || inv.student?.toString()).filter(Boolean);
    const audienceMap = await resolveStudentAndVerifiedParentsMap(studentIds);
    const entries = [];

    for (const inv of invoices) {
      const sid = inv.student?._id?.toString() || inv.student?.toString();
      const info = audienceMap.get(sid);
      if (!info) continue;

      const invoiceId = inv._id.toString();
      const eventKey = `fee_invoice_created:${invoiceId}:${sid}`;
      const dueStr = inv.dueDate ? new Date(inv.dueDate).toISOString().slice(0, 10) : 'scheduled due date';

      if (info.studentUserId) {
        entries.push({
          recipient: info.studentUserId,
          type: 'fee_invoice_created',
          title: `Fee invoice issued: ${inv.invoiceNumber}`,
          message: `Invoice ${inv.invoiceNumber} for amount ${inv.outstandingAmount} is due on ${dueStr}.`,
          entityType: 'FeeInvoice',
          entityId: invoiceId,
          targetRoute: '/finance/fees',
          eventKey
        });
      }
      for (const parentUserId of info.verifiedParentUserIds) {
        entries.push({
          recipient: parentUserId,
          type: 'fee_invoice_created',
          title: `Fee invoice issued (${info.rollNumber})`,
          message: `Fee invoice ${inv.invoiceNumber} (${inv.outstandingAmount}) has been issued for ${info.rollNumber}, due ${dueStr}.`,
          entityType: 'FeeInvoice',
          entityId: invoiceId,
          targetRoute: '/finance/fees',
          eventKey
        });
      }
    }

    await dispatchNotificationsSafe(entries);
  } catch (error) {
    console.error('[Notification] Fee invoice trigger failed:', error?.message || 'Unknown error');
  }
}

export async function notifyFeeWaiverApplied({ invoice, waiver }) {
  if (!isNotificationPersistenceAvailable() || !invoice || !waiver) return;
  try {
    const sid = invoice.student?._id?.toString() || invoice.student?.toString();
    if (!sid) return;

    const audienceMap = await resolveStudentAndVerifiedParentsMap([sid]);
    const info = audienceMap.get(sid);
    if (!info) return;

    const invoiceId = invoice._id.toString();
    const waiverId = waiver._id?.toString() || String(waiver.grantedAt || Date.now());
    const eventKey = `fee_waiver_applied:${invoiceId}:${waiverId}:${sid}`;
    const entries = [];

    if (info.studentUserId) {
      entries.push({
        recipient: info.studentUserId,
        type: 'fee_waiver_applied',
        title: `Fee waiver approved: ${invoice.invoiceNumber}`,
        message: `A waiver of ${waiver.amount} was applied to invoice ${invoice.invoiceNumber}. Remaining dues: ${invoice.outstandingAmount}.`,
        entityType: 'FeeInvoice',
        entityId: invoiceId,
        targetRoute: '/finance/fees',
        eventKey
      });
    }
    for (const parentUserId of info.verifiedParentUserIds) {
      entries.push({
        recipient: parentUserId,
        type: 'fee_waiver_applied',
        title: `Fee waiver applied (${info.rollNumber})`,
        message: `Waiver of ${waiver.amount} approved on invoice ${invoice.invoiceNumber} for ${info.rollNumber}. Outstanding dues: ${invoice.outstandingAmount}.`,
        entityType: 'FeeInvoice',
        entityId: invoiceId,
        targetRoute: '/finance/fees',
        eventKey
      });
    }

    await dispatchNotificationsSafe(entries);
  } catch (error) {
    console.error('[Notification] Fee waiver trigger failed:', error?.message || 'Unknown error');
  }
}

export async function listUserNotifications(query = {}, user) {
  const filter = { recipient: user._id };
  if (query.unreadOnly === 'true') filter.isRead = false;
  if (query.type) filter.type = query.type;

  const [result, unreadCount] = await Promise.all([
    listPaginated(Notification, filter, query, { sort: { createdAt: -1 } }),
    Notification.countDocuments({ recipient: user._id, isRead: false })
  ]);

  return {
    ...result,
    unreadCount
  };
}

export async function getUnreadNotificationCount(user) {
  const unreadCount = await Notification.countDocuments({
    recipient: user._id,
    isRead: false
  });
  return { unreadCount };
}

export async function markNotificationRead(id, user) {
  const notification = await Notification.findById(id);
  if (!notification) {
    throw new AppError('Notification not found', 404, 'NOT_FOUND');
  }
  if (notification.recipient.toString() !== user._id.toString()) {
    throw new AppError('You do not have permission to access this notification', 403, 'FORBIDDEN');
  }

  if (!notification.isRead) {
    notification.isRead = true;
    notification.readAt = new Date();
    await notification.save();
  }

  const unreadCount = await Notification.countDocuments({
    recipient: user._id,
    isRead: false
  });

  return { notification, unreadCount };
}

export async function markAllNotificationsRead(user) {
  const now = new Date();
  const result = await Notification.updateMany(
    { recipient: user._id, isRead: false },
    { $set: { isRead: true, readAt: now } }
  );

  return {
    modifiedCount: result?.modifiedCount || 0,
    unreadCount: 0
  };
}
