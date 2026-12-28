import mongoose from 'mongoose';
import { Conversation } from '../models/conversationModel.js';
import { ConversationMember } from '../models/conversationMemberModel.js';
import { MessageAttachment } from '../models/messageAttachmentModel.js';
import { User, USER_ROLES } from '../models/campusCoreModels.js';
import { AppError } from '../utils/appError.js';
import {
  assertCanCreateGroup,
  assertCanDirectMessage,
  buildDirectPairKey,
  escapeRegex,
  getAllowedPeerUserIdsForUser
} from './scopeService.js';
import { notifyGroupInvitations } from './notificationService.js';
import { recordAuditLog } from './auditService.js';

export async function assertActiveMembership(conversationId, userId) {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    throw new AppError('Invalid conversation identifier', 400, 'VALIDATION_ERROR');
  }

  const membership = await ConversationMember.findOne({
    conversation: conversationId,
    user: userId,
    isActive: true
  }).lean();

  if (!membership) {
    throw new AppError('You are not a member of this conversation', 403, 'FORBIDDEN');
  }

  const conversation = await Conversation.findById(conversationId).lean();
  if (!conversation) {
    throw new AppError('Conversation not found', 404, 'NOT_FOUND');
  }

  return { conversation, membership };
}

function serializeMember(member) {
  const u = member.user && typeof member.user === 'object' ? member.user : null;
  return {
    id: u?._id?.toString() || member.user?.toString(),
    name: u?.name || 'User',
    email: u?.email || '',
    role: u?.role || '',
    isActive: u?.isActive ?? true,
    memberRole: member.role,
    joinedAt: member.joinedAt,
    isBlocked: Boolean(member.isBlocked)
  };
}

export async function formatConversationForUser(conversation, membershipMap, membersByConversation, onlineUserIds = new Set()) {
  const convId = conversation._id.toString();
  const selfMember = membershipMap.get(convId);
  const rawMembers = membersByConversation.get(convId) || [];
  const members = rawMembers.map((m) => {
    const serialized = serializeMember(m);
    return {
      ...serialized,
      isOnline: onlineUserIds.has(serialized.id)
    };
  });

  const peer =
    conversation.type === 'direct'
      ? members.find((m) => m.id !== selfMember?.user?.toString()) || null
      : null;

  return {
    _id: convId,
    type: conversation.type,
    groupCategory: conversation.groupCategory || '',
    name: conversation.type === 'direct' ? (peer?.name || 'Direct Message') : conversation.name,
    description: conversation.description || '',
    avatarUrl: conversation.avatarUrl || '',
    department: conversation.department?.toString() || null,
    section: conversation.section?.toString() || null,
    batch: conversation.batch?.toString() || null,
    createdBy: conversation.createdBy?.toString() || null,
    onlyAdminsCanPost: Boolean(conversation.onlyAdminsCanPost),
    lastMessage: conversation.lastMessage || null,
    lastMessageAt: conversation.lastMessageAt || conversation.createdAt,
    unreadCount: selfMember?.unreadCount || 0,
    mutedUntil: selfMember?.mutedUntil || null,
    isBlocked: Boolean(selfMember?.isBlocked),
    myMemberRole: selfMember?.role || 'member',
    peer,
    memberCount: members.length,
    members
  };
}

export async function listUserConversations(user, { page = 1, limit = 25, type, q }, onlineUserIds = new Set()) {
  const memberships = await ConversationMember.find({ user: user._id, isActive: true }).lean();
  if (!memberships.length) {
    return {
      conversations: [],
      meta: { total: 0, page, limit, totalPages: 1, hasNextPage: false, hasPrevPage: false }
    };
  }

  const membershipMap = new Map(memberships.map((m) => [m.conversation.toString(), m]));
  const convIds = memberships.map((m) => m.conversation);

  const convFilter = { _id: { $in: convIds }, isArchived: false };
  if (type) convFilter.type = type;

  const conversations = await Conversation.find(convFilter)
    .sort({ lastMessageAt: -1, _id: -1 })
    .lean();

  const activeConvIds = conversations.map((c) => c._id);
  const allMembers = await ConversationMember.find({
    conversation: { $in: activeConvIds },
    isActive: true
  })
    .populate('user', '_id name email role isActive')
    .lean();

  const membersByConv = new Map();
  for (const m of allMembers) {
    const cid = m.conversation.toString();
    if (!membersByConv.has(cid)) membersByConv.set(cid, []);
    membersByConv.get(cid).push(m);
  }

  let formatted = await Promise.all(
    conversations.map((conv) =>
      formatConversationForUser(conv, membershipMap, membersByConv, onlineUserIds)
    )
  );

  if (q && q.trim()) {
    const rx = new RegExp(escapeRegex(q.trim()), 'i');
    formatted = formatted.filter(
      (c) =>
        rx.test(c.name) ||
        rx.test(c.description || '') ||
        c.members.some((m) => rx.test(m.name) || rx.test(m.email))
    );
  }

  const total = formatted.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const skip = (page - 1) * limit;
  const paged = formatted.slice(skip, skip + limit);

  return {
    conversations: paged,
    meta: {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1
    }
  };
}

export async function getConversationDetails(user, conversationId, onlineUserIds = new Set()) {
  const { conversation, membership } = await assertActiveMembership(conversationId, user._id);

  const [members, recentAttachments] = await Promise.all([
    ConversationMember.find({ conversation: conversation._id, isActive: true })
      .populate('user', '_id name email role isActive')
      .lean(),
    MessageAttachment.find({ conversation: conversation._id })
      .select('_id originalName extension mimeType kind sizeBytes createdAt uploadedBy')
      .sort({ createdAt: -1 })
      .limit(12)
      .populate('uploadedBy', '_id name role')
      .lean()
  ]);

  const membershipMap = new Map([[conversation._id.toString(), membership]]);
  const membersByConv = new Map([[conversation._id.toString(), members]]);
  const formatted = await formatConversationForUser(conversation, membershipMap, membersByConv, onlineUserIds);

  return {
    conversation: formatted,
    attachments: recentAttachments
  };
}

export async function createOrGetDirectConversation(initiatorUser, targetUserId, onlineUserIds = new Set()) {
  await assertCanDirectMessage(initiatorUser, targetUserId);
  const pairKey = buildDirectPairKey(initiatorUser._id, targetUserId);

  let conversation = await Conversation.findOne({ directPairKey: pairKey }).lean();
  let created = false;

  if (!conversation) {
    try {
      const doc = await Conversation.create({
        type: 'direct',
        directPairKey: pairKey,
        createdBy: initiatorUser._id,
        lastMessageAt: new Date()
      });
      conversation = doc.toObject();
      created = true;
    } catch (err) {
      if (err?.code === 11000) {
        conversation = await Conversation.findOne({ directPairKey: pairKey }).lean();
      } else {
        throw err;
      }
    }
  }

  for (const uid of [initiatorUser._id, targetUserId]) {
    await ConversationMember.findOneAndUpdate(
      { conversation: conversation._id, user: uid },
      {
        $setOnInsert: {
          conversation: conversation._id,
          user: uid,
          role: 'member',
          addedBy: initiatorUser._id,
          joinedAt: new Date(),
          unreadCount: 0
        },
        $set: { isActive: true, leftAt: null }
      },
      { upsert: true, new: true }
    );
  }

  const details = await getConversationDetails(initiatorUser, conversation._id, onlineUserIds);
  return { ...details, created };
}

export async function createGroupConversation(creatorUser, payload, onlineUserIds = new Set(), req = null) {
  const { verifiedUsers, scope } = await assertCanCreateGroup(creatorUser, payload);

  const effectiveDepartment =
    payload.department || (creatorUser.role === 'hod' || creatorUser.role === 'staff' ? scope.departmentId : null) || null;

  const group = await Conversation.create({
    type: 'group',
    groupCategory: payload.groupCategory || 'custom',
    name: payload.name,
    description: payload.description || '',
    department: effectiveDepartment,
    section: payload.section || null,
    batch: payload.batch || null,
    createdBy: creatorUser._id,
    onlyAdminsCanPost: Boolean(payload.onlyAdminsCanPost),
    lastMessageAt: new Date()
  });

  const memberDocs = [
    {
      conversation: group._id,
      user: creatorUser._id,
      role: 'owner',
      addedBy: creatorUser._id,
      joinedAt: new Date(),
      isActive: true
    },
    ...verifiedUsers.map((u) => ({
      conversation: group._id,
      user: u._id,
      role: 'member',
      addedBy: creatorUser._id,
      joinedAt: new Date(),
      isActive: true
    }))
  ];

  await ConversationMember.insertMany(memberDocs);

  await notifyGroupInvitations({
    conversation: group,
    actor: creatorUser,
    invitedUserIds: verifiedUsers.map((u) => u._id)
  });

  await recordAuditLog({
    actor: creatorUser,
    action: 'campusconnect.group.create',
    entityType: 'CcConversation',
    entityId: group._id.toString(),
    summary: `Created ${group.groupCategory} group '${group.name}' with ${memberDocs.length} members`,
    status: 'success',
    req
  });

  return getConversationDetails(creatorUser, group._id, onlineUserIds);
}

function assertGroupAdmin(membership) {
  if (!['owner', 'admin'].includes(membership.role)) {
    throw new AppError('Only group admins can manage group settings or members', 403, 'FORBIDDEN');
  }
}

export async function updateGroupConversation(user, conversationId, updates, onlineUserIds = new Set()) {
  const { conversation, membership } = await assertActiveMembership(conversationId, user._id);
  if (conversation.type !== 'group') {
    throw new AppError('Settings only apply to group conversations', 400, 'VALIDATION_ERROR');
  }
  assertGroupAdmin(membership);

  await Conversation.updateOne({ _id: conversation._id }, { $set: updates });
  return getConversationDetails(user, conversation._id, onlineUserIds);
}

export async function addGroupMembers(actorUser, conversationId, memberIds, onlineUserIds = new Set()) {
  const { conversation, membership } = await assertActiveMembership(conversationId, actorUser._id);
  if (conversation.type !== 'group') {
    throw new AppError('Members can only be added to group conversations', 400, 'VALIDATION_ERROR');
  }
  assertGroupAdmin(membership);

  const uniqueIds = [...new Set(memberIds.map((id) => id.toString()))];
  const candidateUsers = await User.find({
    _id: { $in: uniqueIds },
    isActive: true,
    role: { $in: USER_ROLES }
  })
    .select('_id name email role isActive')
    .lean();

  if (candidateUsers.length !== uniqueIds.length) {
    throw new AppError('One or more selected users are invalid or inactive', 400, 'VALIDATION_ERROR');
  }

  const scope = await getAllowedPeerUserIdsForUser(actorUser);
  if (!scope.unrestricted) {
    for (const candidate of candidateUsers) {
      if (!scope.userIds.has(candidate._id.toString())) {
        throw new AppError(
          `You are not authorized to add ${candidate.name} (${candidate.role})`,
          403,
          'FORBIDDEN'
        );
      }
    }
  }

  const newlyAddedIds = [];
  for (const candidate of candidateUsers) {
    const existing = await ConversationMember.findOne({
      conversation: conversation._id,
      user: candidate._id
    }).lean();

    if (existing?.isActive) continue;

    await ConversationMember.findOneAndUpdate(
      { conversation: conversation._id, user: candidate._id },
      {
        $set: { isActive: true, leftAt: null, addedBy: actorUser._id, joinedAt: new Date() },
        $setOnInsert: { role: 'member', unreadCount: 0 }
      },
      { upsert: true }
    );
    newlyAddedIds.push(candidate._id);
  }

  await notifyGroupInvitations({
    conversation,
    actor: actorUser,
    invitedUserIds: newlyAddedIds
  });

  return getConversationDetails(actorUser, conversation._id, onlineUserIds);
}

export async function removeGroupMember(actorUser, conversationId, targetUserId, onlineUserIds = new Set()) {
  const { conversation, membership } = await assertActiveMembership(conversationId, actorUser._id);
  if (conversation.type !== 'group') {
    throw new AppError('Members can only be removed from group conversations', 400, 'VALIDATION_ERROR');
  }
  assertGroupAdmin(membership);

  const targetMembership = await ConversationMember.findOne({
    conversation: conversation._id,
    user: targetUserId,
    isActive: true
  });

  if (!targetMembership) {
    throw new AppError('Member is not active in this group', 404, 'NOT_FOUND');
  }

  if (targetMembership.role === 'owner' && membership.role !== 'owner') {
    throw new AppError('Admins cannot remove the group owner', 403, 'FORBIDDEN');
  }

  if (targetUserId.toString() === actorUser._id.toString() && targetMembership.role === 'owner') {
    throw new AppError('Group owner cannot remove themselves without transferring ownership', 400, 'VALIDATION_ERROR');
  }

  targetMembership.isActive = false;
  targetMembership.leftAt = new Date();
  await targetMembership.save();

  return getConversationDetails(actorUser, conversation._id, onlineUserIds);
}

export async function updateGroupMemberRole(actorUser, conversationId, targetUserId, nextRole, onlineUserIds = new Set()) {
  const { conversation, membership } = await assertActiveMembership(conversationId, actorUser._id);
  if (conversation.type !== 'group') {
    throw new AppError('Roles only apply to group conversations', 400, 'VALIDATION_ERROR');
  }
  assertGroupAdmin(membership);

  const targetMembership = await ConversationMember.findOne({
    conversation: conversation._id,
    user: targetUserId,
    isActive: true
  });

  if (!targetMembership) {
    throw new AppError('Active group member not found', 404, 'NOT_FOUND');
  }
  if (targetMembership.role === 'owner') {
    throw new AppError('Cannot change role of group owner', 403, 'FORBIDDEN');
  }

  targetMembership.role = nextRole;
  await targetMembership.save();

  return getConversationDetails(actorUser, conversation._id, onlineUserIds);
}

export async function leaveGroupConversation(user, conversationId) {
  const { conversation, membership } = await assertActiveMembership(conversationId, user._id);
  if (conversation.type !== 'group') {
    throw new AppError('You cannot leave a direct conversation', 400, 'VALIDATION_ERROR');
  }

  if (membership.role === 'owner') {
    const replacement = await ConversationMember.findOne({
      conversation: conversation._id,
      user: { $ne: user._id },
      isActive: true
    }).sort({ role: 1, joinedAt: 1 });

    if (replacement) {
      replacement.role = 'owner';
      await replacement.save();
    }
  }

  await ConversationMember.updateOne(
    { _id: membership._id },
    { $set: { isActive: false, leftAt: new Date() } }
  );

  return { leftConversationId: conversation._id.toString() };
}

export async function updateMemberConversationSettings(user, conversationId, settings) {
  const { conversation, membership } = await assertActiveMembership(conversationId, user._id);

  const updates = {};
  if (settings.mutedUntil !== undefined) {
    updates.mutedUntil = settings.mutedUntil ? new Date(settings.mutedUntil) : null;
  }
  if (settings.isBlocked !== undefined) {
    if (conversation.type !== 'direct') {
      throw new AppError('Blocking is only supported for direct conversations', 400, 'VALIDATION_ERROR');
    }
    updates.isBlocked = Boolean(settings.isBlocked);
  }

  await ConversationMember.updateOne({ _id: membership._id }, { $set: updates });
  return { conversationId: conversation._id.toString(), ...updates };
}
