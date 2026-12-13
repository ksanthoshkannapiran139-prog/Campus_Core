import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { USER_ROLES, User } from '../models/userModel.js';

const sampleUsers = [
  { name: 'Super Admin', email: 'superadmin@campuscore.test', role: 'super_admin' },
  { name: 'College Admin', email: 'admin@campuscore.test', role: 'admin' },
  { name: 'Principal', email: 'principal@campuscore.test', role: 'principal' },
  { name: 'HOD', email: 'hod@campuscore.test', role: 'hod' },
  { name: 'Staff', email: 'staff@campuscore.test', role: 'staff' },
  { name: 'Student', email: 'student@campuscore.test', role: 'student' },
  { name: 'Parent', email: 'parent@campuscore.test', role: 'parent' }
];

async function seedUsers() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Sample users cannot be seeded when NODE_ENV is production.');
  }

  const password = process.env.SEED_DEFAULT_PASSWORD;
  if (!password || password.includes('<') || password.length < 12) {
    throw new Error('Set a development-only SEED_DEFAULT_PASSWORD of at least 12 characters in server/.env.');
  }

  await connectDatabase();
  let created = 0;
  let skipped = 0;

  for (const sample of sampleUsers) {
    if (!USER_ROLES.includes(sample.role)) {
      throw new Error(`Invalid sample role configured for ${sample.email}.`);
    }

    const existing = await User.exists({ email: sample.email });
    if (existing) {
      console.log(`Skipped existing user: ${sample.email}`);
      skipped += 1;
      continue;
    }

    const user = new User(sample);
    await user.setPassword(password);
    await user.save();
    console.log(`Created user: ${sample.email} (${sample.role})`);
    created += 1;
  }

  console.log(`Seed summary: ${created} created, ${skipped} skipped.`);
}

seedUsers()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
