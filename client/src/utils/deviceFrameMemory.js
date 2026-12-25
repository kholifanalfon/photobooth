/**
 * Per-device frame memory helper.
 * Remembers the last selected frame per event in localStorage so new sessions
 * skip FrameSelector automatically, while Back from CameraSession returns to FrameSelector.
 */

export function getLockedFrameStorageKey(eventId) {
  const safeId = eventId ? String(eventId).trim() : 'default';
  return `photobooth_locked_frame_${safeId || 'default'}`;
}

function getStorage(storageOverride) {
  if (storageOverride) return storageOverride;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function saveDeviceFrame(eventId, config, storageOverride = null) {
  const storage = getStorage(storageOverride);
  if (!storage || !config) return false;

  const isCustom = Boolean(config.customFrame?.id);
  const payload = {
    isCustom,
    frameId: isCustom ? config.customFrame.id : (config.layoutType || 'STRIP_3'),
    layoutType: config.layoutType || 'STRIP_3',
    palette: config.palette || null,
    frameColor: config.frameColor || '#FFFFFF',
    updatedAt: Date.now()
  };

  try {
    storage.setItem(getLockedFrameStorageKey(eventId), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearDeviceFrame(eventId, storageOverride = null) {
  const storage = getStorage(storageOverride);
  if (!storage) return;
  try {
    storage.removeItem(getLockedFrameStorageKey(eventId));
  } catch {
    // ignore storage errors
  }
}

function computeCustomPhotoCount(chosen) {
  const slots = Array.isArray(chosen?.slots) ? chosen.slots.filter(Boolean) : [];
  const uniqueSlotsPhotoCount = slots.length > 0
    ? Math.max(1, ...slots.map((s, idx) => {
        const pIdx = Number(s?.photoIndex);
        return Number.isFinite(pIdx) ? pIdx + 1 : (idx + 1);
      }))
    : 4;
  return Number(chosen?.photoCount) > 0
    ? Number(chosen.photoCount)
    : uniqueSlotsPhotoCount;
}

export function loadDeviceFrame(eventId, availableCustomFrames = [], storageOverride = null) {
  const storage = getStorage(storageOverride);
  if (!storage) return null;

  const key = getLockedFrameStorageKey(eventId);
  let parsed = null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    parsed = JSON.parse(raw);
  } catch {
    clearDeviceFrame(eventId, storage);
    return null;
  }

  if (!parsed || !parsed.frameId) {
    clearDeviceFrame(eventId, storage);
    return null;
  }

  const validCustomFrames = (Array.isArray(availableCustomFrames) ? availableCustomFrames : [])
    .filter((f) => f && f.enabled !== false && Array.isArray(f.slots) && f.slots.length > 0);

  if (parsed.isCustom) {
    const matched = validCustomFrames.find((f) => f.id === parsed.frameId);
    if (!matched) {
      clearDeviceFrame(eventId, storage);
      return null;
    }
    return {
      layoutType: 'CUSTOM_4R',
      customFrame: matched,
      photoCount: computeCustomPhotoCount(matched),
      frameColor: '#FFFFFF'
    };
  }

  // If custom frames are now configured for the event, don't auto-lock a legacy built-in layout
  if (validCustomFrames.length > 0) {
    clearDeviceFrame(eventId, storage);
    return null;
  }

  return {
    layoutType: parsed.layoutType || parsed.frameId || 'STRIP_3',
    palette: parsed.palette || null,
    frameColor: parsed.frameColor || '#FFFFFF'
  };
}
