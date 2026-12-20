import { academicCalendarController } from '../controllers/academicCalendarController.js';
import { createCrudRouter } from '../utils/crudRouteFactory.js';
import {
  createCalendarSchema,
  listCalendarSchema,
  step3IdParamSchema,
  updateCalendarSchema
} from '../validators/academicManagementValidator.js';

export default createCrudRouter({
  controller: academicCalendarController,
  listSchema: listCalendarSchema,
  idSchema: step3IdParamSchema,
  createSchema: createCalendarSchema,
  updateSchema: updateCalendarSchema,
  writeRoles: ['super_admin', 'admin', 'principal', 'hod'],
  deleteRoles: ['super_admin', 'admin', 'principal', 'hod']
});
