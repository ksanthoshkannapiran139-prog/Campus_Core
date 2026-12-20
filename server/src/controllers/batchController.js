import {
  createBatch,
  deleteBatch,
  getBatchById,
  listBatches,
  updateBatch
} from '../services/batchService.js';
import { createCrudController } from '../utils/crudControllerFactory.js';

export const batchController = createCrudController({
  resourceName: 'Batch',
  listKey: 'batches',
  itemKey: 'batch',
  listFn: listBatches,
  getFn: getBatchById,
  createFn: createBatch,
  updateFn: updateBatch,
  deleteFn: deleteBatch
});
