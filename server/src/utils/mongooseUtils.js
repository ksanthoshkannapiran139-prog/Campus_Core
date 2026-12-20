import { AppError } from './appError.js';
import { buildPaginationMeta, escapeRegex, parsePagination } from './pagination.js';

export async function findOrFail(Model, id, label) {
  const doc = await Model.findById(id);
  if (!doc) {
    throw new AppError(`${label} not found`, 404, 'NOT_FOUND');
  }
  return doc;
}

export function rethrowDuplicateError(error, message) {
  if (error?.code === 11000) {
    throw new AppError(message, 409, 'DUPLICATE_RESOURCE');
  }
  throw error;
}

export function applySearchFilter(filter, search, fields) {
  if (!search) return filter;
  const regex = new RegExp(escapeRegex(search), 'i');
  return {
    ...filter,
    $or: fields.map((field) => ({ [field]: regex }))
  };
}

export function emptyPaginated(query) {
  const { page, limit } = parsePagination(query);
  return {
    items: [],
    meta: buildPaginationMeta(0, page, limit)
  };
}

export async function listPaginated(Model, filter, query, { sort = { createdAt: -1 }, populate = [] } = {}) {
  const { page, limit, skip } = parsePagination(query);

  let cursor = Model.find(filter).sort(sort).skip(skip).limit(limit);
  for (const pop of populate) {
    cursor = cursor.populate(pop);
  }

  const [items, total] = await Promise.all([
    cursor.lean(),
    Model.countDocuments(filter)
  ]);

  return {
    items,
    meta: buildPaginationMeta(total, page, limit)
  };
}
