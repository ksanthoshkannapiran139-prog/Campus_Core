import { apiClient } from './apiClient.js';

function cleanParams(params = {}) {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
  );
}

export const notificationsApi = {
  list: async (params = {}) => {
    const response = await apiClient.get('/notifications', { params: cleanParams(params) });
    return {
      items: response.data.data.notifications || [],
      unreadCount: response.data.data.unreadCount ?? 0,
      meta: response.data.meta || { total: 0, page: 1, limit: 15, totalPages: 1 }
    };
  },
  getUnreadCount: async () => {
    const response = await apiClient.get('/notifications/unread-count');
    return response.data.data.unreadCount ?? 0;
  },
  markAsRead: async (id) => {
    const response = await apiClient.patch(`/notifications/${id}/read`);
    return response.data.data;
  },
  markAllAsRead: async () => {
    const response = await apiClient.patch('/notifications/read-all');
    return response.data.data;
  }
};
