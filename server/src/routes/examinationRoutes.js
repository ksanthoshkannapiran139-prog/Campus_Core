import { examinationController } from '../controllers/examinationController.js';
import { createCrudRouter } from '../utils/crudRouteFactory.js';
import {
  createExaminationSchema,
  listExaminationsSchema,
  step3IdParamSchema,
  updateExaminationSchema
} from '../validators/academicManagementValidator.js';

export default createCrudRouter({
  controller: examinationController,
  listSchema: listExaminationsSchema,
  idSchema: step3IdParamSchema,
  createSchema: createExaminationSchema,
  updateSchema: updateExaminationSchema,
  writeRoles: ['super_admin', 'admin', 'hod'],
  deleteRoles: ['super_admin', 'admin', 'hod']
});
