import { departmentController } from '../controllers/departmentController.js';
import { createCrudRouter } from '../utils/crudRouteFactory.js';
import {
  createDepartmentSchema,
  idParamSchema,
  listDepartmentsSchema,
  updateDepartmentSchema
} from '../validators/academicStructureValidator.js';

export default createCrudRouter({
  controller: departmentController,
  listSchema: listDepartmentsSchema,
  idSchema: idParamSchema,
  createSchema: createDepartmentSchema,
  updateSchema: updateDepartmentSchema
});
