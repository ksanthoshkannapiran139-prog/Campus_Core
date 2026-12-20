import mongoose from 'mongoose';

export const DAYS_OF_WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const timetableSchema = new mongoose.Schema({
  academicYear: { type: String, required: true, trim: true, maxlength: 20 },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true, index: true },
  section: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', required: true, index: true },
  semester: { type: Number, required: true, min: 1, max: 20 },
  dayOfWeek: { type: String, required: true, enum: DAYS_OF_WEEK, index: true },
  periodNumber: { type: Number, required: true, min: 1, max: 12 },
  startTime: { type: String, required: true, trim: true, maxlength: 5 },
  endTime: { type: String, required: true, trim: true, maxlength: 5 },
  subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true, index: true },
  faculty: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true, index: true },
  room: { type: String, trim: true, default: '', maxlength: 50 },
  isActive: { type: Boolean, default: true, index: true }
}, { timestamps: true, collection: 'timetables' });

timetableSchema.index({ section: 1, academicYear: 1, dayOfWeek: 1, periodNumber: 1 });
timetableSchema.index({ faculty: 1, academicYear: 1, dayOfWeek: 1, periodNumber: 1 });

export const Timetable = mongoose.model('Timetable', timetableSchema);
