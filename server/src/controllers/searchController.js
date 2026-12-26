import { asyncHandler } from '../utils/asyncHandler.js';
import { searchGlobal } from '../services/searchService.js';

export const searchController = {
  search: asyncHandler(async (req, res) => {
    const data = await searchGlobal(req.validated.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Search results retrieved',
      data
    });
  })
};
