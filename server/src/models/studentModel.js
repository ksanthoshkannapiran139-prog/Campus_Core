import mongoose from 'mongoose';

export const ACADEMIC_STATUSES = ['active', 'graduated', 'suspended', 'dropped'];
export const GENDERS = ['male', 'female', 'other', ''];

const studentSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  rollNumber: { type: String, required: true, trim: true, uppercase: true, unique: true, maxlength: 30 },
  admissionNumber: { type: String, required: true, trim: true, uppercase: true, unique: true, maxlength: 30 },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true, index: true },
  section: { type: mongoose.Schema.Types.ObjectId, ref: 'Section', required: true, index: true },
  currentSemester: { type: Number, required: true, min: 1, max: 20 },
  dateOfBirth: { type: Date, default: null },
  gender: { type: String, enum: GENDERS, default: '' },
  phone: { type: String, trim: true, default: '', maxlength: 20 },
  address: { type: String, trim: true, default: '', maxlength: 300 },
  admissionDate: { type: Date, default: null },
  academicStatus: { type: String, required: true, enum: ACADEMIC_STATUSES, default: 'active', index: true }
}, { timestamps: true, collection: 'students' });

studentSchema.index({ batch: 1, section: 1 });
studentSchema.index({ department: 1, academicStatus: 1 });

export const Student = mongoose.model('Student', studentSchema);
