import bcrypt from 'bcrypt';
import mongoose from 'mongoose';

export const USER_ROLES = ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent'];
export const DISCONTINUED_USER_ROLES = ['principal'];
export const PERSISTED_USER_ROLES = [...USER_ROLES, ...DISCONTINUED_USER_ROLES];

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, required: true, enum: PERSISTED_USER_ROLES, index: true },
  isActive: { type: Boolean, default: true, index: true },
  lastLoginAt: { type: Date, default: null }
}, { timestamps: true, collection: 'users' });

userSchema.methods.verifyPassword = function verifyPassword(password) {
  return bcrypt.compare(password, this.passwordHash);
};

userSchema.methods.setPassword = async function setPassword(password) {
  this.passwordHash = await bcrypt.hash(password, 12);
};

userSchema.pre('save', async function hashPasswordBeforeSave() {
  if (!this.isModified('passwordHash')) return;
  if (this.passwordHash.startsWith('$2b$') || this.passwordHash.startsWith('$2a$')) return;
  this.passwordHash = await bcrypt.hash(this.passwordHash, 12);
});

export const User = mongoose.model('User', userSchema);
