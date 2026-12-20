import { getDashboardSummary } from '../services/dashboardService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const dashboardController = {
  summary: asyncHandler(async (req, res) => {
    const summary = await getDashboardSummary(req.user);
    res.status(200).json({
      success: true,
      message: 'Dashboard summary retrieved',
      data: summary
    });
  })
};
