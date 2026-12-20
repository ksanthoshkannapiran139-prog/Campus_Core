import mongoose from 'mongoose';

export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused'];

const attendanceRecordSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  status: { type: String, required: true, enum: ATTENDANCE_STATUSES },
  remarks: { type: String, trim: true, default: '', maxlength: 200 }
}, { _id: false });

const attendanceSchema = new mongoose.Schema({
  date: { type: Date, required: true, index: true },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true, index: true },
  section: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', required: true, index: true },
  subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true, index: true },
  periodNumber: { type: Number, required: true, min: 1, max: 12 },
  markedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  isLocked: { type: Boolean, default: false, index: true },
  lockedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  lockedAt: { type: Date, default: null },
  records: { type: [attendanceRecordSchema], required: true, default: [] }
}, { timestamps: true, collection: 'attendance' });

attendanceSchema.index({ section: 1, subject: 1, date: 1, periodNumber: 1 }, { unique: true });
attendanceSchema.index({ 'records.student': 1, date: -1 });

export const Attendance = mongoose.model('Attendance', attendanceSchema);
