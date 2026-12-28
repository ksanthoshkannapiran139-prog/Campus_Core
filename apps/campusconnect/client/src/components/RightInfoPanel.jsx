import { useState } from 'react';
import {
  BellOff,
  Download,
  FileText,
  Image as ImageIcon,
  LogOut,
  ShieldAlert,
  UserPlus,
  UserX,
  X
} from 'lucide-react';

export function RightInfoPanel({
  currentUser,
  conversation,
  attachments = [],
  onClose,
  onDownloadAttachment,
  onToggleMute,
  onToggleBlock,
  onAddMembers,
  onRemoveMember,
  onToggleOnlyAdminsPost,
  onLeaveGroup
}) {
  const [tab, setTab] = useState('media');

  if (!conversation) return null;

  const isGroup = conversation.type === 'group';
  const isGroupAdmin = ['owner', 'admin'].includes(conversation.myMemberRole);
  const mediaFiles = attachments.filter((a) => a.kind === 'image' || a.kind === 'audio');
  const docFiles = attachments.filter((a) => a.kind === 'pdf' || a.kind === 'document');
  const visibleFiles = tab === 'media' ? mediaFiles : docFiles;

  const isMuted = Boolean(conversation.mutedUntil && new Date(conversation.mutedUntil) > new Date());

  return (
    <aside className="cc-right-panel" aria-label="Conversation details">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <strong style={{ fontSize: '0.96rem' }}>
          {isGroup ? 'Group Information' : 'Conversation Details'}
        </strong>
        <button type="button" className="cc-icon-btn" aria-label="Close panel" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="cc-card">
        <div style={{ fontWeight: 700, fontSize: '1rem' }}>{conversation.name}</div>
        {conversation.description && (
          <p style={{ margin: '6px 0 0', fontSize: '0.84rem', color: 'var(--cc-text-secondary)' }}>
            {conversation.description}
          </p>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button type="button" className="cc-btn" onClick={() => onToggleMute(conversation)}>
            <BellOff size={14} />
            <span>{isMuted ? 'Unmute' : 'Mute'}</span>
          </button>

          {!isGroup && (
            <button
              type="button"
              className="cc-btn"
              style={{ color: conversation.isBlocked ? 'var(--cc-brand-accent)' : 'var(--cc-danger)' }}
              onClick={() => onToggleBlock(conversation)}
            >
              <ShieldAlert size={14} />
              <span>{conversation.isBlocked ? 'Unblock' : 'Block User'}</span>
            </button>
          )}
        </div>
      </div>

      {isGroup && (
        <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <strong style={{ fontSize: '0.86rem' }}>Members ({conversation.members?.length || 0})</strong>
            {isGroupAdmin && (
              <button type="button" className="cc-btn" style={{ padding: '4px 8px', fontSize: '0.78rem' }} onClick={onAddMembers}>
                <UserPlus size={13} />
                <span>Add</span>
              </button>
            )}
          </div>

          {isGroupAdmin && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(conversation.onlyAdminsCanPost)}
                onChange={(e) => onToggleOnlyAdminsPost(conversation._id, e.target.checked)}
              />
              <span>Only admins can post announcements</span>
            </label>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 210, overflowY: 'auto' }}>
            {(conversation.members || []).map((member) => (
              <div
                key={member.id}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.84rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {member.name}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--cc-text-secondary)' }}>
                    {member.role.replace('_', ' ')} · {member.memberRole}
                    {member.isOnline ? ' · Online' : ''}
                  </div>
                </div>
                {isGroupAdmin && member.id !== currentUser?.id && member.memberRole !== 'owner' && (
                  <button
                    type="button"
                    className="cc-icon-btn"
                    title={`Remove ${member.name}`}
                    aria-label={`Remove ${member.name}`}
                    onClick={() => onRemoveMember(conversation._id, member.id)}
                  >
                    <UserX size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            className="cc-btn cc-btn-danger"
            onClick={() => onLeaveGroup(conversation._id)}
          >
            <LogOut size={14} />
            <span>Leave Group</span>
          </button>
        </div>
      )}

      <div className="cc-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`cc-btn ${tab === 'media' ? 'cc-btn-primary' : ''}`}
            style={{ flex: 1 }}
            onClick={() => setTab('media')}
          >
            <ImageIcon size={14} />
            <span>Media ({mediaFiles.length})</span>
          </button>
          <button
            type="button"
            className={`cc-btn ${tab === 'docs' ? 'cc-btn-primary' : ''}`}
            style={{ flex: 1 }}
            onClick={() => setTab('docs')}
          >
            <FileText size={14} />
            <span>Docs ({docFiles.length})</span>
          </button>
        </div>

        {visibleFiles.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--cc-text-secondary)' }}>
            No shared {tab === 'media' ? 'media' : 'documents'} in this conversation yet.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {visibleFiles.map((file) => (
              <button
                key={file._id}
                type="button"
                className="cc-btn"
                style={{ justifyContent: 'space-between', width: '100%' }}
                onClick={() => onDownloadAttachment(file)}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 190 }}>
                  {file.originalName}
                </span>
                <Download size={14} />
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
