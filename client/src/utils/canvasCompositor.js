import { resolvePhotoboothDynamicText, buildPhotoboothPreviewData } from '../constants/framePresets.js';
/**
 * High-Resolution Canvas Compositor Engine (300 DPI)
 * Assembles captured photos into print-ready photo strips or grid layouts
 * with aspect-ratio centering crop, frame colors, rounded photo corners, and branding text.
 */

import { PAPER_PRESETS } from '../constants/framePresets.js';
import {
  applyWebGLFilter,
  isWebGLFilterSupported,
  WEBGL_FILTER_PRESETS,
  parseCubeLUT,
  registerCubeLUT,
  loadCubeLUTFromUrl
} from './webglFilterEngine.js';

export {
  applyWebGLFilter,
  isWebGLFilterSupported,
  WEBGL_FILTER_PRESETS,
  parseCubeLUT,
  registerCubeLUT,
  loadCubeLUTFromUrl
};

export const FRAME_CONFIGS = {
  STRIP_3: {
    name: 'Photo Strip 3 Pose',
    photoCount: 3,
    canvasWidth: 600,
    canvasHeight: 1800,
    slots: [
      { x: 50, y: 100, width: 500, height: 420 },
      { x: 50, y: 560, width: 500, height: 420 },
      { x: 50, y: 1020, width: 500, height: 420 }
    ],
    footerY: 1650
  },
  STRIP_4: {
    name: 'Photo Strip 4 Pose',
    photoCount: 4,
    canvasWidth: 600,
    canvasHeight: 1800,
    slots: [
      { x: 50, y: 70, width: 500, height: 350 },
      { x: 50, y: 450, width: 500, height: 350 },
      { x: 50, y: 830, width: 500, height: 350 },
      { x: 50, y: 1210, width: 500, height: 350 }
    ],
    footerY: 1680
  },
  GRID_2X2: {
    name: 'Grid 2x2 Pose',
    photoCount: 4,
    canvasWidth: 1200,
    canvasHeight: 1800,
    slots: [
      { x: 70, y: 120, width: 510, height: 600 },
      { x: 620, y: 120, width: 510, height: 600 },
      { x: 70, y: 760, width: 510, height: 600 },
      { x: 620, y: 760, width: 510, height: 600 }
    ],
    footerY: 1550
  },
  POLAROID_1: {
    name: 'Polaroid Single Pose',
    photoCount: 1,
    canvasWidth: 1200,
    canvasHeight: 1500,
    slots: [
      { x: 100, y: 100, width: 1000, height: 1000 }
    ],
    footerY: 1300
  }
};

export const PHOTO_FILTER_GROUPS = [
  'Trending',
  'Clean & Bright',
  'Warm & Romantic',
  'Film & Vintage',
  'Editorial & B&W'
];

export const PHOTO_FILTER_PRESETS = [
  // Clean & Bright
  { id: 'natural', label: 'Natural', group: 'Clean & Bright', ctxFilter: 'none' },
  { id: 'korean_clean', label: 'Korean Clean', group: 'Clean & Bright', ctxFilter: 'brightness(1.08) contrast(0.96) saturate(0.94)' },
  { id: 'ivory', label: 'Ivory', group: 'Clean & Bright', ctxFilter: 'brightness(1.06) sepia(10%) saturate(0.88) contrast(0.98)' },
  { id: 'soft_glow', label: 'Soft Glow', group: 'Clean & Bright', ctxFilter: 'brightness(1.07) contrast(0.92) saturate(1.05)' },
  { id: 'studio_pop', label: 'Studio Pop', group: 'Clean & Bright', ctxFilter: 'contrast(1.12) saturate(1.14) brightness(1.03)' },

  // Warm & Romantic
  { id: 'golden_hour', label: 'Golden Hour', group: 'Warm & Romantic', ctxFilter: 'sepia(24%) saturate(1.22) brightness(1.05) contrast(1.02)' },
  { id: 'champagne', label: 'Champagne', group: 'Warm & Romantic', ctxFilter: 'sepia(18%) saturate(0.95) brightness(1.04) contrast(1.03)' },
  { id: 'honey', label: 'Honey', group: 'Warm & Romantic', ctxFilter: 'sepia(30%) saturate(1.28) brightness(1.04) hue-rotate(-5deg)' },
  { id: 'caramel', label: 'Caramel', group: 'Warm & Romantic', ctxFilter: 'sepia(40%) contrast(1.08) brightness(0.97) saturate(1.1)' },
  { id: 'pastel_rose', label: 'Pastel Rose', group: 'Warm & Romantic', ctxFilter: 'brightness(1.06) contrast(0.92) saturate(0.9) hue-rotate(-10deg) sepia(12%)' },

  // Film & Vintage
  { id: 'kodak_gold', label: 'Kodak Gold', group: 'Film & Vintage', ctxFilter: 'sepia(28%) contrast(1.1) saturate(1.25) brightness(1.02)' },
  { id: 'fuji_pro', label: 'Fuji Pro', group: 'Film & Vintage', ctxFilter: 'contrast(1.02) saturate(0.95) brightness(1.04) hue-rotate(8deg)' },
  { id: 'portra_soft', label: 'Portra Soft', group: 'Film & Vintage', ctxFilter: 'brightness(1.05) contrast(0.92) saturate(0.92) sepia(12%)' },
  { id: 'vintage_fade', label: 'Vintage Fade', group: 'Film & Vintage', ctxFilter: 'sepia(45%) contrast(0.9) brightness(1.04) saturate(0.82)' },
  { id: 'polaroid', label: 'Polaroid', group: 'Film & Vintage', ctxFilter: 'sepia(32%) contrast(1.05) brightness(1.03) saturate(0.9)' },

  // Editorial & B&W
  { id: 'arctic', label: 'Arctic', group: 'Editorial & B&W', ctxFilter: 'hue-rotate(15deg) saturate(0.85) brightness(1.06) contrast(1.04)' },
  { id: 'teal_cinema', label: 'Teal Cinema', group: 'Editorial & B&W', ctxFilter: 'hue-rotate(20deg) contrast(1.14) saturate(1.08) brightness(0.97)' },
  { id: 'moody_dark', label: 'Moody Dark', group: 'Editorial & B&W', ctxFilter: 'brightness(0.88) contrast(1.22) saturate(0.88)' },
  { id: 'bw_classic', label: 'B&W Classic', group: 'Editorial & B&W', ctxFilter: 'grayscale(100%) contrast(1.08)' },
  { id: 'bw_editorial', label: 'B&W Editorial', group: 'Editorial & B&W', ctxFilter: 'grayscale(100%) contrast(1.32) brightness(0.98)' },

  // Trending (.cube film emulations)
  { id: 'original', label: 'Original', group: 'Trending', ctxFilter: 'none' },
  { id: 'portra_400', label: 'Portra 400', group: 'Trending', ctxFilter: 'brightness(1.04) contrast(0.95) saturate(1.02) sepia(14%)' },
  { id: 'kodak_2383', label: 'Kodak 2383', group: 'Trending', ctxFilter: 'contrast(1.18) saturate(1.12) brightness(0.98) sepia(16%)' },
  { id: 'fuji_velvia', label: 'Fuji Velvia', group: 'Trending', ctxFilter: 'contrast(1.14) saturate(1.32) brightness(1.01)' },
  { id: 'kodachrome_64', label: 'Kodachrome 64', group: 'Trending', ctxFilter: 'sepia(22%) contrast(1.14) saturate(1.18) brightness(0.99)' },
  { id: 'ilford_hp5', label: 'Ilford HP5', group: 'Trending', ctxFilter: 'grayscale(100%) contrast(1.16) brightness(1.02)' }
];

export function resolveFilterCss(filterPreset = 'natural') {
  const found = PHOTO_FILTER_PRESETS.find((p) => p.id === filterPreset);
  return found ? found.ctxFilter : 'none';
}

function applyPixelFilterFallback(ctx, x, y, w, h, filterPreset) {
  if (!filterPreset || filterPreset === 'natural' || filterPreset === 'original') return;
  try {
    const sx = Math.max(0, Math.round(x));
    const sy = Math.max(0, Math.round(y));
    const sw = Math.min(ctx.canvas.width - sx, Math.round(w));
    const sh = Math.min(ctx.canvas.height - sy, Math.round(h));
    if (sw <= 0 || sh <= 0) return;
    const imgData = ctx.getImageData(sx, sy, sw, sh);
    const d = imgData.data;
    const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

    const adjust = (r, g, b, { br = 1, ct = 1, sat = 1, sep = 0, gray = false, rShift = 0, gShift = 0, bShift = 0 } = {}) => {
      if (gray) {
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        r = g = b = l;
      }
      if (sep > 0) {
        const sr = r * 0.393 + g * 0.769 + b * 0.189;
        const sg = r * 0.349 + g * 0.686 + b * 0.168;
        const sb = r * 0.272 + g * 0.534 + b * 0.131;
        r = r * (1 - sep) + sr * sep;
        g = g * (1 - sep) + sg * sep;
        b = b * (1 - sep) + sb * sep;
      }
      if (sat !== 1) {
        const avg = (r + g + b) / 3;
        r = avg + (r - avg) * sat;
        g = avg + (g - avg) * sat;
        b = avg + (b - avg) * sat;
      }
      if (ct !== 1) {
        r = (r - 128) * ct + 128;
        g = (g - 128) * ct + 128;
        b = (b - 128) * ct + 128;
      }
      r = r * br + rShift;
      g = g * br + gShift;
      b = b * br + bShift;
      return [clamp(r), clamp(g), clamp(b)];
    };

    const paramsMap = {
      korean_clean: { br: 1.08, ct: 0.96, sat: 0.94 },
      ivory: { br: 1.06, ct: 0.98, sat: 0.88, sep: 0.1 },
      soft_glow: { br: 1.07, ct: 0.92, sat: 1.05 },
      studio_pop: { br: 1.03, ct: 1.12, sat: 1.14 },
      golden_hour: { br: 1.05, ct: 1.02, sat: 1.22, sep: 0.24, rShift: 6 },
      champagne: { br: 1.04, ct: 1.03, sat: 0.95, sep: 0.18 },
      honey: { br: 1.04, ct: 1.0, sat: 1.28, sep: 0.3, rShift: 8, bShift: -4 },
      caramel: { br: 0.97, ct: 1.08, sat: 1.1, sep: 0.4, rShift: 6 },
      pastel_rose: { br: 1.06, ct: 0.92, sat: 0.9, sep: 0.12, rShift: 8, bShift: 4 },
      kodak_gold: { br: 1.02, ct: 1.1, sat: 1.25, sep: 0.28, rShift: 6 },
      fuji_pro: { br: 1.04, ct: 1.02, sat: 0.95, gShift: 4, bShift: 4 },
      portra_soft: { br: 1.05, ct: 0.92, sat: 0.92, sep: 0.12 },
      vintage_fade: { br: 1.04, ct: 0.9, sat: 0.82, sep: 0.45 },
      polaroid: { br: 1.03, ct: 1.05, sat: 0.9, sep: 0.32 },
      arctic: { br: 1.06, ct: 1.04, sat: 0.85, bShift: 10 },
      teal_cinema: { br: 0.97, ct: 1.14, sat: 1.08, gShift: 4, bShift: 12 },
      moody_dark: { br: 0.88, ct: 1.22, sat: 0.88 },
      bw_classic: { gray: true, ct: 1.08 },
      bw_editorial: { gray: true, ct: 1.32, br: 0.98 }
    };

    const params = paramsMap[filterPreset];
    if (!params) return;

    for (let i = 0; i < d.length; i += 4) {
      const [nr, ng, nb] = adjust(d[i], d[i + 1], d[i + 2], params);
      d[i] = nr;
      d[i + 1] = ng;
      d[i + 2] = nb;
    }
    ctx.putImageData(imgData, sx, sy);
  } catch {
    // Ignore CORS-tainted canvas or unsupported context errors
  }
}

function clamp(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.min(Math.max(n, min), max);
}

/**
 * Calculates crop dimensions and offsets to center-crop an image while filling the target slot (cover mode),
 * with optional normalized pan offsets (-1..1) and zoom (>= 1).
 *
 * @param {number} srcWidth - Source image width.
 * @param {number} srcHeight - Source image height.
 * @param {number} targetWidth - Destination slot width.
 * @param {number} targetHeight - Destination slot height.
 * @param {{ offsetX?: number, offsetY?: number, zoom?: number }} [transform] - Optional pan/zoom transform.
 * @returns {{ cropX: number, cropY: number, cropW: number, cropH: number, scale: number }}
 */
export function calculateCenterCrop(srcWidth, srcHeight, targetWidth, targetHeight, transform = {}) {
  const sW = Number(srcWidth) || 0;
  const sH = Number(srcHeight) || 0;
  const tW = Number(targetWidth) || 0;
  const tH = Number(targetHeight) || 0;

  if (sW <= 0 || sH <= 0 || tW <= 0 || tH <= 0) {
    return { cropX: 0, cropY: 0, cropW: tW, cropH: tH, scale: 1 };
  }
  const baseScale = Math.max(tW / sW, tH / sH);
  const zoom = clamp(transform?.zoom ?? 1, 1, 2.5);
  const scale = baseScale * zoom;
  const cropW = tW / scale;
  const cropH = tH / scale;
  const maxShiftX = Math.max(0, (sW - cropW) / 2);
  const maxShiftY = Math.max(0, (sH - cropH) / 2);
  const offsetX = clamp(transform?.offsetX ?? 0, -1, 1);
  const offsetY = clamp(transform?.offsetY ?? 0, -1, 1);
  const cropX = maxShiftX + offsetX * maxShiftX;
  const cropY = maxShiftY + offsetY * maxShiftY;
  return { cropX, cropY, cropW, cropH, scale };
}

/**
 * Safely draws a rounded rectangle path on CanvasRenderingContext2D.
 * Fallbacks to arcTo or standard rect when roundRect is not supported.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {number|number[]} [radius=0]
 */
export function drawRoundRect(ctx, x, y, width, height, radius = 0) {
  const numX = Number(x) || 0;
  const numY = Number(y) || 0;
  const numW = Number(width) || 0;
  const numH = Number(height) || 0;
  const normRadius = typeof radius === 'number'
    ? radius
    : (Array.isArray(radius) && typeof radius[0] === 'number' ? radius[0] : (Number(radius) || 0));

  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(numX, numY, numW, numH, normRadius);
  } else if (typeof ctx.arcTo === 'function') {
    const r = Math.min(Math.max(0, normRadius), numW / 2, numH / 2);
    if (r <= 0) {
      if (typeof ctx.rect === 'function') {
        ctx.rect(numX, numY, numW, numH);
      }
      return;
    }
    ctx.moveTo(numX + r, numY);
    ctx.lineTo(numX + numW - r, numY);
    ctx.arcTo(numX + numW, numY, numX + numW, numY + r, r);
    ctx.lineTo(numX + numW, numY + numH - r);
    ctx.arcTo(numX + numW, numY + numH, numX + numW - r, numY + numH, r);
    ctx.lineTo(numX + r, numY + numH);
    ctx.arcTo(numX, numY + numH, numX, numY + numH - r, r);
    ctx.lineTo(numX, numY + r);
    ctx.arcTo(numX, numY, numX + r, numY, r);
    ctx.closePath();
  } else if (typeof ctx.rect === 'function') {
    ctx.rect(numX, numY, numW, numH);
  }
}

/**
 * Loads an image from a URL or data URI into an HTMLImageElement.
 *
 * @param {string} src
 * @param {number} [timeoutMs=10000]
 * @returns {Promise<HTMLImageElement>}
 */
export function loadImage(src, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new Error('Image constructor is not available in current environment'));
      return;
    }
    const img = new Image();
    let timer = null;
    if (timeoutMs > 0 && typeof setTimeout !== 'undefined') {
      timer = setTimeout(() => {
        img.onload = null;
        img.onerror = null;
        reject(new Error(`Timeout loading image after ${timeoutMs}ms: ${src}`));
      }, timeoutMs);
    }
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (timer) clearTimeout(timer);
      resolve(img);
    };
    img.onerror = (err) => {
      if (timer) clearTimeout(timer);
      reject(new Error(`Failed to load image: ${err?.message || 'unknown error'}`));
    };
    img.src = src;
  });
}

/**
 * Assembles captured photos into a 300 DPI composite photo strip or 4R grid layout.
 *
 * @param {Array<string|object>} photos - Image sources (data URLs, URLs, or preloaded Image/Canvas objects)
 * @param {object} [options]
 * @param {string} [options.layoutType='STRIP_3'] - Key in FRAME_CONFIGS
 * @param {string} [options.frameColor='#FFFFFF'] - Background hex or color name
 * @param {string} [options.textColor='#1e293b'] - Font color
 * @param {string} [options.eventTitle='PHOTOBOOTH MEMORY'] - Main branding header
 * @param {string} [options.dateText] - Date subtitle
 * @param {HTMLCanvasElement} [options.customCanvas] - Optional pre-existing canvas element
 * @returns {Promise<{ dataUrl: string, width: number, height: number }>}
 */
export async function composePhotosToFrame(photos = [], options = {}) {
  const {
    layoutType = 'STRIP_3',
    frameColor = '#FFFFFF',
    textColor = '#1e293b',
    eventTitle = 'PHOTOBOOTH MEMORY',
    dateText = new Date().toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' }),
    customCanvas = null,
    customFrame = null,
    filterPreset = 'original',
    slotTransforms = {},
    preserveEmptySlots = false
  } = options;
  const activeCssFilter = resolveFilterCss(filterPreset);

  const isCustomFrame = Boolean(
    customFrame &&
    customFrame.enabled &&
    Array.isArray(customFrame.slots) &&
    customFrame.slots.length > 0
  );

  const paperKey = customFrame?.paperSize || '4R';
  const paperPreset = (PAPER_PRESETS && PAPER_PRESETS[paperKey]) || {
    portrait: { width: 1200, height: 1800 },
    landscape: { width: 1800, height: 1200 },
    hasOrientation: true
  };
  const isLandscape = paperPreset.hasOrientation && customFrame?.orientation === 'landscape';
  let customWidth = isLandscape ? paperPreset.landscape.width : paperPreset.portrait.width;
  let customHeight = isLandscape ? paperPreset.landscape.height : paperPreset.portrait.height;

  if (Number(customFrame?.width) > 0 && Number(customFrame?.height) > 0) {
    const rawW = Number(customFrame.width);
    const rawH = Number(customFrame.height);
    if (paperKey === 'image' || rawW === rawH) {
      customWidth = rawW;
      customHeight = rawH;
    } else if (isLandscape) {
      customWidth = Math.max(rawW, rawH);
      customHeight = Math.min(rawW, rawH);
    } else {
      customWidth = Math.min(rawW, rawH);
      customHeight = Math.max(rawW, rawH);
    }
  }

  const config = FRAME_CONFIGS[layoutType] || FRAME_CONFIGS.STRIP_3;
  const canvasWidth = isCustomFrame ? customWidth : config.canvasWidth;
  const canvasHeight = isCustomFrame ? customHeight : config.canvasHeight;
  const activeSlots = isCustomFrame ? customFrame.slots : config.slots;

  let canvas = customCanvas;
  if (!canvas) {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      canvas = document.createElement('canvas');
    } else {
      throw new Error('Canvas is not available. Please pass customCanvas in non-browser environments.');
    }
  }

  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not get 2D context from canvas');
  }

  // 1. Draw frame base background
  ctx.fillStyle = frameColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // If customFrame has an image, determine if it should be drawn as BACKGROUND or OVERLAY:
  // JPEGs have NO alpha transparency. Drawing an opaque JPEG on top of photos will ALWAYS cover and hide them.
  // Therefore, JPEGs and any frame where layerMode !== 'overlay' MUST be drawn as background FIRST!
  const isJpeg = Boolean(customFrame?.imageUrl && customFrame.imageUrl.match(/\.(jpe?g)($|\?)/i));
  const isOverlayMode = Boolean(
    isCustomFrame &&
    customFrame.imageUrl &&
    !isJpeg &&
    (customFrame.layerMode === 'overlay' || customFrame.layerMode === 'front')
  );

  let frameImg = null;
  if (isCustomFrame && customFrame.imageUrl) {
    try {
      frameImg = await loadImage(customFrame.imageUrl);
    } catch (overlayErr) {
      console.warn('Failed to load custom frame image:', overlayErr);
    }
  }

  // Helper to draw custom frame image with custom position, scale, and optional mirroring
  const drawCustomFrameImage = (img) => {
    const imgX = Number(customFrame.imageX) || 0;
    const imgY = Number(customFrame.imageY) || 0;
    const imgW = Number(customFrame.imageWidth) > 0
      ? Number(customFrame.imageWidth)
      : (customFrame.imageMirror ? Math.round(canvas.width / 2) : canvas.width);
    const imgH = Number(customFrame.imageHeight) > 0
      ? Number(customFrame.imageHeight)
      : canvas.height;

    // Draw main frame image
    ctx.drawImage(img, imgX, imgY, imgW, imgH);

    // If mirror image is enabled, draw the mirrored frame image
    if (customFrame.imageMirror) {
      const mX = customFrame.mirrorImageX !== undefined && customFrame.mirrorImageX !== null
        ? Number(customFrame.mirrorImageX)
        : Math.round(canvas.width - imgX - imgW);
      const mY = customFrame.mirrorImageY !== undefined && customFrame.mirrorImageY !== null
        ? Number(customFrame.mirrorImageY)
        : imgY;
      const mW = Number(customFrame.mirrorImageWidth) > 0 ? Number(customFrame.mirrorImageWidth) : imgW;
      const mH = Number(customFrame.mirrorImageHeight) > 0 ? Number(customFrame.mirrorImageHeight) : imgH;
      const flip = Boolean(customFrame.mirrorImageFlip);

      ctx.save();
      if (flip) {
        ctx.translate(mX + mW / 2, mY + mH / 2);
        ctx.scale(-1, 1);
        ctx.drawImage(img, -mW / 2, -mH / 2, mW, mH);
      } else {
        ctx.drawImage(img, mX, mY, mW, mH);
      }
      ctx.restore();
    }
  };

  // Draw custom frame image as background if not in overlay mode
  if (isCustomFrame && frameImg && !isOverlayMode) {
    drawCustomFrameImage(frameImg);
  }

  // 2. Draw slots with aspect-ratio centering crop matching exact configured width and height
  for (let i = 0; i < activeSlots.length; i++) {
    const slot = activeSlots[i];
    const slotX = Number(slot.x) || 0;
    const slotY = Number(slot.y) || 0;
    const slotW = Number(slot.width) || 100;
    const slotH = Number(slot.height) || 100;
    const radius = Number(slot.radius) >= 0 ? Number(slot.radius) : (isCustomFrame ? 0 : 12);
    const borderWidth = Number(slot.borderWidth) >= 0 ? Number(slot.borderWidth) : 0;
    const borderColor = slot.borderColor || '#FFFFFF';

    // For custom frames (e.g. double strip / mirror slots), support explicit slot.photoIndex.
    // When preserveEmptySlots is true (partial mini preview), leave untaken slots empty instead of repeating another photo.
    const targetPhotoIdx = (slot.photoIndex !== undefined && slot.photoIndex !== null)
      ? Number(slot.photoIndex)
      : (preserveEmptySlots ? i : (photos.length > 0 ? i % photos.length : i));

    const photoSrc = isCustomFrame
      ? (preserveEmptySlots
          ? (photos[targetPhotoIdx] || null)
          : (photos[targetPhotoIdx] || (photos.length > 0 ? photos[targetPhotoIdx % photos.length] : null)))
      : photos[i];

    if (photoSrc) {
      const img = (typeof photoSrc === 'object' && photoSrc !== null && 'width' in photoSrc && 'height' in photoSrc)
        ? photoSrc
        : await loadImage(photoSrc);

      // Center crop calculation ensuring photo fills exact slot width and height (cover mode).
      // Key by targetPhotoIdx first so mirrored slots automatically follow their source photo's crop & pan.
      const slotTransform = (slotTransforms && (slotTransforms[targetPhotoIdx] || slotTransforms[i])) || {};
      const { cropX, cropY, cropW, cropH } = calculateCenterCrop(
        img.width,
        img.height,
        slotW,
        slotH,
        slotTransform
      );

      const slotRotationRad = slot.rotation ? (Number(slot.rotation) * Math.PI) / 180 : 0;
      const cropRotationDeg = Number(slotTransform.rotation) || 0;
      const cropRotationRad = (cropRotationDeg * Math.PI) / 180;
      const slotCx = slotX + slotW / 2;
      const slotCy = slotY + slotH / 2;

      ctx.save();
      if (slotRotationRad) {
        ctx.translate(slotCx, slotCy);
        ctx.rotate(slotRotationRad);
        ctx.translate(-slotCx, -slotCy);
      }
      // Rounded slot clip using exact slot width and height
      ctx.beginPath();
      drawRoundRect(ctx, slotX, slotY, slotW, slotH, radius);
      ctx.clip();

      if (cropRotationRad) {
        const cos = Math.abs(Math.cos(cropRotationRad));
        const sin = Math.abs(Math.sin(cropRotationRad));
        const rotScale = Math.max(1, (slotW * cos + slotH * sin) / slotW, (slotW * sin + slotH * cos) / slotH);
        ctx.translate(slotCx, slotCy);
        ctx.rotate(cropRotationRad);
        ctx.scale(rotScale, rotScale);
        ctx.translate(-slotCx, -slotCy);
      }

      const shouldFilter = filterPreset && filterPreset !== 'natural' && filterPreset !== 'original';
      const webglFiltered = shouldFilter
        ? applyWebGLFilter(img, filterPreset, img.naturalWidth || img.width, img.naturalHeight || img.height)
        : null;

      if (webglFiltered) {
        ctx.drawImage(webglFiltered, cropX, cropY, cropW, cropH, slotX, slotY, slotW, slotH);
      } else {
        const hasCanvasFilter = 'filter' in ctx && typeof ctx.filter === 'string';
        if (hasCanvasFilter && activeCssFilter !== 'none') {
          ctx.filter = activeCssFilter;
        }
        ctx.drawImage(img, cropX, cropY, cropW, cropH, slotX, slotY, slotW, slotH);
        if (hasCanvasFilter && activeCssFilter !== 'none') {
          ctx.filter = 'none';
        } else if (!hasCanvasFilter && activeCssFilter !== 'none') {
          applyPixelFilterFallback(ctx, slotX, slotY, slotW, slotH, filterPreset);
        }
      }
      ctx.restore();

      // Draw custom border if configured (borderWidth > 0)
      if (isCustomFrame && borderWidth > 0) {
        ctx.save();
        if (slotRotationRad) {
          ctx.translate(slotCx, slotCy);
          ctx.rotate(slotRotationRad);
          ctx.translate(-slotCx, -slotCy);
        }
        ctx.beginPath();
        drawRoundRect(ctx, slotX, slotY, slotW, slotH, radius);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = borderWidth;
        ctx.stroke();
        ctx.restore();
      } else if (!isCustomFrame) {
        ctx.beginPath();
        drawRoundRect(ctx, slotX, slotY, slotW, slotH, radius);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else if (isCustomFrame && borderWidth > 0) {
      ctx.save();
      ctx.beginPath();
      drawRoundRect(ctx, slotX, slotY, slotW, slotH, radius);
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = borderWidth;
      ctx.stroke();
      ctx.restore();
    }
  }

  // 3. If overlay mode (PNG with transparent cutouts), draw frame on top of photos
  if (isCustomFrame && frameImg && isOverlayMode) {
    drawCustomFrameImage(frameImg);
  } else if (!isCustomFrame) {
    // 4. Draw Branding & Footer for standard presets
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText(eventTitle, canvas.width / 2, config.footerY);

    ctx.fillStyle = textColor === '#FFFFFF' ? '#e2e8f0' : '#64748b';
    ctx.font = '24px sans-serif';
    ctx.fillText(dateText, canvas.width / 2, config.footerY + 45);
  }

  // 3b. Draw custom text layers (if any) for custom frames
  if (isCustomFrame && Array.isArray(customFrame.textLayers) && customFrame.textLayers.length > 0) {
    customFrame.textLayers.forEach((layer) => {
      if (!layer) return;
      let landingCfg = {};
      try {
        landingCfg = JSON.parse(window.localStorage.getItem('photobooth_landing_config') || '{}');
      } catch {}
      const dynamicData = buildPhotoboothPreviewData({
        title: eventTitle || landingCfg.title,
        coupleNames: landingCfg.coupleNames || landingCfg.frameBottomText,
        subtitle: landingCfg.subtitle,
        eventDate: dateText || landingCfg.frameTopText || landingCfg.eventDate,
        venue: landingCfg.venue,
        footer: landingCfg.footer,
      });
      let rawText = resolvePhotoboothDynamicText(layer, dynamicData);
      if (!rawText) return;

      if (layer.textTransform === 'uppercase') rawText = rawText.toUpperCase();
      else if (layer.textTransform === 'capitalize') {
        rawText = rawText.replace(/\b\w/g, (c) => c.toUpperCase());
      }

      if (layer.textOrientation === 'upright' && (layer.textStyle || 'normal') === 'normal') {
        rawText = rawText.split('').join('\n');
      }

      const fontSize = Number(layer.fontSize) || 36;
      const fontWeight = layer.fontWeight || 600;
      const fontStyle = layer.fontStyle || 'normal';
      const fontFamily = layer.fontFamily || 'sans-serif';
      const lineHeight = fontSize * (Number(layer.lineHeight) || 1.2);
      const x = layer.x != null ? Number(layer.x) : canvas.width / 2;
      const y = layer.y != null ? Number(layer.y) : 100;
      const align = layer.align || 'center';
      const maxWidth = layer.maxWidth ? Number(layer.maxWidth) : 0;
      const rotationRad = layer.rotation ? (Number(layer.rotation) * Math.PI) / 180 : 0;

      ctx.save();
      ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
      ctx.fillStyle = layer.color || '#1E293B';
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';

      const lines = [];
      rawText.split('\n').forEach((paragraph) => {
        if (!maxWidth || layer.wrap === false) {
          lines.push(paragraph);
          return;
        }
        const words = paragraph.split(' ');
        let current = words[0] || '';
        for (let w = 1; w < words.length; w++) {
          const test = `${current} ${words[w]}`;
          if (ctx.measureText(test).width > maxWidth && current) {
            lines.push(current);
            current = words[w];
          } else {
            current = test;
          }
        }
        lines.push(current);
      });

      ctx.translate(x, y);
      if (layer.textStyle === 'bottom-top') ctx.rotate(Math.PI);
      if (rotationRad) ctx.rotate(rotationRad);

      const totalH = lines.length * lineHeight;
      let startY = -totalH / 2 + lineHeight / 2;
      lines.forEach((line) => {
        ctx.fillText(line, 0, startY);
        startY += lineHeight;
      });
      ctx.restore();
    });
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
  return {
    dataUrl,
    width: canvas.width,
    height: canvas.height
  };
}

/**
 * Renders a single photo filling the active paper size (300 DPI) edge-to-edge
 * using center-crop math without frame graphics or overlays.
 *
 * @param {string|HTMLImageElement} photoSource - Photo URL, base64 dataUri, or Image element
 * @param {Object} [options]
 * @param {string} [options.paperSize='4R'] - '4R' | '3x5cm' | '5x5cm'
 * @param {string} [options.orientation='portrait'] - 'portrait' | 'landscape'
 * @param {HTMLCanvasElement} [options.customCanvas] - Optional canvas
 * @param {Object} [options.customFrame] - Optional custom frame definition for dimensions
 * @returns {Promise<{ canvas: HTMLCanvasElement, dataUrl: string, width: number, height: number }>}
 */
export async function renderPhotoToPaper(photoSource, options = {}) {
  const {
    paperSize = '4R',
    orientation = 'portrait',
    customCanvas = null,
    customFrame = null,
    filterPreset = 'original',
    slotTransforms = {},
    preserveEmptySlots = false
  } = options;
  const activeCssFilter = resolveFilterCss(filterPreset);

  const paperKey = customFrame?.paperSize || paperSize || '4R';
  const paperPreset = (PAPER_PRESETS && PAPER_PRESETS[paperKey]) || {
    portrait: { width: 1200, height: 1800 },
    landscape: { width: 1800, height: 1200 },
    hasOrientation: true
  };

  const activeOrientation = customFrame?.orientation || orientation || 'portrait';
  const isLandscape = paperPreset.hasOrientation && activeOrientation === 'landscape';
  let canvasWidth = isLandscape ? paperPreset.landscape.width : paperPreset.portrait.width;
  let canvasHeight = isLandscape ? paperPreset.landscape.height : paperPreset.portrait.height;

  if (Number(customFrame?.width) > 0 && Number(customFrame?.height) > 0) {
    const rawW = Number(customFrame.width);
    const rawH = Number(customFrame.height);
    if (paperKey === 'image' || rawW === rawH) {
      canvasWidth = rawW;
      canvasHeight = rawH;
    } else if (isLandscape) {
      canvasWidth = Math.max(rawW, rawH);
      canvasHeight = Math.min(rawW, rawH);
    } else {
      canvasWidth = Math.min(rawW, rawH);
      canvasHeight = Math.max(rawW, rawH);
    }
  }

  let canvas = customCanvas;
  if (!canvas) {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      canvas = document.createElement('canvas');
    } else {
      throw new Error('Canvas is not available. Please pass customCanvas in non-browser environments.');
    }
  }

  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not get 2D context from canvas');
  }

  // Clear / fill white background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (photoSource) {
    let img;
    if (typeof photoSource === 'string') {
      img = await loadImage(photoSource);
    } else {
      img = photoSource;
    }

    if (img && (img.width || img.naturalWidth) && (img.height || img.naturalHeight)) {
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      const crop = calculateCenterCrop(srcW, srcH, canvas.width, canvas.height);
      ctx.drawImage(img, crop.cropX, crop.cropY, crop.cropW, crop.cropH, 0, 0, canvas.width, canvas.height);
    }
  }

  const dataUrl = canvas.toDataURL ? canvas.toDataURL('image/jpeg', 0.95) : '';
  return {
    canvas,
    dataUrl,
    width: canvas.width,
    height: canvas.height
  };
}
