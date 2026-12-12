import { apiClient } from './apiClient.js';

export async function login(email, password) {
  const response = await apiClient.post('/auth/login', { email, password });
  return response.data.data;
}

export async function refreshSession() {
  const response = await apiClient.post('/auth/refresh');
  return response.data.data;
}

export async function logout() {
  await apiClient.post('/auth/logout');
}

export async function getProfile() {
  const response = await apiClient.get('/auth/profile');
  return response.data.data.user;
}
