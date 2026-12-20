import mongoose from 'mongoose';
import { ASSESSMENT_TYPES } from '../utils/gradeCalculator.js';

const assessmentEntrySchema = new mongoose.Schema({
  marks: { type: Number, default: null, min: 0, max: 75 },
  maxMarks: { type: Number, default: 75 },
  passMark: { type: Number, default: 30 },
  isAbsent: { type: Boolean, default: false },
  assessmentStatus: {
    type: String,
    enum: ['pass', 'fail', 'absent', 'pending'],
    default: 'pending'
  },
  enteredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  updatedAt: { type: Date, default: null }
}, { _id: false });

const marksAuditEntrySchema = new mongoose.Schema({
  action: { type: String, required: true, enum: ['create', 'update', 'import'] },
  assessmentType: { type: String, required: true, enum: ASSESSMENT_TYPES },
  previousMarks: { type: Number, default: null },
  newMarks: { type: Number, default: null },
  previousAbsent: { type: Boolean, default: false },
  newAbsent: { type: Boolean, default: false },
  source: { type: String, required: true, enum: ['manual', 'excel_import'] },
  fileName: { type: String, default: '' },
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  performedAt: { type: Date, required: true, default: Date.now }
}, { _id: false });

const subjectResultSchema = new mongoose.Schema({
  subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
  paperCategory: { type: String, required: true, enum: ['theory', 'practical'] },
  credits: { type: Number, required: true, min: 0 },
  maxMarks: { type: Number, required: true, default: 100 },
  passMarks: { type: Number, required: true, default: 30 },
  assessments: {
    cia1: { type: assessmentEntrySchema, default: () => ({}) },
    cia2: { type: assessmentEntrySchema, default: () => ({}) },
    endSemester: { type: assessmentEntrySchema, default: () => ({}) },
    modelPractical: { type: assessmentEntrySchema, default: () => ({}) },
    mainPractical: { type: assessmentEntrySchema, default: () => ({}) }
  },
  internalMarks: { type: Number, default: null },
  externalMarks: { type: Number, default: null },
  totalMarks: { type: Number, default: null },
  percentage: { type: Number, default: null },
  grade: { type: String, default: null },
  gradePoint: { type: Number, default: null },
  subjectStatus: {
    type: String,
    enum: ['pass', 'fail', 'absent', 'incomplete'],
    default: 'incomplete'
  },
  auditHistory: { type: [marksAuditEntrySchema], default: [] }
}, { _id: false });

const resultSchema = new mongoose.Schema({
  examination: { type: mongoose.Schema.Types.ObjectId, ref: 'Examination', required: true, index: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true },
  section: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', required: true },
  semester: { type: Number, required: true },
  subjectResults: { type: [subjectResultSchema], default: [] },
  totalObtained: { type: Number, default: null },
  totalMaxMarks: { type: Number, default: null },
  aggregatePercentage: { type: Number, default: null },
  sgpa: { type: Number, default: null },
  overallGrade: { type: String, default: null },
  overallStatus: { type: String, enum: ['pass', 'fail', 'incomplete'], default: 'incomplete' },
  isPublished: { type: Boolean, default: false, index: true },
  publishedAt: { type: Date, default: null },
  publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true, collection: 'results' });

resultSchema.index({ examination: 1, student: 1 }, { unique: true });
resultSchema.index({ student: 1, isPublished: 1 });

export const Result = mongoose.model('Result', resultSchema);
