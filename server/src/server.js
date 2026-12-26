import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from './config/database.js';
import { createApp } from './app.js';
import { validateStorageConfiguration } from './storage/storageProvider.js';

function validateEnvironment() {
  const required = ['MONGO_URI', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
  const missing = required.filter((name) => {
    const value = process.env[name];
    return !value || value.includes('<');
  });

  if (missing.length) {
    throw new Error(`Missing local configuration: ${missing.join(', ')}. Configure server/.env before starting.`);
  }

  validateStorageConfiguration();
}

async function startServer() {
  validateEnvironment();
  await connectDatabase();

  const app = createApp();
  const port = Number(process.env.PORT) || 5000;

  const httpServer = app.listen(port, () => {
    console.log(`CampusCore server listening on port ${port}`);
  });

  let isShuttingDown = false;

  async function shutdown(signal) {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;
    console.log(`Received ${signal}. Starting graceful shutdown...`);

    const forceTimer = setTimeout(() => {
      console.error('Graceful shutdown timed out; forcing exit.');
      process.exit(1);
    }, 10000);
    forceTimer.unref();

    try {
      await new Promise((resolve, reject) => {
        httpServer.close((err) => {
          if (err) return reject(err);
          return resolve();
        });
        if (typeof httpServer.closeIdleConnections === 'function') {
          httpServer.closeIdleConnections();
        }
      });

      if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.close(false);
      }

      clearTimeout(forceTimer);
      console.log('HTTP server and MongoDB connection closed cleanly.');
      process.exit(0);
    } catch (error) {
      clearTimeout(forceTimer);
      console.error('Error during graceful shutdown:', error?.message || error);
      process.exit(1);
    }
  }

  process.once('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    shutdown('SIGINT');
  });
}

startServer().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
