import { courseController } from '../controllers/courseController.js';
import { createCrudRouter } from '../utils/crudRouteFactory.js';
import {
  createCourseSchema,
  idParamSchema,
  listCoursesSchema,
  updateCourseSchema
} from '../validators/academicStructureValidator.js';

export default createCrudRouter({
  controller: courseController,
  listSchema: listCoursesSchema,
  idSchema: idParamSchema,
  createSchema: createCourseSchema,
  updateSchema: updateCourseSchema
});
