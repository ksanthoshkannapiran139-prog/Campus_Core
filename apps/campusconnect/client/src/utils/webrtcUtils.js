export async function inspectMediaDevices() {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return {
      supported: false,
      hasMicrophone: false,
      hasCamera: false,
      hasMultipleCameras: false,
      audioInputs: [],
      videoInputs: [],
      audioOutputs: []
    };
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter((d) => d.kind === 'audioinput');
    const videoInputs = devices.filter((d) => d.kind === 'videoinput');
    const audioOutputs = devices.filter((d) => d.kind === 'audiooutput');
    return {
      supported: true,
      hasMicrophone: audioInputs.length > 0,
      hasCamera: videoInputs.length > 0,
      hasMultipleCameras: videoInputs.length > 1,
      audioInputs,
      videoInputs,
      audioOutputs
    };
  } catch {
    return {
      supported: true,
      hasMicrophone: true,
      hasCamera: true,
      hasMultipleCameras: false,
      audioInputs: [],
      videoInputs: [],
      audioOutputs: []
    };
  }
}

export function getFriendlyMediaError(err, callType = 'audio', deviceInfo = null) {
  const name = err?.name || '';
  const isVideo = callType === 'video';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return isVideo
      ? 'Allow microphone and camera access in your browser site settings, then retry.'
      : 'Allow microphone access in your browser site settings, then retry.';
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    if (deviceInfo?.supported) {
      if (!deviceInfo.hasMicrophone && (!isVideo || !deviceInfo.hasCamera)) {
        return isVideo
          ? 'No microphone or camera device is available. Connect or enable them and retry.'
          : 'No microphone device is available. Connect or enable a microphone.';
      }
      if (!deviceInfo.hasMicrophone) {
        return 'No microphone device is available. Connect or enable a microphone.';
      }
      if (isVideo && !deviceInfo.hasCamera) {
        return 'Camera is unavailable. Check device connection and browser permission.';
      }
    }
    return isVideo
      ? 'Camera or microphone is unavailable. Check device connection and browser permission.'
      : 'No microphone device is available. Connect or enable a microphone.';
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return isVideo
      ? 'Camera or microphone may be in use by another application. Close other applications using them and retry.'
      : 'The microphone may be in use by another application. Close other applications using it and retry.';
  }

  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return 'Camera is unavailable. Requested video settings are not supported by this device.';
  }

  if (typeof navigator !== 'undefined' && !navigator.mediaDevices?.getUserMedia) {
    return 'Audio/video calling requires a modern browser over HTTPS (or localhost).';
  }

  return err?.message || (isVideo ? 'Camera or microphone is unavailable.' : 'Microphone is unavailable.');
}

export async function acquireCallMedia({ callType = 'audio', facingMode = 'user', onTrackEnded } = {}) {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error(getFriendlyMediaError(null, callType));
  }

  const deviceInfo = await inspectMediaDevices();
  const isVideo = callType === 'video';

  if (deviceInfo.supported && !deviceInfo.hasMicrophone) {
    const err = new Error('No microphone device found');
    err.name = 'NotFoundError';
    throw new Error(getFriendlyMediaError(err, callType, deviceInfo));
  }

  if (isVideo && deviceInfo.supported && !deviceInfo.hasCamera) {
    const err = new Error('No camera device found');
    err.name = 'NotFoundError';
    throw new Error(getFriendlyMediaError(err, callType, deviceInfo));
  }

  let stream = null;
  try {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: isVideo ? { facingMode } : false
      });
    } catch (firstErr) {
      // Fallback for desktop webcams rejecting facingMode constraints
      if (isVideo && (firstErr?.name === 'OverconstrainedError' || firstErr?.name === 'ConstraintNotSatisfiedError')) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      } else {
        throw firstErr;
      }
    }

    if (typeof onTrackEnded === 'function') {
      stream.getTracks().forEach((track) => {
        track.addEventListener('ended', () => onTrackEnded(track));
      });
    }

    const postInfo = await inspectMediaDevices();
    return {
      stream,
      hasMultipleCameras: postInfo.hasMultipleCameras,
      audioOutputs: postInfo.audioOutputs
    };
  } catch (err) {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
    throw new Error(getFriendlyMediaError(err, callType, deviceInfo));
  }
}

export function subscribeMediaDeviceChange(callback) {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener || typeof callback !== 'function') {
    return () => {};
  }
  navigator.mediaDevices.addEventListener('devicechange', callback);
  return () => {
    navigator.mediaDevices?.removeEventListener?.('devicechange', callback);
  };
}

export function attachTrackSafely(event, remoteStream) {
  if (!remoteStream) return false;
  let added = false;

  if (event?.streams?.length) {
    for (const stream of event.streams) {
      for (const track of stream.getTracks()) {
        if (!remoteStream.getTracks().some((existing) => existing.id === track.id)) {
          remoteStream.addTrack(track);
          added = true;
        }
      }
    }
  } else if (event?.track) {
    if (!remoteStream.getTracks().some((existing) => existing.id === event.track.id)) {
      remoteStream.addTrack(event.track);
      added = true;
    }
  }

  return added;
}

export async function flushPendingIceCandidates(pc, pendingQueue) {
  if (!pc?.remoteDescription || !Array.isArray(pendingQueue) || pendingQueue.length === 0) {
    return 0;
  }
  const queued = pendingQueue.splice(0, pendingQueue.length);
  let applied = 0;
  for (const candidate of queued) {
    try {
      const rtcCandidate =
        typeof RTCIceCandidate !== 'undefined' ? new RTCIceCandidate(candidate) : candidate;
      await pc.addIceCandidate(rtcCandidate);
      applied += 1;
    } catch {
      // Ignore malformed/stale late candidate
    }
  }
  return applied;
}

export async function measureConnectionQuality(pc) {
  if (!pc || typeof pc.getStats !== 'function') return '';
  try {
    const stats = await pc.getStats();
    let rttMs = null;
    let packetsLost = 0;
    let packetsReceived = 0;

    stats.forEach((report) => {
      if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated) {
        if (typeof report.currentRoundTripTime === 'number') {
          rttMs = report.currentRoundTripTime * 1000;
        }
      }
      if (report.type === 'inbound-rtp' && (report.kind === 'audio' || report.kind === 'video')) {
        packetsLost += Number(report.packetsLost || 0);
        packetsReceived += Number(report.packetsReceived || 0);
      }
    });

    const totalPackets = packetsLost + packetsReceived;
    const lossRate = totalPackets > 0 ? packetsLost / totalPackets : 0;

    if ((rttMs !== null && rttMs > 400) || lossRate > 0.08) return 'Poor';
    if ((rttMs !== null && rttMs > 180) || lossRate > 0.03) return 'Fair';
    if (rttMs !== null || packetsReceived > 0) return 'Good';
    return '';
  } catch {
    return '';
  }
}
