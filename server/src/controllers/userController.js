import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createManagedUser,
  deleteManagedUser,
  getUserById,
  listUsers,
  setUserActiveStatus,
  updateManagedUser
} from '../services/userService.js';

export const getUsers = asyncHandler(async (req, res) => {
  const result = await listUsers(req.validated?.query || req.query);
  res.status(200).json({
    success: true,
    message: 'Users retrieved',
    data: { users: result.items },
    meta: result.meta
  });
});

export const getUser = asyncHandler(async (req, res) => {
  const user = await getUserById(req.validated.params.id);
  res.status(200).json({
    success: true,
    message: 'User retrieved',
    data: { user }
  });
});

export const createUser = asyncHandler(async (req, res) => {
  const user = await createManagedUser(req.validated.body, req.user, req);
  res.status(201).json({
    success: true,
    message: 'User created successfully',
    data: { user }
  });
});

export const updateUser = asyncHandler(async (req, res) => {
  const user = await updateManagedUser(req.validated.params.id, req.validated.body, req.user, req);
  res.status(200).json({
    success: true,
    message: 'User updated successfully',
    data: { user }
  });
});

export const updateUserStatus = asyncHandler(async (req, res) => {
  const user = await setUserActiveStatus(
    req.validated.params.id,
    req.validated.body.isActive,
    req.user,
    req
  );
  res.status(200).json({
    success: true,
    message: `User ${user.isActive ? 'activated' : 'deactivated'} successfully`,
    data: { user }
  });
});

export const deleteUser = asyncHandler(async (req, res) => {
  const outcome = await deleteManagedUser(req.validated.params.id, req.user, req);
  res.status(200).json({
    success: true,
    message: 'User deleted permanently',
    data: outcome
  });
});
