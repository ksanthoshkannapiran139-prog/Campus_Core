import { useEffect, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, RefreshCw, RotateCcw, Video, VideoOff, Volume2 } from 'lucide-react';

function formatDuration(sec = 0) {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function CallOverlay({
  callState,
  localStream = null,
  remoteStream = null,
  localVideoRef,
  remoteVideoRef,
  onAccept,
  onReject,
  onCancel,
  onEnd,
  onRetryMedia,
  onToggleMic,
  onToggleCam,
  onSwitchCamera,
  onSelectAudioOutput
}) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (callState?.phase !== 'connected' || !callState.connectedAt) {
      if (callState?.phase !== 'reconnecting') {
        setElapsed(0);
      }
      return undefined;
    }
    const timer = setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - callState.connectedAt) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [callState?.phase, callState?.connectedAt]);

  // Keep DOM <video>/<audio> srcObject bound whenever stream or video element mounts/updates
  useEffect(() => {
    if (localVideoRef?.current && localStream && localVideoRef.current.srcObject !== localStream) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.play?.().catch(() => {});
    }
    if (remoteVideoRef?.current && remoteStream && remoteVideoRef.current.srcObject !== remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
      remoteVideoRef.current.play?.().catch(() => {});
    }
  }, [localStream, remoteStream, callState?.phase, callState?.streamRevision, localVideoRef, remoteVideoRef]);

  if (!callState) return null;

  const isVideo = callState.callType === 'video';
  const isIncoming = callState.phase === 'incoming';
  const isOutgoingRinging = callState.phase === 'initiating' || callState.phase === 'ringing';
  const isMediaFailure =
    callState.phase === 'media_unavailable' || callState.phase === 'failed' || callState.phase === 'error';
  const isEndedSummary = ['ended', 'rejected', 'missed', 'busy', 'cancelled'].includes(callState.phase);
  const hasRemoteVideo = Boolean(remoteStream?.getVideoTracks?.().some((t) => t.readyState === 'live'));
  const showTimer = callState.phase === 'connected' || callState.phase === 'reconnecting';

  const statusText =
    callState.connectionLabel ||
    (callState.phase === 'ringing'
      ? 'Waiting for recipient...'
      : callState.phase === 'connecting'
        ? 'Connecting peer media...'
        : callState.phase === 'reconnecting'
          ? 'Reconnecting...'
          : callState.phase === 'connected'
            ? isVideo && !hasRemoteVideo
              ? 'Waiting for remote media...'
              : 'Connected'
            : callState.phase);

  const canSelectSpeaker =
    typeof HTMLMediaElement !== 'undefined' &&
    'setSinkId' in HTMLMediaElement.prototype &&
    Array.isArray(callState.audioOutputs) &&
    callState.audioOutputs.length > 1 &&
    typeof onSelectAudioOutput === 'function';

  const showActiveMediaControls =
    !isIncoming && !isMediaFailure && !isEndedSummary && !isOutgoingRinging;

  return (
    <div className="cc-modal-backdrop cc-call-backdrop" role="dialog" aria-modal="true" aria-label="CampusConnect Call">
      <div className={`cc-modal cc-call-modal ${isVideo ? 'is-video' : 'is-audio'}`}>
        <div className="cc-call-header">
          <div>
            <strong style={{ fontSize: '1.05rem', display: 'block' }}>
              {callState.peerName || 'CampusCore User'}
            </strong>
            <span style={{ fontSize: '0.82rem', color: 'var(--cc-text-secondary)' }}>
              {callState.callType.toUpperCase()} CALL · {statusText}
              {showTimer ? ` · ${formatDuration(elapsed)}` : ''}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {callState.qualityLabel && (
              <span className="cc-badge" title="Live WebRTC media quality">
                {callState.qualityLabel}
              </span>
            )}
            <span className="cc-badge cc-badge-gold">WebRTC</span>
          </div>
        </div>

        <div className="cc-call-body">
          {callState.turnWarning && (
            <div className="cc-call-notice" role="status">
              {callState.turnWarning}
            </div>
          )}

          {callState.error && (
            <div className="cc-call-error" role="alert">
              {callState.error}
            </div>
          )}

          {isVideo ? (
            <div className="cc-call-video-stage">
              <video ref={remoteVideoRef} autoPlay playsInline className="cc-call-remote-video" />
              {(!remoteStream || !hasRemoteVideo) && (
                <div className="cc-call-video-placeholder">
                  <div className="cc-avatar" style={{ width: 64, height: 64, fontSize: '1.35rem' }}>
                    {(callState.peerName || 'U').charAt(0).toUpperCase()}
                  </div>
                  <span>{statusText}</span>
                </div>
              )}
              <video ref={localVideoRef} autoPlay playsInline muted className="cc-call-local-video" />
            </div>
          ) : (
            <div className="cc-call-audio-stage">
              <audio ref={remoteVideoRef} autoPlay playsInline />
              <div className="cc-avatar" style={{ width: 72, height: 72, fontSize: '1.5rem' }}>
                {(callState.peerName || 'U').charAt(0).toUpperCase()}
              </div>
              <span style={{ fontSize: '0.9rem', color: 'var(--cc-text-secondary)' }}>
                {showTimer ? formatDuration(elapsed) : statusText}
              </span>
            </div>
          )}

          {canSelectSpeaker && showActiveMediaControls && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Volume2 size={15} aria-hidden="true" />
              <select
                className="cc-select"
                aria-label="Audio output device"
                value={callState.selectedAudioOutput || ''}
                onChange={(e) => onSelectAudioOutput(e.target.value)}
              >
                {callState.audioOutputs.map((dev, idx) => (
                  <option key={dev.deviceId || idx} value={dev.deviceId}>
                    {dev.label || `Speaker ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="cc-call-controls">
          {isIncoming ? (
            <>
              <button
                type="button"
                className="cc-btn cc-btn-primary cc-call-btn"
                aria-label="Accept call"
                onClick={onAccept}
              >
                <Phone size={16} />
                <span>Accept</span>
              </button>
              <button
                type="button"
                className="cc-btn cc-btn-danger cc-call-btn"
                aria-label="Reject call"
                onClick={onReject}
              >
                <PhoneOff size={16} />
                <span>Reject</span>
              </button>
            </>
          ) : isOutgoingRinging ? (
            <button
              type="button"
              className="cc-btn cc-btn-danger cc-call-btn"
              aria-label="Cancel call"
              onClick={onCancel || onEnd}
            >
              <PhoneOff size={16} />
              <span>Cancel Call</span>
            </button>
          ) : isMediaFailure ? (
            <>
              {callState.phase === 'media_unavailable' && typeof onRetryMedia === 'function' && (
                <button
                  type="button"
                  className="cc-btn cc-btn-primary cc-call-btn"
                  aria-label="Retry media access"
                  onClick={onRetryMedia}
                >
                  <RotateCcw size={16} />
                  <span>Retry Media</span>
                </button>
              )}
              <button
                type="button"
                className="cc-btn cc-btn-danger cc-call-btn"
                aria-label="End call"
                onClick={onEnd}
              >
                <PhoneOff size={16} />
                <span>End Call</span>
              </button>
            </>
          ) : isEndedSummary ? (
            <button
              type="button"
              className="cc-btn cc-btn-danger cc-call-btn"
              aria-label="End call"
              onClick={onEnd}
            >
              <PhoneOff size={16} />
              <span>End Call</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                className={`cc-btn cc-call-btn ${callState.micMuted ? 'cc-btn-danger' : ''}`}
                onClick={onToggleMic}
                aria-pressed={Boolean(callState.micMuted)}
                aria-label={callState.micMuted ? 'Unmute microphone' : 'Mute microphone'}
              >
                {callState.micMuted ? <MicOff size={16} /> : <Mic size={16} />}
                <span>{callState.micMuted ? 'Unmute' : 'Mute'}</span>
              </button>
              {isVideo && (
                <>
                  <button
                    type="button"
                    className={`cc-btn cc-call-btn ${callState.camOff ? 'cc-btn-danger' : ''}`}
                    onClick={onToggleCam}
                    aria-pressed={Boolean(callState.camOff)}
                    aria-label={callState.camOff ? 'Turn camera on' : 'Turn camera off'}
                  >
                    {callState.camOff ? <VideoOff size={16} /> : <Video size={16} />}
                    <span>{callState.camOff ? 'Camera On' : 'Camera Off'}</span>
                  </button>
                  {callState.canSwitchCamera && (
                    <button
                      type="button"
                      className="cc-btn cc-call-btn"
                      aria-label="Switch camera"
                      onClick={onSwitchCamera}
                    >
                      <RefreshCw size={16} />
                      <span>Switch Camera</span>
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                className="cc-btn cc-btn-danger cc-call-btn"
                aria-label="End call"
                onClick={onEnd}
              >
                <PhoneOff size={16} />
                <span>End Call</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
