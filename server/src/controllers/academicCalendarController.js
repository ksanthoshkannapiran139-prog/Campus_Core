import {
  createCalendarEvent,
  deleteCalendarEvent,
  getCalendarEventById,
  listCalendarEvents,
  updateCalendarEvent
} from '../services/academicCalendarService.js';
import { createCrudController } from '../utils/crudControllerFactory.js';

export const academicCalendarController = createCrudController({
  resourceName: 'Calendar event',
  listKey: 'events',
  itemKey: 'event',
  listFn: listCalendarEvents,
  getFn: getCalendarEventById,
  createFn: createCalendarEvent,
  updateFn: updateCalendarEvent,
  deleteFn: deleteCalendarEvent
});
