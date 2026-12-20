import { sectionController } from '../controllers/sectionController.js';
import { createCrudRouter } from '../utils/crudRouteFactory.js';
import {
  createSectionSchema,
  idParamSchema,
  listSectionsSchema,
  updateSectionSchema
} from '../validators/academicStructureValidator.js';

export default createCrudRouter({
  controller: sectionController,
  listSchema: listSectionsSchema,
  idSchema: idParamSchema,
  createSchema: createSectionSchema,
  updateSchema: updateSectionSchema
});
