import { AppError } from '../utils/appError.js';
import { createLocalStorageProvider, resolveLocalStorageRoot } from './localStorageProvider.js';

export function validateStorageConfiguration() {
  const provider = (process.env.FILE_STORAGE_PROVIDER || 'local').trim().toLowerCase();
  if (provider !== 'local') {
    throw new AppError(
      `Unsupported FILE_STORAGE_PROVIDER '${provider}'. Only 'local' private storage is currently configured.`,
      500,
      'STORAGE_CONFIG_ERROR'
    );
  }
  resolveLocalStorageRoot();
  return provider;
}

let cachedProvider = null;

export function getStorageProvider() {
  validateStorageConfiguration();
  if (!cachedProvider) {
    cachedProvider = createLocalStorageProvider();
  }
  return cachedProvider;
}
