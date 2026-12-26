import { apiClient } from './apiClient.js';

export async function globalSearch({ q, types, page = 1, limit = 5 }) {
  const params = {
    q: String(q || '').trim(),
    page,
    limit
  };
  if (types && types.length > 0) {
    params.types = Array.isArray(types) ? types.join(',') : types;
  }
  const response = await apiClient.get('/search', { params });
  return response.data.data;
}
