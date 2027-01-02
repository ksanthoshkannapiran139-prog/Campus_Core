import { createLocalStorageProvider, resolveLocalStorageRoot } from './localStorageProvider.js';
import { AppError } from '../utils/appError.js';

const KNOWN_STORAGE_PROVIDERS = new Set(['local', 's3', 'cloudinary']);
const REGISTERED_ADAPTERS = {
  local: () => createLocalStorageProvider()
};

let customTestProvider = null;

export function resolveConfiguredProviderName(explicitProviderName) {
  if (explicitProviderName !== undefined && explicitProviderName !== null) {
    const normalizedExplicit = String(explicitProviderName).trim().toLowerCase();
    if (!KNOWN_STORAGE_PROVIDERS.has(normalizedExplicit)) {
      throw new AppError(
        `Unknown storage provider '${normalizedExplicit}'`,
        500,
        'STORAGE_CONFIG_ERROR'
      );
    }
    return normalizedExplicit;
  }

  const envProvider = process.env.FILE_STORAGE_PROVIDER?.trim();
  if (process.env.NODE_ENV === 'production' && !envProvider) {
    throw new AppError(
      'FILE_STORAGE_PROVIDER must be explicitly configured in production',
      500,
      'STORAGE_CONFIG_ERROR'
    );
  }

  const effective = (envProvider || 'local').toLowerCase();
  if (!KNOWN_STORAGE_PROVIDERS.has(effective)) {
    throw new AppError(
      `Unknown FILE_STORAGE_PROVIDER '${effective}'. Allowed providers: local, s3, cloudinary`,
      500,
      'STORAGE_CONFIG_ERROR'
    );
  }
  return effective;
}

export function validateStorageConfiguration() {
  const providerName = resolveConfiguredProviderName();
  if (!REGISTERED_ADAPTERS[providerName]) {
    throw new AppError(
      `Configured storage provider '${providerName}' is not available in this environment`,
      501,
      'STORAGE_PROVIDER_UNAVAILABLE'
    );
  }
  if (providerName === 'local') {
    resolveLocalStorageRoot();
  }
  return providerName;
}

export function getStorageProvider(explicitProviderName) {
  if (customTestProvider && (!explicitProviderName || explicitProviderName === customTestProvider.providerName)) {
    return customTestProvider;
  }

  const providerName = resolveConfiguredProviderName(explicitProviderName);
  const factory = REGISTERED_ADAPTERS[providerName];
  if (!factory) {
    throw new AppError(
      `Storage provider '${providerName}' is not available in this environment`,
      501,
      'STORAGE_PROVIDER_UNAVAILABLE'
    );
  }
  return factory();
}

export function setStorageProviderForTesting(provider) {
  customTestProvider = provider;
}

export function resetStorageProvider() {
  customTestProvider = null;
}
