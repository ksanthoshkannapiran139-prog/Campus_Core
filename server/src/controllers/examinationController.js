import {
  createExamination,
  deleteExamination,
  getExaminationById,
  listExaminations,
  updateExamination
} from '../services/examinationService.js';
import { createCrudController } from '../utils/crudControllerFactory.js';

export const examinationController = createCrudController({
  resourceName: 'Examination',
  listKey: 'examinations',
  itemKey: 'examination',
  listFn: listExaminations,
  getFn: getExaminationById,
  createFn: createExamination,
  updateFn: updateExamination,
  deleteFn: deleteExamination
});
