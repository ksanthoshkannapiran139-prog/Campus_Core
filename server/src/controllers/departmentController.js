import {
  createDepartment,
  deleteDepartment,
  getDepartmentById,
  listDepartments,
  updateDepartment
} from '../services/departmentService.js';
import { createCrudController } from '../utils/crudControllerFactory.js';

export const departmentController = createCrudController({
  resourceName: 'Department',
  listKey: 'departments',
  itemKey: 'department',
  listFn: listDepartments,
  getFn: getDepartmentById,
  createFn: createDepartment,
  updateFn: updateDepartment,
  deleteFn: deleteDepartment
});
