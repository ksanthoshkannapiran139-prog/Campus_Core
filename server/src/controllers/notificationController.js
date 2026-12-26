import { asyncHandler } from '../utils/asyncHandler.js';
import {
  getUnreadNotificationCount,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead
} from '../services/notificationService.js';

export const notificationController = {
  list: asyncHandler(async (req, res) => {
    const result = await listUserNotifications(req.validated?.query || req.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Notifications retrieved',
      data: {
        notifications: result.items,
        unreadCount: result.unreadCount
      },
      meta: result.meta
    });
  }),

  getUnreadCount: asyncHandler(async (req, res) => {
    const data = await getUnreadNotificationCount(req.user);
    res.status(200).json({
      success: true,
      message: 'Unread notification count retrieved',
      data
    });
  }),

  markRead: asyncHandler(async (req, res) => {
    const data = await markNotificationRead(req.validated.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Notification marked as read',
      data
    });
  }),

  markAllRead: asyncHandler(async (req, res) => {
    const data = await markAllNotificationsRead(req.user);
    res.status(200).json({
      success: true,
      message: 'All notifications marked as read',
      data
    });
  })
};
