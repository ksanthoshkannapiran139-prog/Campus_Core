import mongoose from 'mongoose';
import { ASSESSMENT_TYPES } from '../utils/gradeCalculator.js';

export const EXAMINATION_TYPES = [
  'cia1',
  'cia2',
  'model_practical',
  'main_practical',
  'end_semester',
  'semester_compiled'
];
export const EXAMINATION_STATUSES = ['scheduled', 'ongoing', 'completed', 'published'];

const examScheduleSchema = new mongoose.Schema({
  subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
  paperCategory: { type: String, required: true, enum: ['theory', 'practical'] },
  allowedAssessments: [{ type: String, enum: ASSESSMENT_TYPES }],
  examDate: { type: Date, default: null },
  startTime: { type: String, trim: true, default: '', maxlength: 5 },
  endTime: { type: String, trim: true, default: '', maxlength: 5 },
  room: { type: String, trim: true, default: '', maxlength: 50 },
  maxMarks: { type: Number, required: true, default: 100 },
  passMarks: { type: Number, required: true, default: 30 }
}, { _id: false });

const examinationSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 150 },
  code: { type: String, required: true, trim: true, uppercase: true, unique: true, maxlength: 30 },
  examType: { type: String, required: true, enum: EXAMINATION_TYPES, default: 'semester_compiled' },
  academicYear: { type: String, required: true, trim: true, maxlength: 20 },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true, index: true },
  semester: { type: Number, required: true, min: 1, max: 20 },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  status: { type: String, required: true, enum: EXAMINATION_STATUSES, default: 'scheduled', index: true },
  requireInternalAssessmentPass: { type: Boolean, default: false },
  schedules: { type: [examScheduleSchema], default: [] },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true, collection: 'examinations' });

examinationSchema.index({ batch: 1, semester: 1 });

export const Examination = mongoose.model('Examination', examinationSchema);
