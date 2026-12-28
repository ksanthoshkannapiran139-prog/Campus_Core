import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Download,
  Edit2,
  Info,
  Paperclip,
  Phone,
  Reply,
  Send,
  Smile,
  Trash2,
  Video,
  X
} from 'lucide-react';

const EMOJI_PALETTE = [
  '👍', '👏', '🎉', '✅', '🙏', '👋', '😊', '🤝',
  '📚', '📝', '🎓', '📅', '⏰', '💡', '📌', '❓'
];

function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMessageTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ChatMainPane({
  currentUser,
  conversation,
  messages,
  loadingMessages,
  hasMoreMessages,
  typingUsers,
  showRightPanel,
  onToggleRightPanel,
  onMobileBack,
  onLoadOlder,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onUploadAttachment,
  onDownloadAttachment,
  onTypingChange,
  onStartAudioCall,
  onStartVideoCall,
  mobileHidden = false
}) {
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [editingMsg, setEditingMsg] = useState(null);
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [composerError, setComposerError] = useState('');

  const fileInputRef = useRef(null);
  const bottomRef = useRef(null);
  const typingTimerRef = useRef(null);

  useEffect(() => {
    setText('');
    setReplyTo(null);
    setEditingMsg(null);
    setPendingAttachments([]);
    setComposerError('');
    setEmojiOpen(false);
  }, [conversation?._id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, conversation?._id]);

  if (!conversation) {
    return (
      <main className={`cc-main ${mobileHidden ? 'mobile-hidden' : ''}`}>
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 32,
            textAlign: 'center',
            gap: 10
          }}
        >
          <div className="cc-brand-mark" style={{ width: 54, height: 54, fontSize: '1.25rem', background: 'var(--cc-brand-primary)' }}>
            CC
          </div>
          <h2 style={{ margin: 0, fontSize: '1.25rem' }}>Welcome to CampusConnect</h2>
          <p style={{ margin: 0, maxWidth: 420, color: 'var(--cc-text-secondary)', fontSize: '0.92rem' }}>
            Select a conversation from the sidebar or start a new chat with authorized CampusCore faculty, staff, students, or parents.
          </p>
        </div>
      </main>
    );
  }

  const canPost =
    conversation.type === 'direct' ||
    !conversation.onlyAdminsCanPost ||
    ['owner', 'admin'].includes(conversation.myMemberRole);

  const isDirectBlocked = conversation.type === 'direct' && conversation.isBlocked;

  function triggerTyping(active) {
    onTypingChange?.(conversation._id, active);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    if (active) {
      typingTimerRef.current = setTimeout(() => {
        onTypingChange?.(conversation._id, false);
      }, 2200);
    }
  }

  async function handleFileSelect(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploading(true);
    setUploadProgress(0);
    setComposerError('');
    try {
      const uploaded = await onUploadAttachment(conversation._id, file, setUploadProgress);
      setPendingAttachments((prev) => [...prev, uploaded]);
    } catch (err) {
      setComposerError(err.response?.data?.message || err.message || 'Attachment upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(event) {
    event?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed && pendingAttachments.length === 0) return;

    setComposerError('');
    triggerTyping(false);

    try {
      if (editingMsg) {
        await onEditMessage(editingMsg._id, trimmed);
        setEditingMsg(null);
      } else {
        await onSendMessage(conversation._id, {
          text: trimmed,
          attachmentIds: pendingAttachments.map((a) => a._id),
          replyTo: replyTo?._id || null
        });
        setReplyTo(null);
        setPendingAttachments([]);
      }
      setText('');
      setEmojiOpen(false);
    } catch (err) {
      setComposerError(err.response?.data?.message || err.message || 'Unable to send message.');
    }
  }

  return (
    <main className={`cc-main ${mobileHidden ? 'mobile-hidden' : ''}`}>
      <header className="cc-chat-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <button
            type="button"
            className="cc-icon-btn cc-mobile-only"
            aria-label="Back to conversations"
            onClick={onMobileBack}
          >
            <ArrowLeft size={17} />
          </button>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: '1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {conversation.name}
              </strong>
              {conversation.type === 'group' && conversation.groupCategory && (
                <span className="cc-badge cc-badge-gold">{conversation.groupCategory}</span>
              )}
              {conversation.type === 'direct' && conversation.peer?.role && (
                <span className="cc-badge">{conversation.peer.role.replace('_', ' ')}</span>
              )}
            </div>
            <span style={{ fontSize: '0.78rem', color: 'var(--cc-text-secondary)' }}>
              {typingUsers.length > 0
                ? `${typingUsers.join(', ')} typing...`
                : conversation.type === 'direct'
                  ? (conversation.peer?.isOnline ? 'Online now' : 'Offline')
                  : `${conversation.memberCount} members`}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {conversation.type === 'direct' && !isDirectBlocked && (
            <>
              <button
                type="button"
                className="cc-icon-btn"
                title="Start audio call"
                aria-label="Start audio call"
                onClick={() => onStartAudioCall(conversation)}
              >
                <Phone size={16} />
              </button>
              <button
                type="button"
                className="cc-icon-btn"
                title="Start video call"
                aria-label="Start video call"
                onClick={() => onStartVideoCall(conversation)}
              >
                <Video size={16} />
              </button>
            </>
          )}
          <button
            type="button"
            className="cc-icon-btn"
            aria-label={showRightPanel ? 'Hide conversation info' : 'Show conversation info'}
            aria-expanded={showRightPanel}
            title="Conversation details"
            onClick={onToggleRightPanel}
          >
            <Info size={16} />
          </button>
        </div>
      </header>

      <div className="cc-messages-scroll" role="log" aria-live="polite">
        {hasMoreMessages && (
          <div style={{ textAlign: 'center', marginBottom: 8 }}>
            <button
              type="button"
              className="cc-btn"
              disabled={loadingMessages}
              onClick={onLoadOlder}
            >
              {loadingMessages ? 'Loading...' : 'Load older messages'}
            </button>
          </div>
        )}

        {messages.length === 0 && !loadingMessages && (
          <p style={{ margin: 'auto', color: 'var(--cc-text-secondary)', fontSize: '0.9rem' }}>
            No messages yet. Say hello to start the conversation.
          </p>
        )}

        {messages.map((msg) => {
          const senderId = msg.sender?._id?.toString() || msg.sender?.toString();
          const isSelf = senderId === currentUser?.id;

          if (msg.messageType === 'call_log' || msg.messageType === 'system') {
            return (
              <div key={msg._id} className="cc-msg-row system">
                <span className="cc-badge">
                  {msg.text} · {formatMessageTime(msg.createdAt)}
                </span>
              </div>
            );
          }

          const readOthers = (msg.readBy || []).filter((r) => r.user?.toString() !== currentUser?.id).length > 0;
          const deliveredOthers = (msg.deliveredTo || []).filter((d) => d.user?.toString() !== currentUser?.id).length > 0;

          return (
            <div key={msg._id} className={`cc-msg-row ${isSelf ? 'self' : 'peer'}`}>
              {!isSelf && (
                <span style={{ fontSize: '0.74rem', color: 'var(--cc-text-secondary)', marginBottom: 3 }}>
                  {msg.sender?.name || 'User'} · {(msg.sender?.role || '').replace('_', ' ')}
                </span>
              )}

              <div className="cc-msg-bubble">
                {msg.replyTo && (
                  <div className="cc-reply-quote">
                    <strong>{msg.replyTo.sender?.name || 'Message'}</strong>
                    <div>{msg.replyTo.deletedAt ? 'Deleted message' : (msg.replyTo.text || 'Attachment')}</div>
                  </div>
                )}

                {msg.text && <div style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</div>}

                {Array.isArray(msg.attachments) && msg.attachments.length > 0 && !msg.deletedAt && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: msg.text ? 8 : 0 }}>
                    {msg.attachments.map((att) => (
                      <button
                        key={att._id}
                        type="button"
                        onClick={() => onDownloadAttachment(att)}
                        className="cc-btn"
                        style={{
                          justifyContent: 'space-between',
                          background: isSelf ? 'rgba(255,255,255,0.12)' : 'var(--cc-surface-subtle)',
                          color: isSelf ? '#fff' : 'var(--cc-text-primary)',
                          borderColor: isSelf ? 'rgba(255,255,255,0.22)' : 'var(--cc-border)'
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 210 }}>
                          {att.originalName} ({formatBytes(att.sizeBytes)})
                        </span>
                        <Download size={14} />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="cc-msg-meta">
                <span>{formatMessageTime(msg.createdAt)}</span>
                {msg.editedAt && !msg.deletedAt && <span>(edited)</span>}

                {isSelf && !msg.deletedAt && (
                  <span title={readOthers ? 'Read' : deliveredOthers ? 'Delivered' : 'Sent'}>
                    {readOthers ? (
                      <CheckCheck size={14} style={{ color: 'var(--cc-brand-accent)' }} />
                    ) : deliveredOthers ? (
                      <CheckCheck size={14} />
                    ) : (
                      <Check size={14} />
                    )}
                  </span>
                )}

                {!msg.deletedAt && (
                  <button
                    type="button"
                    className="cc-btn cc-btn-ghost"
                    style={{ padding: '2px 4px', fontSize: '0.72rem' }}
                    aria-label="Reply to message"
                    onClick={() => setReplyTo(msg)}
                  >
                    <Reply size={12} />
                  </button>
                )}

                {isSelf && !msg.deletedAt && (
                  <button
                    type="button"
                    className="cc-btn cc-btn-ghost"
                    style={{ padding: '2px 4px', fontSize: '0.72rem' }}
                    aria-label="Edit message"
                    onClick={() => {
                      setEditingMsg(msg);
                      setText(msg.text || '');
                    }}
                  >
                    <Edit2 size={12} />
                  </button>
                )}

                {(isSelf || ['owner', 'admin'].includes(conversation.myMemberRole)) && !msg.deletedAt && (
                  <button
                    type="button"
                    className="cc-btn cc-btn-ghost"
                    style={{ padding: '2px 4px', fontSize: '0.72rem', color: 'var(--cc-danger)' }}
                    aria-label="Delete message"
                    onClick={() => onDeleteMessage(msg._id)}
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <form className="cc-composer" onSubmit={handleSubmit}>
        {composerError && (
          <div style={{ color: 'var(--cc-danger)', fontSize: '0.82rem' }}>{composerError}</div>
        )}

        {(replyTo || editingMsg) && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 10px',
              background: 'var(--cc-surface-subtle)',
              borderRadius: 6,
              fontSize: '0.8rem'
            }}
          >
            <span>
              {editingMsg
                ? `Editing message`
                : `Replying to ${replyTo.sender?.name || 'User'}: ${(replyTo.text || 'Attachment').slice(0, 60)}`}
            </span>
            <button
              type="button"
              className="cc-btn cc-btn-ghost"
              style={{ padding: 2 }}
              onClick={() => {
                setReplyTo(null);
                setEditingMsg(null);
              }}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {pendingAttachments.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {pendingAttachments.map((att) => (
              <span key={att._id} className="cc-badge">
                {att.originalName}
                <button
                  type="button"
                  className="cc-btn cc-btn-ghost"
                  style={{ padding: 0 }}
                  onClick={() => setPendingAttachments((prev) => prev.filter((a) => a._id !== att._id))}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        {uploading && (
          <div style={{ fontSize: '0.78rem', color: 'var(--cc-text-secondary)' }}>
            Uploading attachment... {uploadProgress}%
          </div>
        )}

        {emojiOpen && (
          <div className="cc-emoji-popover" role="dialog" aria-label="Emoji picker">
            {EMOJI_PALETTE.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="cc-btn cc-btn-ghost"
                style={{ padding: 4, fontSize: '1rem' }}
                onClick={() => {
                  setText((prev) => `${prev}${emoji}`);
                  setEmojiOpen(false);
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {!canPost ? (
          <div style={{ fontSize: '0.85rem', color: 'var(--cc-text-secondary)', padding: '6px 4px' }}>
            Only group administrators can send announcements in this conversation.
          </div>
        ) : isDirectBlocked ? (
          <div style={{ fontSize: '0.85rem', color: 'var(--cc-danger)', padding: '6px 4px' }}>
            This conversation is blocked. Unblock in conversation info to resume messaging.
          </div>
        ) : (
          <div className="cc-composer-row">
            <input
              ref={fileInputRef}
              type="file"
              style={{ display: 'none' }}
              accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.mp3,.wav,.ogg,.webm"
              onChange={handleFileSelect}
            />
            <button
              type="button"
              className="cc-icon-btn"
              title="Attach file"
              aria-label="Attach file"
              disabled={uploading || Boolean(editingMsg)}
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip size={16} />
            </button>
            <button
              type="button"
              className="cc-icon-btn"
              title="Insert emoji"
              aria-label="Insert emoji"
              onClick={() => setEmojiOpen((prev) => !prev)}
            >
              <Smile size={16} />
            </button>
            <textarea
              className="cc-textarea"
              rows={1}
              style={{ resize: 'none', maxHeight: 120 }}
              placeholder="Write a message..."
              aria-label="Message input"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                triggerTyping(Boolean(e.target.value.trim()));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
            />
            <button
              type="submit"
              className="cc-btn cc-btn-primary"
              disabled={!text.trim() && pendingAttachments.length === 0}
            >
              <Send size={15} />
              <span>{editingMsg ? 'Save' : 'Send'}</span>
            </button>
          </div>
        )}
      </form>
    </main>
  );
}
