import { User } from '../models/userModel.js';
import { AppError } from '../utils/appError.js';
import { rethrowDuplicateError } from '../utils/mongooseUtils.js';

export async function createUserWithProfile({ name, email, password, role }, createProfileFn) {
  const normalizedEmail = email.toLowerCase();
  const existing = await User.exists({ email: normalizedEmail });
  if (existing) {
    throw new AppError('A user with this email already exists', 409, 'DUPLICATE_RESOURCE');
  }

  const user = new User({ name, email: normalizedEmail, role, isActive: true });
  await user.setPassword(password);

  try {
    await user.save();
  } catch (error) {
    rethrowDuplicateError(error, 'A user with this email already exists');
  }

  try {
    const profile = await createProfileFn(user);
    return { user, profile };
  } catch (error) {
    await User.deleteOne({ _id: user._id }).catch(() => {});
    throw error;
  }
}
