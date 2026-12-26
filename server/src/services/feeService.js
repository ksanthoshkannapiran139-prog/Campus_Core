import crypto from 'crypto';
import mongoose from 'mongoose';
import { FeeCategory } from '../models/feeCategoryModel.js';
import { FeeStructure } from '../models/feeStructureModel.js';
import { FeeInvoice } from '../models/feeInvoiceModel.js';
import { Course } from '../models/courseModel.js';
import { Batch } from '../models/batchModel.js';
import { Section } from '../models/sectionModel.js';
import { Student } from '../models/studentModel.js';
import { AppError } from '../utils/appError.js';
import { escapeRegex } from '../utils/pagination.js';
import {
  emptyPaginated,
  findOrFail,
  listPaginated,
  rethrowDuplicateError
} from '../utils/mongooseUtils.js';
import { getAcademicScope } from '../utils/scopeUtils.js';
import { recordAuditLog } from './auditService.js';
import {
  notifyFeeInvoicesCreated,
  notifyFeeWaiverApplied
} from './notificationService.js';

const STRUCTURE_POPULATE = [
  { path: 'department', select: 'name code' },
  { path: 'course', select: 'name code' },
  { path: 'batch', select: 'name startYear endYear' },
  { path: 'items.category', select: 'name code' }
];

const INVOICE_POPULATE = [
  {
    path: 'student',
    select: 'rollNumber admissionNumber currentSemester user',
    populate: { path: 'user', select: 'name email' }
  },
  { path: 'department', select: 'name code' },
  { path: 'course', select: 'name code' },
  { path: 'batch', select: 'name startYear endYear' },
  { path: 'feeStructure', select: 'name code academicYear semester' },
  { path: 'issuedBy', select: 'name email role' },
  { path: 'waivers.grantedBy', select: 'name email role' }
];

function roundCurrency(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function parseDueDateUtc(dateStr) {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) {
    throw new AppError('Invalid due date', 400, 'VALIDATION_ERROR');
  }
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

function startOfTodayUtc() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function computeIsOverdue(invoice) {
  if (!invoice || invoice.status === 'cancelled' || invoice.status === 'waived') return false;
  if (Number(invoice.outstandingAmount || 0) <= 0) return false;
  if (invoice.status === 'overdue') return true;
  return new Date(invoice.dueDate) < startOfTodayUtc();
}

function formatInvoice(doc) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const isOverdue = computeIsOverdue(obj);
  return {
    ...obj,
    isOverdue,
    effectiveStatus: isOverdue ? 'overdue' : obj.status
  };
}

function generateInvoiceNumber() {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `INV-${stamp}-${rand}`;
}

async function resolveStructureItems(items) {
  const categoryIds = [...new Set(items.map((i) => i.category.toString()))];
  const categories = await FeeCategory.find({ _id: { $in: categoryIds } }).lean();
  const catMap = new Map(categories.map((c) => [c._id.toString(), c]));

  if (catMap.size !== categoryIds.length) {
    throw new AppError('One or more selected fee categories do not exist', 400, 'VALIDATION_ERROR');
  }

  let totalAmount = 0;
  const normalizedItems = items.map((item) => {
    const cat = catMap.get(item.category.toString());
    const amount = roundCurrency(item.amount);
    totalAmount = roundCurrency(totalAmount + amount);
    return {
      category: cat._id,
      categoryName: cat.name,
      amount,
      description: item.description || ''
    };
  });

  return { normalizedItems, totalAmount };
}

export async function listFeeCategories(query = {}) {
  const filter = {};
  if (query.isActive !== undefined) filter.isActive = query.isActive === 'true';
  return FeeCategory.find(filter).sort({ code: 1 }).lean();
}

export async function createFeeCategory(payload, actor, req) {
  const code = payload.code.toUpperCase();
  const existing = await FeeCategory.exists({ code });
  if (existing) {
    throw new AppError('A fee category with this code already exists', 409, 'DUPLICATE_RESOURCE');
  }

  let category;
  try {
    category = await FeeCategory.create({
      name: payload.name,
      code,
      description: payload.description || '',
      isActive: payload.isActive ?? true
    });
  } catch (error) {
    rethrowDuplicateError(error, 'A fee category with this code already exists');
  }

  await recordAuditLog({
    actor,
    action: 'fee.category_create',
    entityType: 'FeeCategory',
    entityId: category._id.toString(),
    summary: `Created fee category ${category.code} (${category.name})`,
    metadata: { code: category.code, name: category.name },
    req
  });

  return category;
}

export async function updateFeeCategory(id, payload, actor, req) {
  const category = await findOrFail(FeeCategory, id, 'Fee category');
  Object.assign(category, payload);
  await category.save();

  await recordAuditLog({
    actor,
    action: 'fee.category_update',
    entityType: 'FeeCategory',
    entityId: category._id.toString(),
    summary: `Updated fee category ${category.code}`,
    metadata: payload,
    req
  });

  return category;
}

export async function listFeeStructures(query = {}) {
  const filter = {};
  if (query.course) filter.course = query.course;
  if (query.department) filter.department = query.department;
  if (query.academicYear) filter.academicYear = query.academicYear;
  if (query.isActive !== undefined) filter.isActive = query.isActive === 'true';
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { code: regex }, { academicYear: regex }];
  }

  return listPaginated(FeeStructure, filter, query, {
    sort: { createdAt: -1 },
    populate: STRUCTURE_POPULATE
  });
}

export async function createFeeStructure(payload, actor, req) {
  const code = payload.code.toUpperCase();
  const existing = await FeeStructure.exists({ code });
  if (existing) {
    throw new AppError('A fee structure with this code already exists', 409, 'DUPLICATE_RESOURCE');
  }

  const course = await findOrFail(Course, payload.course, 'Course');
  if (payload.batch) {
    const batch = await findOrFail(Batch, payload.batch, 'Batch');
    if (batch.course.toString() !== course._id.toString()) {
      throw new AppError('Selected batch does not belong to the chosen course', 400, 'VALIDATION_ERROR');
    }
  }

  const { normalizedItems, totalAmount } = await resolveStructureItems(payload.items);

  let structure;
  try {
    structure = await FeeStructure.create({
      code,
      name: payload.name,
      academicYear: payload.academicYear,
      department: course.department,
      course: course._id,
      batch: payload.batch || null,
      semester: payload.semester || null,
      defaultDueDate: payload.defaultDueDate ? parseDueDateUtc(payload.defaultDueDate) : null,
      items: normalizedItems,
      totalAmount,
      isActive: payload.isActive ?? true,
      createdBy: actor._id
    });
  } catch (error) {
    rethrowDuplicateError(error, 'A fee structure with this code already exists');
  }

  await recordAuditLog({
    actor,
    action: 'fee.structure_create',
    entityType: 'FeeStructure',
    entityId: structure._id.toString(),
    summary: `Created fee structure ${structure.code} (${structure.name}) totaling ${totalAmount}`,
    metadata: { code: structure.code, course: course.code, totalAmount, academicYear: structure.academicYear },
    req
  });

  return FeeStructure.findById(structure._id).populate(STRUCTURE_POPULATE);
}

export async function updateFeeStructure(id, payload, actor, req) {
  const structure = await findOrFail(FeeStructure, id, 'Fee structure');

  if (payload.items) {
    const { normalizedItems, totalAmount } = await resolveStructureItems(payload.items);
    structure.items = normalizedItems;
    structure.totalAmount = totalAmount;
  }
  if (payload.name !== undefined) structure.name = payload.name;
  if (payload.academicYear !== undefined) structure.academicYear = payload.academicYear;
  if (payload.semester !== undefined) structure.semester = payload.semester;
  if (payload.defaultDueDate !== undefined) {
    structure.defaultDueDate = payload.defaultDueDate ? parseDueDateUtc(payload.defaultDueDate) : null;
  }
  if (payload.isActive !== undefined) structure.isActive = payload.isActive;

  await structure.save();

  await recordAuditLog({
    actor,
    action: 'fee.structure_update',
    entityType: 'FeeStructure',
    entityId: structure._id.toString(),
    summary: `Updated fee structure ${structure.code}`,
    metadata: { code: structure.code, totalAmount: structure.totalAmount, isActive: structure.isActive },
    req
  });

  return FeeStructure.findById(structure._id).populate(STRUCTURE_POPULATE);
}

async function buildInvoiceDataForStudent(student, { structure, lineItems, academicYear, semester, dueDate, notes, actor }) {
  let resolvedItems;
  if (structure) {
    resolvedItems = structure.items.map((item) => ({
      category: item.category,
      label: item.categoryName || item.description || 'Fee',
      amount: roundCurrency(item.amount)
    }));
  } else {
    resolvedItems = lineItems.map((item) => ({
      category: item.category || null,
      label: item.label,
      amount: roundCurrency(item.amount)
    }));
  }

  const grossAmount = roundCurrency(
    resolvedItems.reduce((sum, item) => sum + Number(item.amount || 0), 0)
  );
  const parsedDueDate = parseDueDateUtc(dueDate);
  const initialStatus = parsedDueDate < startOfTodayUtc() && grossAmount > 0 ? 'overdue' : 'issued';

  return {
    invoiceNumber: generateInvoiceNumber(),
    student: student._id,
    department: student.department,
    course: student.course,
    batch: student.batch,
    feeStructure: structure?._id || null,
    academicYear: academicYear || structure?.academicYear || new Date().getFullYear().toString(),
    semester: semester ?? structure?.semester ?? student.currentSemester ?? 1,
    lineItems: resolvedItems,
    grossAmount,
    waiverAmount: 0,
    outstandingAmount: grossAmount,
    dueDate: parsedDueDate,
    status: grossAmount === 0 ? 'waived' : initialStatus,
    notes: notes || '',
    waivers: [],
    issuedBy: actor._id
  };
}

export async function createSingleInvoice(payload, actor, req) {
  const student = await findOrFail(Student, payload.student, 'Student');
  const structure = payload.feeStructure
    ? await findOrFail(FeeStructure, payload.feeStructure, 'Fee structure')
    : null;

  if (structure) {
    if (structure.course.toString() !== student.course.toString()) {
      throw new AppError('Fee structure course does not match student course', 400, 'VALIDATION_ERROR');
    }
    const dup = await FeeInvoice.exists({
      student: student._id,
      feeStructure: structure._id,
      status: { $ne: 'cancelled' }
    });
    if (dup) {
      throw new AppError(
        `An active invoice already exists for ${student.rollNumber} under ${structure.code}`,
        409,
        'DUPLICATE_RESOURCE'
      );
    }
  }

  const invoiceDoc = await buildInvoiceDataForStudent(student, {
    structure,
    lineItems: payload.lineItems,
    academicYear: payload.academicYear,
    semester: payload.semester,
    dueDate: payload.dueDate,
    notes: payload.notes,
    actor
  });

  const created = await FeeInvoice.create(invoiceDoc);

  await recordAuditLog({
    actor,
    action: 'fee.invoice_create',
    entityType: 'FeeInvoice',
    entityId: created._id.toString(),
    summary: `Issued fee invoice ${created.invoiceNumber} for ${student.rollNumber} (${created.grossAmount})`,
    metadata: {
      invoiceNumber: created.invoiceNumber,
      studentId: student._id.toString(),
      rollNumber: student.rollNumber,
      grossAmount: created.grossAmount
    },
    req
  });

  await notifyFeeInvoicesCreated([created]);

  const populated = await FeeInvoice.findById(created._id).populate(INVOICE_POPULATE);
  return formatInvoice(populated);
}

export async function bulkCreateInvoices(payload, actor, req) {
  const structure = await findOrFail(FeeStructure, payload.feeStructure, 'Fee structure');
  const batch = await findOrFail(Batch, payload.batch, 'Batch');

  if (batch.course.toString() !== structure.course.toString()) {
    throw new AppError('Selected batch does not belong to the fee structure course', 400, 'VALIDATION_ERROR');
  }

  const studentFilter = {
    batch: batch._id,
    course: structure.course,
    academicStatus: 'active'
  };

  if (payload.section) {
    const section = await findOrFail(Section, payload.section, 'Section');
    if (section.batch.toString() !== batch._id.toString()) {
      throw new AppError('Selected section does not belong to the selected batch', 400, 'VALIDATION_ERROR');
    }
    studentFilter.section = section._id;
  }

  const students = await Student.find(studentFilter).lean();
  if (students.length === 0) {
    throw new AppError('No active students matched the selected batch/section', 404, 'NOT_FOUND');
  }

  const existingInvoices = await FeeInvoice.find({
    feeStructure: structure._id,
    student: { $in: students.map((s) => s._id) },
    status: { $ne: 'cancelled' }
  })
    .select('student')
    .lean();
  const alreadyInvoicedSet = new Set(existingInvoices.map((i) => i.student.toString()));

  const toCreate = [];
  let skippedCount = 0;

  for (const stu of students) {
    if (alreadyInvoicedSet.has(stu._id.toString())) {
      skippedCount += 1;
      continue;
    }
    const doc = await buildInvoiceDataForStudent(stu, {
      structure,
      academicYear: structure.academicYear,
      semester: payload.semester ?? structure.semester ?? stu.currentSemester,
      dueDate: payload.dueDate,
      notes: payload.notes,
      actor
    });
    toCreate.push(doc);
  }

  const createdInvoices = toCreate.length > 0 ? await FeeInvoice.insertMany(toCreate) : [];

  await recordAuditLog({
    actor,
    action: 'fee.invoice_bulk_create',
    entityType: 'FeeStructure',
    entityId: structure._id.toString(),
    summary: `Bulk issued ${createdInvoices.length} invoice(s) for ${structure.code} (skipped ${skippedCount} existing)`,
    metadata: {
      structureCode: structure.code,
      batchId: batch._id.toString(),
      createdCount: createdInvoices.length,
      skippedCount
    },
    req
  });

  if (createdInvoices.length > 0) {
    await notifyFeeInvoicesCreated(createdInvoices);
  }

  return {
    totalStudents: students.length,
    createdCount: createdInvoices.length,
    skippedCount
  };
}

export async function applyFeeWaiver(invoiceId, { amount, reason }, actor, req) {
  const invoice = await findOrFail(FeeInvoice, invoiceId, 'Fee invoice');

  if (invoice.status === 'cancelled') {
    throw new AppError('Cannot apply a fee waiver to a cancelled invoice', 409, 'INVALID_STATE');
  }
  if (invoice.status === 'waived' || invoice.outstandingAmount <= 0) {
    throw new AppError('Invoice has no remaining outstanding dues to waive', 409, 'INVALID_STATE');
  }

  const waiverAmt = roundCurrency(amount);
  if (waiverAmt > invoice.outstandingAmount) {
    throw new AppError(
      `Waiver amount (${waiverAmt}) cannot exceed outstanding dues (${invoice.outstandingAmount})`,
      400,
      'VALIDATION_ERROR'
    );
  }

  invoice.waivers.push({
    amount: waiverAmt,
    reason,
    grantedBy: actor._id,
    grantedByRole: actor.role,
    grantedAt: new Date()
  });

  invoice.waiverAmount = roundCurrency(invoice.waiverAmount + waiverAmt);
  invoice.outstandingAmount = Math.max(0, roundCurrency(invoice.grossAmount - invoice.waiverAmount));
  if (invoice.outstandingAmount === 0) {
    invoice.status = 'waived';
  }

  await invoice.save();

  await recordAuditLog({
    actor,
    action: 'fee.waiver_apply',
    entityType: 'FeeInvoice',
    entityId: invoice._id.toString(),
    summary: `Applied waiver of ${waiverAmt} on invoice ${invoice.invoiceNumber} (remaining dues: ${invoice.outstandingAmount})`,
    metadata: {
      invoiceNumber: invoice.invoiceNumber,
      waiverAmount: waiverAmt,
      totalWaiverAmount: invoice.waiverAmount,
      outstandingAmount: invoice.outstandingAmount,
      reason
    },
    req
  });

  const latestWaiver = invoice.waivers[invoice.waivers.length - 1];
  await notifyFeeWaiverApplied({ invoice, waiver: latestWaiver });

  const populated = await FeeInvoice.findById(invoice._id).populate(INVOICE_POPULATE);
  return formatInvoice(populated);
}

export async function cancelFeeInvoice(invoiceId, { reason }, actor, req) {
  const invoice = await findOrFail(FeeInvoice, invoiceId, 'Fee invoice');
  if (invoice.status === 'cancelled') {
    throw new AppError('Invoice is already cancelled', 409, 'INVALID_STATE');
  }

  invoice.status = 'cancelled';
  invoice.cancelledBy = actor._id;
  invoice.cancelledAt = new Date();
  invoice.cancelReason = reason || '';
  await invoice.save();

  await recordAuditLog({
    actor,
    action: 'fee.invoice_cancel',
    entityType: 'FeeInvoice',
    entityId: invoice._id.toString(),
    summary: `Cancelled fee invoice ${invoice.invoiceNumber}`,
    metadata: { invoiceNumber: invoice.invoiceNumber, reason: reason || '' },
    req
  });

  const populated = await FeeInvoice.findById(invoice._id).populate(INVOICE_POPULATE);
  return formatInvoice(populated);
}

export async function syncOverdueInvoices(actor, req) {
  const cutoff = startOfTodayUtc();
  const result = await FeeInvoice.updateMany(
    {
      status: 'issued',
      outstandingAmount: { $gt: 0 },
      dueDate: { $lt: cutoff }
    },
    { $set: { status: 'overdue' } }
  );

  await recordAuditLog({
    actor,
    action: 'fee.overdue_sync',
    entityType: 'FeeInvoice',
    summary: `Synchronized overdue fee invoices (${result.modifiedCount} updated)`,
    metadata: { modifiedCount: result.modifiedCount },
    req
  });

  return { updatedCount: result.modifiedCount || 0 };
}

async function buildInvoiceFilter(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return null;

  const filter = {};
  if (query.department) filter.department = query.department;
  if (query.course) filter.course = query.course;
  if (query.batch) filter.batch = query.batch;
  if (query.academicYear) filter.academicYear = query.academicYear;

  if (query.status) {
    if (query.status === 'overdue') {
      filter.$or = [
        { status: 'overdue' },
        { status: 'issued', outstandingAmount: { $gt: 0 }, dueDate: { $lt: startOfTodayUtc() } }
      ];
    } else if (query.status === 'issued') {
      filter.status = 'issued';
      filter.dueDate = { $gte: startOfTodayUtc() };
    } else {
      filter.status = query.status;
    }
  } else if (query.overdueOnly === 'true') {
    filter.$or = [
      { status: 'overdue' },
      { status: 'issued', outstandingAmount: { $gt: 0 }, dueDate: { $lt: startOfTodayUtc() } }
    ];
  }

  if (scope.type === 'department') {
    if (query.department && query.department !== scope.departmentId) {
      return null;
    }
    filter.department = scope.departmentId;
  } else if (scope.type === 'staff') {
    return null;
  } else if (scope.type === 'students') {
    if (query.student && !scope.studentIds.includes(query.student)) {
      return null;
    }
    filter.student = query.student || { $in: scope.studentIds };
  } else if (query.student) {
    filter.student = query.student;
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    const matchingStudents = await Student.find({
      $or: [{ rollNumber: regex }, { admissionNumber: regex }]
    })
      .select('_id')
      .lean();
    const stuIds = matchingStudents.map((s) => s._id);

    const searchClause = {
      $or: [
        { invoiceNumber: regex },
        { notes: regex },
        ...(stuIds.length > 0 ? [{ student: { $in: stuIds } }] : [])
      ]
    };

    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, searchClause];
      delete filter.$or;
    } else {
      filter.$or = searchClause.$or;
    }
  }

  return filter;
}

export async function listInvoices(query, user) {
  const filter = await buildInvoiceFilter(query, user);
  if (!filter) return emptyPaginated(query);

  const result = await listPaginated(FeeInvoice, filter, query, {
    sort: { dueDate: 1, createdAt: -1 },
    populate: INVOICE_POPULATE
  });

  return {
    ...result,
    items: result.items.map(formatInvoice)
  };
}

export async function getMyInvoices(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type !== 'students') return emptyPaginated(query);
  return listInvoices(query, user);
}

export async function getInvoiceById(id, user) {
  const invoice = await FeeInvoice.findById(id).populate(INVOICE_POPULATE);
  if (!invoice) {
    throw new AppError('Fee invoice not found', 404, 'NOT_FOUND');
  }

  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') {
    throw new AppError('You do not have permission to view this invoice', 403, 'FORBIDDEN');
  }
  if (scope.type === 'department') {
    const deptId = invoice.department?._id?.toString() || invoice.department?.toString();
    if (deptId !== scope.departmentId) {
      throw new AppError('You do not have permission to view this invoice', 403, 'FORBIDDEN');
    }
  }
  if (scope.type === 'students') {
    const stuId = invoice.student?._id?.toString() || invoice.student?.toString();
    if (!scope.studentIds.includes(stuId)) {
      throw new AppError('You do not have permission to view this invoice', 403, 'FORBIDDEN');
    }
  }

  return formatInvoice(invoice);
}

function emptyFeeSummary() {
  return {
    totalInvoices: 0,
    issuedCount: 0,
    overdueCount: 0,
    waivedCount: 0,
    cancelledCount: 0,
    totalGrossAmount: 0,
    totalWaiverAmount: 0,
    totalOutstandingDues: 0,
    totalOverdueDues: 0
  };
}

function toObjectId(value) {
  if (!value) return null;
  if (value instanceof mongoose.Types.ObjectId) return value;
  return mongoose.Types.ObjectId.isValid(String(value))
    ? new mongoose.Types.ObjectId(String(value))
    : value;
}

export async function getFeeSummary(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty' || scope.type === 'staff') {
    return emptyFeeSummary();
  }

  const match = {};
  if (query.academicYear) match.academicYear = query.academicYear;
  if (query.course) match.course = query.course;

  if (scope.type === 'department') {
    if (query.department && query.department !== scope.departmentId) {
      return emptyFeeSummary();
    }
    match.department = scope.departmentId;
  } else if (scope.type === 'students') {
    match.student = { $in: scope.studentIds };
    if (query.department) {
      match.department = query.department;
    }
  } else if (query.department) {
    match.department = query.department;
  }

  const cutoff = startOfTodayUtc();
  const canAggregate =
    mongoose.connection.readyState === 1 || FeeInvoice.aggregate !== mongoose.Model.aggregate;

  if (canAggregate) {
    const aggMatch = { ...match };
    if (aggMatch.department) aggMatch.department = toObjectId(aggMatch.department);
    if (aggMatch.course) aggMatch.course = toObjectId(aggMatch.course);
    if (aggMatch.student?.$in) {
      aggMatch.student = { $in: aggMatch.student.$in.map(toObjectId) };
    }

    const overdueCond = {
      $and: [
        { $ne: ['$status', 'cancelled'] },
        { $gt: ['$outstandingAmount', 0] },
        { $or: [{ $eq: ['$status', 'overdue'] }, { $lt: ['$dueDate', cutoff] }] }
      ]
    };

    const [row] = await FeeInvoice.aggregate([
      { $match: aggMatch },
      {
        $group: {
          _id: null,
          cancelledCount: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
          totalInvoices: { $sum: { $cond: [{ $ne: ['$status', 'cancelled'] }, 1, 0] } },
          totalGrossAmount: {
            $sum: { $cond: [{ $ne: ['$status', 'cancelled'] }, '$grossAmount', 0] }
          },
          totalWaiverAmount: {
            $sum: { $cond: [{ $ne: ['$status', 'cancelled'] }, '$waiverAmount', 0] }
          },
          totalOutstandingDues: {
            $sum: { $cond: [{ $ne: ['$status', 'cancelled'] }, '$outstandingAmount', 0] }
          },
          waivedCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ['$status', 'cancelled'] },
                    { $or: [{ $eq: ['$status', 'waived'] }, { $lte: ['$outstandingAmount', 0] }] }
                  ]
                },
                1,
                0
              ]
            }
          },
          overdueCount: { $sum: { $cond: [overdueCond, 1, 0] } },
          totalOverdueDues: { $sum: { $cond: [overdueCond, '$outstandingAmount', 0] } },
          issuedCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ['$status', 'cancelled'] },
                    { $gt: ['$outstandingAmount', 0] },
                    { $not: [overdueCond] }
                  ]
                },
                1,
                0
              ]
            }
          }
        }
      }
    ]);

    if (!row) return emptyFeeSummary();

    return {
      totalInvoices: Number(row.totalInvoices || 0),
      issuedCount: Number(row.issuedCount || 0),
      overdueCount: Number(row.overdueCount || 0),
      waivedCount: Number(row.waivedCount || 0),
      cancelledCount: Number(row.cancelledCount || 0),
      totalGrossAmount: roundCurrency(row.totalGrossAmount || 0),
      totalWaiverAmount: roundCurrency(row.totalWaiverAmount || 0),
      totalOutstandingDues: roundCurrency(row.totalOutstandingDues || 0),
      totalOverdueDues: roundCurrency(row.totalOverdueDues || 0)
    };
  }

  const invoices = await FeeInvoice.find(match).lean();
  const summary = emptyFeeSummary();

  for (const inv of invoices) {
    if (inv.status === 'cancelled') {
      summary.cancelledCount += 1;
      continue;
    }

    summary.totalInvoices += 1;
    summary.totalGrossAmount = roundCurrency(summary.totalGrossAmount + Number(inv.grossAmount || 0));
    summary.totalWaiverAmount = roundCurrency(summary.totalWaiverAmount + Number(inv.waiverAmount || 0));
    summary.totalOutstandingDues = roundCurrency(
      summary.totalOutstandingDues + Number(inv.outstandingAmount || 0)
    );

    const overdue =
      inv.status === 'overdue' ||
      (inv.status === 'issued' && Number(inv.outstandingAmount || 0) > 0 && new Date(inv.dueDate) < cutoff);

    if (inv.status === 'waived' || Number(inv.outstandingAmount || 0) === 0) {
      summary.waivedCount += 1;
    } else if (overdue) {
      summary.overdueCount += 1;
      summary.totalOverdueDues = roundCurrency(
        summary.totalOverdueDues + Number(inv.outstandingAmount || 0)
      );
    } else {
      summary.issuedCount += 1;
    }
  }

  return summary;
}
