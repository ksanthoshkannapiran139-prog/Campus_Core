import mongoose from 'mongoose';
import { USER_ROLES } from './userModel.js';

export const CALENDAR_EVENT_TYPES = ['holiday', 'exam', 'academic', 'event', 'deadline'];

const academicEventSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 150 },
  description: { type: String, trim: true, default: '', maxlength: 1000 },
  eventType: { type: String, required: true, enum: CALENDAR_EVENT_TYPES, index: true },
  startDate: { type: Date, required: true, index: true },
  endDate: { type: Date, required: true, index: true },
  academicYear: { type: String, required: true, trim: true, maxlength: 20 },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
  targetRoles: { type: [{ type: String, enum: USER_ROLES }], default: USER_ROLES },
  isAllDay: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true, collection: 'academicCalendar' });

academicEventSchema.index({ startDate: 1, endDate: 1 });

export const AcademicEvent = mongoose.model('AcademicEvent', academicEventSchema);
