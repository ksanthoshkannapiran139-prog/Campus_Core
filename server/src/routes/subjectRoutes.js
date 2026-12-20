import { subjectController } from '../controllers/subjectController.js';
import { createCrudRouter } from '../utils/crudRouteFactory.js';
import {
  createSubjectSchema,
  idParamSchema,
  listSubjectsSchema,
  updateSubjectSchema
} from '../validators/academicStructureValidator.js';

export default createCrudRouter({
  controller: subjectController,
  listSchema: listSubjectsSchema,
  idSchema: idParamSchema,
  createSchema: createSubjectSchema,
  updateSchema: updateSubjectSchema,
  writeRoles: ['super_admin', 'admin', 'hod'],
  deleteRoles: ['super_admin', 'admin']
});
