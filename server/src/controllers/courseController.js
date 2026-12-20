import {
  createCourse,
  deleteCourse,
  getCourseById,
  listCourses,
  updateCourse
} from '../services/courseService.js';
import { createCrudController } from '../utils/crudControllerFactory.js';

export const courseController = createCrudController({
  resourceName: 'Course',
  listKey: 'courses',
  itemKey: 'course',
  listFn: listCourses,
  getFn: getCourseById,
  createFn: createCourse,
  updateFn: updateCourse,
  deleteFn: deleteCourse
});
