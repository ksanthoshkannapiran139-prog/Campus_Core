import mongoose from 'mongoose';

export const PARENT_RELATIONSHIPS = ['father', 'mother', 'guardian'];
export const MAPPING_VERIFICATION_STATUSES = ['pending', 'verified', 'rejected'];

const parentStudentMappingSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  relationship: { type: String, required: true, enum: PARENT_RELATIONSHIPS },
  verificationStatus: {
    type: String,
    required: true,
    enum: MAPPING_VERIFICATION_STATUSES,
    default: 'pending'
  },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  verifiedAt: { type: Date, default: null },
  remarks: { type: String, trim: true, default: '', maxlength: 250 },
  isPrimary: { type: Boolean, default: false }
}, { _id: true });

const parentSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  phone: { type: String, trim: true, default: '', maxlength: 20 },
  alternatePhone: { type: String, trim: true, default: '', maxlength: 20 },
  occupation: { type: String, trim: true, default: '', maxlength: 100 },
  address: { type: String, trim: true, default: '', maxlength: 300 },
  linkedStudents: { type: [parentStudentMappingSchema], default: [] }
}, { timestamps: true, collection: 'parents' });

parentSchema.index({ 'linkedStudents.student': 1 });

export const Parent = mongoose.model('Parent', parentSchema);
