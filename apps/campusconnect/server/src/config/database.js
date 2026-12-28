import mongoose from 'mongoose';

export async function connectDatabase() {
  const mongoUri = process.env.MONGO_URI;

  if (!mongoUri || mongoUri.includes('<DB_PASSWORD>')) {
    throw new Error(
      'MONGO_URI is missing or contains an unresolved <DB_PASSWORD> placeholder. Configure apps/campusconnect/server/.env before starting.'
    );
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  console.log(`CampusConnect MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`);
}
