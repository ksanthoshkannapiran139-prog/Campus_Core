import 'dotenv/config';
import { connectDatabase } from './config/database.js';
import { createApp } from './app.js';

function validateEnvironment() {
  const required = ['MONGO_URI', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
  const missing = required.filter((name) => {
    const value = process.env[name];
    return !value || value.includes('<');
  });

  if (missing.length) {
    throw new Error(`Missing local configuration: ${missing.join(', ')}. Configure server/.env before starting.`);
  }
}

async function startServer() {
  validateEnvironment();
  await connectDatabase();

  const app = createApp();
  const port = Number(process.env.PORT) || 5000;

  app.listen(port, () => {
    console.log(`CampusCore server listening on port ${port}`);
  });
}

startServer().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
