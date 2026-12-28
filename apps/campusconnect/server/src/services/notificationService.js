import mongoose from 'mongoose';
import { Notification } from '../models/campusCoreModels.js';
import { ConversationMember } from '../models/conversationMemberModel.js';
import { CcUserPreference } from '../models/ccUserPreferenceModel.js';

function isNotificationAvailable() {
  return (
    mongoose.connection.readyState === 1 ||
    Notification.bulkWrite !== mongoose.Model.bulkWrite ||
    Notification.create !== mongoose.Model.create
  );
}

export async function dispatchCcNotificationsSafe(entries = []) {
  if (!entries.length || !isNotificationAvailable()) {
    return { createdCount: 0 };
  }

  const deduped = new Map();
  for (const entry of entries) {
    if (!entry?.recipient || !entry?.eventKey) continue;
    deduped.set(`${entry.recipient.toString()}::${entry.eventKey}`, entry);
  }
  const uniqueEntries = [...deduped.values()];
  if (!uniqueEntries.length) return { createdCount: 0 };

  try {
    if (
      Notification.bulkWrite !== mongoose.Model.bulkWrite ||
      mongoose.connection.readyState === 1
    ) {
      const ops = uniqueEntries.map((item) => ({
        updateOne: {
          filter: { recipient: item.recipient, eventKey: item.eventKey },
          update: {
            $setOnInsert: {
              recipient: item.recipient,
              type: item.type,
              title: String(item.title).slice(0, 160),
              message: String(item.message).slice(0, 500),
              entityType: item.entityType || 'Conversation',
              entityId: item.entityId ? String(item.entityId) : '',
              targetRoute: item.targetRoute || '/campusconnect',
              eventKey: String(item.eventKey).slice(0, 180),
              isRead: false,
              readAt: null
            }
          },
          upsert: true
        }
      }));
      const result = await Notification.bulkWrite(ops, { ordered: false });
      return { createdCount: result?.upsertedCount ?? uniqueEntries.length };
    }

    let createdCount = 0;
    for (const item of uniqueEntries) {
      try {
        await Notification.create({
          recipient: item.recipient,
          type: item.type,
          title: String(item.title).slice(0, 160),
          message: String(item.message).slice(0, 500),
          entityType: item.entityType || 'Conversation',
          entityId: item.entityId ? String(item.entityId) : '',
          targetRoute: item.targetRoute || '/campusconnect',
          eventKey: String(item.eventKey).slice(0, 180),
          isRead: false,
          readAt: null
        });
        createdCount += 1;
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
    return { createdCount };
  } catch (error) {
    console.error('[CampusConnect Notification] Dispatch failed:', error?.message);
    return { createdCount: 0 };
  }
}

async function filterUnmutedRecipients(conversationId, candidateUserIds) {
  if (!candidateUserIds.length) return [];
  const now = new Date();
  const [memberships, prefs] = await Promise.all([
    ConversationMember.find({
      conversation: conversationId,
      user: { $in: candidateUserIds },
      isActive: true,
      isBlocked: false
    })
      .select('user mutedUntil')
      .lean(),
    CcUserPreference.find({
      user: { $in: candidateUserIds },
      muteNotifications: true
    })
      .select('user')
      .lean()
  ]);

  const globallyMuted = new Set(prefs.map((p) => p.user.toString()));
  return memberships
    .filter((m) => {
      if (globallyMuted.has(m.user.toString())) return false;
      if (m.mutedUntil && new Date(m.mutedUntil) > now) return false;
      return true;
    })
    .map((m) => m.user.toString());
}

export async function notifyMessageRecipients({
  conversation,
  message,
  sender,
  recipientUserIds = []
}) {
  if (!recipientUserIds.length || !message?._id || !conversation?._id) return;
  const unmutedIds = await filterUnmutedRecipients(conversation._id, recipientUserIds);
  if (!unmutedIds.length) return;

  const isGroup = conversation.type === 'group';
  const type = isGroup ? 'cc_group_message' : 'cc_direct_message';
  const preview = message.text
    ? message.text.slice(0, 120)
    : 'Shared an attachment';

  const entries = unmutedIds.map((uid) => ({
    recipient: uid,
    type,
    title: isGroup ? `New message in ${conversation.name || 'Group'}` : `Message from ${sender.name}`,
    message: isGroup ? `${sender.name}: ${preview}` : preview,
    entityType: 'Conversation',
    entityId: conversation._id.toString(),
    targetRoute: '/campusconnect',
    eventKey: `${type}:${message._id.toString()}`
  }));

  await dispatchCcNotificationsSafe(entries);
}

export async function notifyGroupInvitations({ conversation, actor, invitedUserIds = [] }) {
  if (!invitedUserIds.length || !conversation?._id) return;
  const entries = invitedUserIds
    .filter((uid) => uid.toString() !== actor._id.toString())
    .map((uid) => ({
      recipient: uid,
      type: 'cc_group_invitation',
      title: `Added to ${conversation.name || 'Group'}`,
      message: `${actor.name} added you to ${conversation.name || 'a CampusConnect group'}.`,
      entityType: 'Conversation',
      entityId: conversation._id.toString(),
      targetRoute: '/campusconnect',
      eventKey: `cc_group_invitation:${conversation._id.toString()}:${uid.toString()}`
    }));

  await dispatchCcNotificationsSafe(entries);
}

export async function notifyIncomingCall({ callSession, caller, calleeId }) {
  if (!callSession?._id || !calleeId) return;
  await dispatchCcNotificationsSafe([
    {
      recipient: calleeId,
      type: 'cc_incoming_call',
      title: `Incoming ${callSession.callType} call`,
      message: `${caller.name} started a ${callSession.callType} call.`,
      entityType: 'CallSession',
      entityId: callSession._id.toString(),
      targetRoute: '/campusconnect',
      eventKey: `cc_incoming_call:${callSession._id.toString()}`
    }
  ]);
}

export async function notifyMissedCall({ callSession, caller, calleeId }) {
  if (!callSession?._id || !calleeId) return;
  await dispatchCcNotificationsSafe([
    {
      recipient: calleeId,
      type: 'cc_missed_call',
      title: `Missed ${callSession.callType} call`,
      message: `You missed a ${callSession.callType} call from ${caller.name}.`,
      entityType: 'CallSession',
      entityId: callSession._id.toString(),
      targetRoute: '/campusconnect',
      eventKey: `cc_missed_call:${callSession._id.toString()}`
    }
  ]);
}
