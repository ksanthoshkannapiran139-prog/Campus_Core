import mongoose from 'mongoose';

export const EMPLOYMENT_STATUSES = ['active', 'on_leave', 'inactive'];

const staffSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  employeeId: { type: String, required: true, trim: true, uppercase: true, unique: true, maxlength: 30 },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  designation: { type: String, required: true, trim: true, maxlength: 100 },
  qualification: { type: String, trim: true, default: '', maxlength: 150 },
  specialization: { type: String, trim: true, default: '', maxlength: 150 },
  phone: { type: String, trim: true, default: '', maxlength: 20 },
  joiningDate: { type: Date, default: null },
  assignedSubjects: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Subject' }],
  employmentStatus: { type: String, required: true, enum: EMPLOYMENT_STATUSES, default: 'active', index: true }
}, { timestamps: true, collection: 'staff' });

staffSchema.index({ department: 1, employmentStatus: 1 });

export const Staff = mongoose.model('Staff', staffSchema);
