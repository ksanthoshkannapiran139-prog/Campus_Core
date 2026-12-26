import { apiClient } from './apiClient.js';

function cleanParams(params = {}) {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
  );
}

export const usersApi = {
  list: async (params = {}) => {
    const response = await apiClient.get('/users', { params: cleanParams(params) });
    return {
      items: response.data.data.users || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  getById: async (id) => {
    const response = await apiClient.get(`/users/${id}`);
    return response.data.data.user;
  },
  create: async (payload) => {
    const response = await apiClient.post('/users', payload);
    return response.data.data.user;
  },
  update: async (id, payload) => {
    const response = await apiClient.patch(`/users/${id}`, payload);
    return response.data.data.user;
  },
  updateStatus: async (id, isActive) => {
    const response = await apiClient.patch(`/users/${id}/status`, { isActive });
    return response.data.data.user;
  },
  remove: async (id) => {
    const response = await apiClient.delete(`/users/${id}`);
    return response.data.data;
  }
};
