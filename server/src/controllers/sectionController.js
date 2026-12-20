import {
  createSection,
  deleteSection,
  getSectionById,
  listSections,
  updateSection
} from '../services/sectionService.js';
import { createCrudController } from '../utils/crudControllerFactory.js';

export const sectionController = createCrudController({
  resourceName: 'Section',
  listKey: 'sections',
  itemKey: 'section',
  listFn: listSections,
  getFn: getSectionById,
  createFn: createSection,
  updateFn: updateSection,
  deleteFn: deleteSection
});
