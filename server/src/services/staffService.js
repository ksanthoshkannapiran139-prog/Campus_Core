import { Staff } from '../models/staffModel.js';
import { Department } from '../models/departmentModel.js';
import { Subject } from '../models/subjectModel.js';
import { User } from '../models/userModel.js';
import { AppError } from '../utils/appError.js';
import { parseCsv, serializeCsv } from '../utils/csvUtils.js';
import { escapeRegex } from '../utils/pagination.js';
import {
  emptyPaginated,
  findOrFail,
  listPaginated,
  rethrowDuplicateError
} from '../utils/mongooseUtils.js';
import { getAcademicScope, getHodDepartmentId, getStaffProfileForUser } from '../utils/scopeUtils.js';
import { recordAuditLog } from './auditService.js';
import { createUserWithProfile } from './userOnboardingService.js';
import { createStaffSchema } from '../validators/peopleValidator.js';

const STAFF_POPULATE = [
  { path: 'user', select: 'name email role isActive lastLoginAt' },
  { path: 'department', select: 'name code' },
  { path: 'assignedSubjects', select: 'name code semester' }
];

async function validateAssignedSubjects(subjectIds, departmentId) {
  if (!subjectIds || subjectIds.length === 0) return;
  const uniqueIds = [...new Set(subjectIds.map((id) => id.toString()))];
  const subjects = await Subject.find({ _id: { $in: uniqueIds } })
    .select('department name code')
    .lean();
  if (subjects.length !== uniqueIds.length) {
    throw new AppError('One or more assigned subjects do not exist', 400, 'VALIDATION_ERROR');
  }
  if (departmentId) {
    const targetDeptId = departmentId.toString();
    const mismatched = subjects.find((sub) => sub.department?.toString() !== targetDeptId);
    if (mismatched) {
      throw new AppError(
        `Assigned subject ${mismatched.code || mismatched.name || mismatched._id} does not belong to the selected department`,
        400,
        'VALIDATION_ERROR'
      );
    }
  }
}

async function buildStaffFilter(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return null;

  const filter = {};
  if (query.department) filter.department = query.department;
  if (query.employmentStatus) filter.employmentStatus = query.employmentStatus;

  if (scope.type === 'department') {
    if (query.department && query.department !== scope.departmentId) {
      return null;
    }
    filter.department = scope.departmentId;
  } else if (scope.type === 'staff') {
    filter._id = scope.staffId;
  } else if (scope.type === 'students') {
    return null;
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    const matchedUsers = await User.find({
      role: { $in: ['staff', 'hod'] },
      $or: [{ name: regex }, { email: regex }]
    }).select('_id').lean();
    filter.$or = [
      { employeeId: regex },
      { designation: regex },
      { user: { $in: matchedUsers.map((u) => u._id) } }
    ];
  }

  return filter;
}

export async function listStaff(query, user) {
  const filter = await buildStaffFilter(query, user);
  if (!filter) return emptyPaginated(query);

  return listPaginated(Staff, filter, query, {
    sort: { employeeId: 1 },
    populate: STAFF_POPULATE
  });
}

export async function getMyStaffProfile(user) {
  const staff = await Staff.findOne({ user: user._id }).populate(STAFF_POPULATE);
  if (!staff) {
    throw new AppError('Staff profile not found for this account', 404, 'NOT_FOUND');
  }
  return staff;
}

export async function getStaffById(id, user) {
  const staff = await Staff.findById(id).populate(STAFF_POPULATE);
  if (!staff) {
    throw new AppError('Staff member not found', 404, 'NOT_FOUND');
  }

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (staff.department._id.toString() !== hodDeptId) {
      throw new AppError('You do not have permission to view this staff member', 403, 'FORBIDDEN');
    }
  } else if (user.role === 'staff') {
    const self = await getStaffProfileForUser(user._id);
    if (!self || self._id.toString() !== id) {
      throw new AppError('You do not have permission to view this staff member', 403, 'FORBIDDEN');
    }
  }

  return staff;
}

export async function createStaff(payload) {
  await findOrFail(Department, payload.department, 'Department');
  await validateAssignedSubjects(payload.assignedSubjects, payload.department);

  const normalizedEmployeeId = payload.employeeId.toUpperCase();
  const existingEmp = await Staff.exists({ employeeId: normalizedEmployeeId });
  if (existingEmp) {
    throw new AppError('A staff member with this employee ID already exists', 409, 'DUPLICATE_RESOURCE');
  }

  const { profile } = await createUserWithProfile(
    {
      name: payload.name,
      email: payload.email,
      password: payload.password,
      role: payload.role || 'staff'
    },
    async (user) => {
      try {
        return await Staff.create({
          user: user._id,
          employeeId: normalizedEmployeeId,
          department: payload.department,
          designation: payload.designation,
          qualification: payload.qualification || '',
          specialization: payload.specialization || '',
          phone: payload.phone || '',
          joiningDate: payload.joiningDate || null,
          assignedSubjects: payload.assignedSubjects || [],
          employmentStatus: payload.employmentStatus || 'active'
        });
      } catch (error) {
        rethrowDuplicateError(error, 'A staff member with this employee ID already exists');
      }
    }
  );

  return Staff.findById(profile._id).populate(STAFF_POPULATE);
}

export async function attachStaffProfile(payload, actor = null, req = null) {
  const user = await findOrFail(User, payload.userId, 'User');
  if (!['staff', 'hod'].includes(user.role)) {
    throw new AppError(
      `Cannot attach a staff profile to user with role '${user.role}'`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const existingProfile = await Staff.exists({ user: user._id });
  if (existingProfile) {
    throw new AppError('A staff profile already exists for this user', 409, 'DUPLICATE_RESOURCE');
  }

  await findOrFail(Department, payload.department, 'Department');
  await validateAssignedSubjects(payload.assignedSubjects, payload.department);

  const normalizedEmployeeId = payload.employeeId.toUpperCase();
  const existingEmp = await Staff.exists({ employeeId: normalizedEmployeeId });
  if (existingEmp) {
    throw new AppError('A staff member with this employee ID already exists', 409, 'DUPLICATE_RESOURCE');
  }

  let profile;
  try {
    profile = await Staff.create({
      user: user._id,
      employeeId: normalizedEmployeeId,
      department: payload.department,
      designation: payload.designation,
      qualification: payload.qualification || '',
      specialization: payload.specialization || '',
      phone: payload.phone || '',
      joiningDate: payload.joiningDate || null,
      assignedSubjects: payload.assignedSubjects || [],
      employmentStatus: payload.employmentStatus || 'active'
    });
  } catch (error) {
    rethrowDuplicateError(error, 'A staff profile already exists for this user or employee ID');
  }

  await recordAuditLog({
    actor,
    action: 'staff.profile_attach',
    entityType: 'Staff',
    entityId: profile._id.toString(),
    summary: `Attached ${user.role} staff profile ${normalizedEmployeeId} to ${user.email}`,
    metadata: {
      userId: user._id.toString(),
      employeeId: normalizedEmployeeId,
      departmentId: payload.department.toString()
    },
    req
  });

  return Staff.findById(profile._id).populate(STAFF_POPULATE);
}

export async function updateStaff(id, payload, user) {
  const staff = await findOrFail(Staff, id, 'Staff');

  if (user?.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (staff.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only update staff within their assigned department', 403, 'FORBIDDEN');
    }
    if (payload.department && payload.department !== hodDeptId) {
      throw new AppError('HOD cannot reassign staff to another department', 403, 'FORBIDDEN');
    }
  }

  if (payload.department) {
    await findOrFail(Department, payload.department, 'Department');
  }
  const effectiveDepartment = payload.department || staff.department;
  const subjectsToValidate =
    payload.assignedSubjects !== undefined
      ? payload.assignedSubjects
      : payload.department
        ? staff.assignedSubjects
        : null;
  if (subjectsToValidate && subjectsToValidate.length > 0) {
    await validateAssignedSubjects(subjectsToValidate, effectiveDepartment);
  }

  if (payload.name) {
    await User.updateOne({ _id: staff.user }, { $set: { name: payload.name } });
  }

  const { name, ...profileUpdates } = payload;
  Object.assign(staff, profileUpdates);
  await staff.save();

  return Staff.findById(staff._id).populate(STAFF_POPULATE);
}

export async function exportStaffCsv(query, user) {
  const filter = await buildStaffFilter(query, user);
  const items = filter
    ? await Staff.find(filter).sort({ employeeId: 1 }).populate(STAFF_POPULATE).lean()
    : [];

  const headers = [
    'employeeId',
    'name',
    'email',
    'role',
    'departmentCode',
    'departmentName',
    'designation',
    'qualification',
    'phone',
    'employmentStatus'
  ];

  const rows = items.map((item) => ({
    employeeId: item.employeeId,
    name: item.user?.name || '',
    email: item.user?.email || '',
    role: item.user?.role || '',
    departmentCode: item.department?.code || '',
    departmentName: item.department?.name || '',
    designation: item.designation,
    qualification: item.qualification || '',
    phone: item.phone || '',
    employmentStatus: item.employmentStatus
  }));

  return serializeCsv(headers, rows);
}

export async function importStaffCsv(csvText) {
  let parsed;
  try {
    parsed = parseCsv(csvText);
  } catch (error) {
    throw new AppError(error.message, 400, 'VALIDATION_ERROR');
  }

  const requiredHeaders = ['name', 'email', 'password', 'employeeId', 'departmentCode', 'designation'];
  const missingHeaders = requiredHeaders.filter((h) => !parsed.headers.includes(h));
  if (missingHeaders.length > 0 || parsed.rows.length === 0) {
    throw new AppError(
      missingHeaders.length > 0
        ? `Missing required CSV headers: ${missingHeaders.join(', ')}`
        : 'CSV file contains no data rows',
      400,
      'VALIDATION_ERROR'
    );
  }

  const departments = await Department.find({}).select('_id code').lean();
  const deptByCode = new Map(departments.map((d) => [d.code.toUpperCase(), d._id.toString()]));

  const imported = [];
  const errors = [];

  for (let index = 0; index < parsed.rows.length; index += 1) {
    const rowNumber = index + 2;
    const raw = parsed.rows[index];
    const identifier = raw.employeeId || raw.email || `row-${rowNumber}`;

    try {
      const deptId = deptByCode.get((raw.departmentCode || '').toUpperCase());
      if (!deptId) {
        throw new Error(`Department code '${raw.departmentCode || ''}' not found`);
      }

      const validated = createStaffSchema.safeParse({
        body: {
          name: raw.name,
          email: raw.email,
          password: raw.password,
          role: raw.role || 'staff',
          employeeId: raw.employeeId,
          department: deptId,
          designation: raw.designation,
          qualification: raw.qualification || undefined,
          specialization: raw.specialization || undefined,
          phone: raw.phone || undefined,
          employmentStatus: raw.employmentStatus || 'active'
        }
      });

      if (!validated.success) {
        throw new Error(validated.error.issues.map((i) => i.message).join('; '));
      }

      const created = await createStaff(validated.data.body);
      imported.push({
        row: rowNumber,
        id: created._id,
        employeeId: created.employeeId,
        email: created.user?.email
      });
    } catch (error) {
      errors.push({
        row: rowNumber,
        identifier,
        message: error.message
      });
    }
  }

  return {
    totalRows: parsed.rows.length,
    importedCount: imported.length,
    failedCount: errors.length,
    imported,
    errors
  };
}
