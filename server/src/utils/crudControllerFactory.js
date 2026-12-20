import { asyncHandler } from './asyncHandler.js';

export function createCrudController({
  resourceName,
  listKey,
  itemKey,
  listFn,
  getFn,
  createFn,
  updateFn,
  deleteFn
}) {
  return {
    list: asyncHandler(async (req, res) => {
      const result = await listFn(req.validated.query, req.user);
      res.status(200).json({
        success: true,
        message: `${resourceName}s retrieved`,
        data: { [listKey]: result.items },
        meta: result.meta
      });
    }),

    getById: asyncHandler(async (req, res) => {
      const item = await getFn(req.validated.params.id, req.user);
      res.status(200).json({
        success: true,
        message: `${resourceName} retrieved`,
        data: { [itemKey]: item }
      });
    }),

    create: asyncHandler(async (req, res) => {
      const item = await createFn(req.validated.body, req.user);
      res.status(201).json({
        success: true,
        message: `${resourceName} created`,
        data: { [itemKey]: item }
      });
    }),

    update: asyncHandler(async (req, res) => {
      const item = await updateFn(req.validated.params.id, req.validated.body, req.user);
      res.status(200).json({
        success: true,
        message: `${resourceName} updated`,
        data: { [itemKey]: item }
      });
    }),

    remove: asyncHandler(async (req, res) => {
      await deleteFn(req.validated.params.id, req.user);
      res.status(200).json({
        success: true,
        message: `${resourceName} deleted`,
        data: null
      });
    })
  };
}
