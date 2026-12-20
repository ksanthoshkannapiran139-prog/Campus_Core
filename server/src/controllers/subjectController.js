import {
  createSubject,
  deleteSubject,
  getSubjectById,
  listSubjects,
  updateSubject
} from '../services/subjectService.js';
import { createCrudController } from '../utils/crudControllerFactory.js';

export const subjectController = createCrudController({
  resourceName: 'Subject',
  listKey: 'subjects',
  itemKey: 'subject',
  listFn: listSubjects,
  getFn: getSubjectById,
  createFn: createSubject,
  updateFn: updateSubject,
  deleteFn: deleteSubject
});
