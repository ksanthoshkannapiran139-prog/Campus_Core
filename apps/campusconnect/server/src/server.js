import http from 'http';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
import { createApp } from './app.js';
import { connectDatabase } from './config/database.js';
import { attachSocketServer } from './socket/socketServer.js';
import { validateStorageConfiguration } from './storage/storageProvider.js';

function validateEnvironment() {
  const required = ['MONGO_URI', 'JWT_ACCESS_SECRET'];
  const missing = required.filter((name) => {
    const val = process.env[name];
    return !val || val.includes('<');
  });

  if (missing.length > 0) {
    throw new Error(
      `Missing CampusConnect configuration: ${missing.join(', ')}. Configure apps/campusconnect/server/.env before starting.`
    );
  }

  validateStorageConfiguration();
}

async function startServer() {
  validateEnvironment();
  await connectDatabase();

  const { app, corsOriginValidator } = createApp();
  const httpServer = http.createServer(app);
  const socketContext = attachSocketServer(httpServer, { corsOriginValidator });

  app.set('io', socketContext.io);
  app.set('socketContext', socketContext);

  const port = Number(process.env.PORT) || 5200;
  httpServer.listen(port, () => {
    console.log(`CampusConnect server listening on port ${port}`);
  });

  let isShuttingDown = false;
  async function shutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`Received ${signal}. Shutting down CampusConnect cleanly...`);

    const forceTimer = setTimeout(() => {
      console.error('CampusConnect shutdown timed out; forcing exit.');
      process.exit(1);
    }, 10000);
    forceTimer.unref();

    try {
      await new Promise((resolve) => socketContext.io.close(() => resolve()));
      await new Promise((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
        if (typeof httpServer.closeIdleConnections === 'function') {
          httpServer.closeIdleConnections();
        }
      });
      if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.close(false);
      }
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (error) {
      clearTimeout(forceTimer);
      console.error('Error shutting down CampusConnect:', error?.message || error);
      process.exit(1);
    }
  }

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
