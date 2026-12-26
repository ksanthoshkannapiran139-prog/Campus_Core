import { apiClient } from './apiClient.js';

function cleanParams(params = {}) {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
  );
}

export const auditLogsApi = {
  list: async (params = {}) => {
    const response = await apiClient.get('/audit-logs', { params: cleanParams(params) });
    return {
      items: response.data.data.auditLogs || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  }
};
