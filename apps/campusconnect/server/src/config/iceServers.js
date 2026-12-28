export function getIceServerConfig() {
  const stunRaw = process.env.CC_STUN_URLS ?? 'stun:stun.l.google.com:19302';
  const stunUrls = stunRaw
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);

  const turnRaw = process.env.CC_TURN_URLS ?? '';
  const turnUrls = turnRaw
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);

  const iceServers = [];
  if (stunUrls.length > 0) {
    iceServers.push({ urls: stunUrls });
  }

  const turnConfigured =
    turnUrls.length > 0 &&
    Boolean(process.env.CC_TURN_USERNAME?.trim()) &&
    Boolean(process.env.CC_TURN_CREDENTIAL?.trim());

  if (turnConfigured) {
    iceServers.push({
      urls: turnUrls,
      username: process.env.CC_TURN_USERNAME.trim(),
      credential: process.env.CC_TURN_CREDENTIAL.trim()
    });
  }

  return {
    iceServers,
    turnConfigured,
    warning: turnConfigured
      ? null
      : 'TURN relay server is not configured (CC_TURN_URLS / CC_TURN_USERNAME / CC_TURN_CREDENTIAL). WebRTC calls may fail across restrictive NATs or separate networks.'
  };
}
