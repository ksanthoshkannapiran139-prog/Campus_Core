import { batchController } from '../controllers/batchController.js';
import { createCrudRouter } from '../utils/crudRouteFactory.js';
import {
  createBatchSchema,
  idParamSchema,
  listBatchesSchema,
  updateBatchSchema
} from '../validators/academicStructureValidator.js';

export default createCrudRouter({
  controller: batchController,
  listSchema: listBatchesSchema,
  idSchema: idParamSchema,
  createSchema: createBatchSchema,
  updateSchema: updateBatchSchema
});
