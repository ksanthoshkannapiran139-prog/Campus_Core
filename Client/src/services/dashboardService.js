import { apiClient } from './apiClient.js';

export async function getDashboardSummary() {
  const response = await apiClient.get('/dashboard/summary');
  return response.data.data;
}

export async function getSuperAdminAnalytics(range = '30d') {
  const response = await apiClient.get('/dashboard/super-admin/analytics', {
    params: { range }
  });
  return response.data.data;
}
