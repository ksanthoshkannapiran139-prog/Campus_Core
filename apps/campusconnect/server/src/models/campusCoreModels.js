import mongoose from 'mongoose';

export const USER_ROLES = ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent'];
export const DISCONTINUED_USER_ROLES = ['principal'];
export const PERSISTED_USER_ROLES = [...USER_ROLES, ...DISCONTINUED_USER_ROLES];

export const CC_NOTIFICATION_TYPES = [
  'result_published',
  'attendance_shortage',
  'parent_verification',
  'fee_invoice_created',
  'fee_waiver_applied',
  'cc_direct_message',
  'cc_group_message',
  'cc_group_invitation',
  'cc_incoming_call',
  'cc_missed_call'
];

function getOrCreateModel(name, schemaFactory) {
  if (mongoose.models[name]) {
    return mongoose.models[name];
  }
  return mongoose.model(name, schemaFactory());
}

export const User = getOrCreateModel('User', () =>
  new mongoose.Schema(
    {
      name: { type: String, required: true, trim: true, maxlength: 120 },
      email: { type: String, required: true, trim: true, lowercase: true, unique: true, maxlength: 254 },
      passwordHash: { type: String, required: true, select: false },
      role: { type: String, required: true, enum: PERSISTED_USER_ROLES, index: true },
      isActive: { type: Boolean, default: true, index: true },
      lastLoginAt: { type: Date, default: null }
    },
    { timestamps: true, collection: 'users' }
  )
);

export const Department = getOrCreateModel('Department', () =>
  new mongoose.Schema(
    {
      name: { type: String, required: true, trim: true },
      code: { type: String, required: true, trim: true, uppercase: true, unique: true },
      hod: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
      isActive: { type: Boolean, default: true }
    },
    { timestamps: true, collection: 'departments' }
  )
);

export const Section = getOrCreateModel('Section', () =>
  new mongoose.Schema(
    {
      name: { type: String, required: true, trim: true, uppercase: true },
      department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
      course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
      batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true },
      semester: { type: Number, required: true },
      classAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
      isActive: { type: Boolean, default: true }
    },
    { timestamps: true, collection: 'sections' }
  )
);

export const Staff = getOrCreateModel('Staff', () =>
  new mongoose.Schema(
    {
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
      employeeId: { type: String, required: true, trim: true, uppercase: true },
      department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
      designation: { type: String, required: true, trim: true },
      assignedSubjects: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Subject' }],
      employmentStatus: { type: String, enum: ['active', 'on_leave', 'inactive'], default: 'active' }
    },
    { timestamps: true, collection: 'staff' }
  )
);

export const Student = getOrCreateModel('Student', () =>
  new mongoose.Schema(
    {
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
      rollNumber: { type: String, required: true, trim: true, uppercase: true },
      admissionNumber: { type: String, required: true, trim: true, uppercase: true },
      department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
      course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
      batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true },
      section: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', required: true },
      currentSemester: { type: Number, required: true },
      academicStatus: { type: String, enum: ['active', 'graduated', 'suspended', 'dropped'], default: 'active' }
    },
    { timestamps: true, collection: 'students' }
  )
);

export const Parent = getOrCreateModel('Parent', () =>
  new mongoose.Schema(
    {
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
      phone: { type: String, trim: true, default: '' },
      linkedStudents: [
        {
          student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
          relationship: { type: String, enum: ['father', 'mother', 'guardian'], required: true },
          verificationStatus: { type: String, enum: ['pending', 'verified', 'rejected'], default: 'pending' }
        }
      ]
    },
    { timestamps: true, collection: 'parents' }
  )
);

export const Subject = getOrCreateModel('Subject', () =>
  new mongoose.Schema(
    {
      name: { type: String, required: true, trim: true },
      code: { type: String, required: true, trim: true, uppercase: true },
      department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
      course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
      semester: { type: Number, required: true },
      isActive: { type: Boolean, default: true }
    },
    { timestamps: true, collection: 'subjects' }
  )
);

export const Timetable = getOrCreateModel('Timetable', () =>
  new mongoose.Schema(
    {
      department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
      course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
      batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true },
      section: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', required: true },
      semester: { type: Number, required: true },
      subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
      faculty: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
      isActive: { type: Boolean, default: true }
    },
    { timestamps: true, collection: 'timetables' }
  )
);

export const Notification = getOrCreateModel('Notification', () => {
  const schema = new mongoose.Schema(
    {
      recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
      type: { type: String, required: true, enum: CC_NOTIFICATION_TYPES, index: true },
      title: { type: String, required: true, trim: true, maxlength: 160 },
      message: { type: String, required: true, trim: true, maxlength: 500 },
      entityType: { type: String, trim: true, default: '', maxlength: 60 },
      entityId: { type: String, trim: true, default: '', maxlength: 80 },
      targetRoute: { type: String, trim: true, default: '', maxlength: 120 },
      eventKey: { type: String, required: true, trim: true, maxlength: 180 },
      isRead: { type: Boolean, default: false, index: true },
      readAt: { type: Date, default: null }
    },
    { timestamps: true, collection: 'notifications' }
  );
  schema.index({ recipient: 1, eventKey: 1 }, { unique: true });
  return schema;
});

export const AuditLog = getOrCreateModel('AuditLog', () =>
  new mongoose.Schema(
    {
      actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
      actorRole: { type: String, trim: true, default: 'system' },
      actorEmail: { type: String, trim: true, lowercase: true, default: '' },
      action: { type: String, required: true, trim: true, maxlength: 80, index: true },
      entityType: { type: String, required: true, trim: true, maxlength: 60 },
      entityId: { type: String, trim: true, default: '', maxlength: 80 },
      summary: { type: String, required: true, trim: true, maxlength: 400 },
      metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
      ipAddress: { type: String, trim: true, default: '' },
      userAgent: { type: String, trim: true, default: '' },
      status: { type: String, enum: ['success', 'failure'], default: 'success' }
    },
    { timestamps: true, collection: 'auditLogs' }
  )
);
