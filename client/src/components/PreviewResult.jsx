import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Printer, QrCode, RefreshCcw, CheckCircle2, AlertCircle, Loader2, Layers, Image as ImageIcon, Check, SlidersHorizontal, Sparkles, Move, RotateCcw, ArrowLeftRight, ChevronDown } from 'lucide-react';
import { composePhotosToFrame, renderPhotoToPaper, PHOTO_FILTER_PRESETS, PHOTO_FILTER_GROUPS } from '../utils/canvasCompositor.js';
import {
  clampCropValue,
  getPointerDistance,
  computePinchZoom,
  computePanOffsets
} from '../utils/cropGestureMath.js';
import QrModal from './QrModal.jsx';
import ResetConfirmModal from './ResetConfirmModal.jsx';
import PrintProgressModal from './PrintProgressModal.jsx';
import { bluetoothPrinter } from '../utils/bluetoothPrinter.js';
import { printWithBrowserDialog } from '../utils/browserPrint.js';

import { resolveApiUrl } from '../utils/apiConfig.js';
export { resolveApiUrl };

export default function PreviewResult({
  photos = [],
  initialCrops = {},
  layoutConfig = {},
  onResetSession,
  sessionId,
  eventId,
  apiBaseUrl,
  initialCompositeUrl = null,
  printerConfig: propPrinterConfig = null
}) {
  // Existing 8 useState hooks preserved in exact order for test harness index stability
  const [compositeUrl, setCompositeUrl] = useState(initialCompositeUrl);
  const [isQrOpen, setIsQrOpen] = useState(false);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [qrCodeDataUri, setQrCodeDataUri] = useState(null);
  const [downloadUrl, setDownloadUrl] = useState(null);
  const [printStatus, setPrintStatus] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);

  // States for Full Frame vs Foto Saja (Raw Photo) printing
  const [printMode, setPrintMode] = useState('frame'); // 'frame' | 'raw'
  const [selectedPoseIndices, setSelectedPoseIndices] = useState(() => {
    const total = (initialCompositeUrl ? 1 : 0) + (Array.isArray(photos) ? photos.length : 0);
    return Array.from({ length: total }, (_, idx) => idx);
  });
  const [activePreviewPoseIndex, setActivePreviewPoseIndex] = useState(0);
  const [rawPhotoUrls, setRawPhotoUrls] = useState({});
  const [isPrintChoiceOpen, setIsPrintChoiceOpen] = useState(false);
  const [uploadError, setUploadError] = useState(false);
  const [fullFrameCopies, setFullFrameCopies] = useState(1);
  const [itemCopies, setItemCopies] = useState({});
  const [selectedFilter, setSelectedFilter] = useState('natural');
  const [activeStudioTab, setActiveStudioTab] = useState('filters');
  const [activeFilterGroup, setActiveFilterGroup] = useState(() => PHOTO_FILTER_GROUPS[0] || 'TRENDING');
  const [staticFilterThumb, setStaticFilterThumb] = useState(null);
  const [openFilterGroups, setOpenFilterGroups] = useState(() =>
    PHOTO_FILTER_GROUPS.reduce((acc, group) => ({ ...acc, [group]: true }), {})
  );

  useEffect(() => {
    const firstPhoto = Array.isArray(photos) && photos.length > 0 ? photos[0] : null;
    if (!firstPhoto || typeof document === 'undefined' || typeof Image === 'undefined') {
      setStaticFilterThumb(null);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        const size = 120;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const sw = img.naturalWidth || img.width || size;
        const sh = img.naturalHeight || img.height || size;
        const side = Math.min(sw, sh);
        const sx = (sw - side) / 2;
        const sy = (sh - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        setStaticFilterThumb(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        if (!cancelled) setStaticFilterThumb(null);
      }
    };
    img.onerror = () => {
      if (!cancelled) setStaticFilterThumb(null);
    };
    img.src = firstPhoto;

    return () => {
      cancelled = true;
    };
  }, [photos?.[0]]);
  const [slotTransforms, setSlotTransforms] = useState(() => (
    initialCrops && typeof initialCrops === 'object' ? { ...initialCrops } : {}
  ));
  const [isCropEditorOpen, setIsCropEditorOpen] = useState(true);
  const [isSaved, setIsSaved] = useState(false);
  const [showSavedBadge, setShowSavedBadge] = useState(false);
  const savedBadgeTimerRef = useRef(null);
  const cropViewportRef = useRef(null);
  const wheelStateRef = useRef({ safeSlotIdx: 0, currentTransform: { offsetX: 0, offsetY: 0, zoom: 1 } });

  const applyCoverCropStyle = (imgEl, transform) => {
    const slotEl = imgEl?.parentElement;
    if (!imgEl || !slotEl || !imgEl.naturalWidth || !imgEl.naturalHeight) return;
    const rect = slotEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const natW = imgEl.naturalWidth;
    const natH = imgEl.naturalHeight;
    const z = clampCropValue(transform?.zoom ?? 1, 1, 2.5);
    const baseScale = Math.max(rect.width / natW, rect.height / natH);
    const rotDeg = Number(transform?.rotation) || 0;
    const rad = (rotDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const rawW = natW * baseScale * z;
    const rawH = natH * baseScale * z;
    const rotScale = rotDeg !== 0
      ? Math.max(1, (rect.width * cos + rect.height * sin) / rawW, (rect.width * sin + rect.height * cos) / rawH)
      : 1;
    const drawW = rawW * rotScale;
    const drawH = rawH * rotScale;
    const maxShiftX = Math.max(0, (drawW - rect.width) / 2);
    const maxShiftY = Math.max(0, (drawH - rect.height) / 2);
    const ox = clampCropValue(transform?.offsetX ?? 0, -1, 1);
    const oy = clampCropValue(transform?.offsetY ?? 0, -1, 1);
    const tx = -ox * maxShiftX;
    const ty = -oy * maxShiftY;
    imgEl.style.width = `${drawW}px`;
    imgEl.style.height = `${drawH}px`;
    imgEl.style.maxWidth = 'none';
    imgEl.style.maxHeight = 'none';
    imgEl.style.transformOrigin = 'center center';
    imgEl.style.transform = `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) rotate(${transform?.rotation || 0}deg)`;
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const imgs = document.querySelectorAll('img[data-crop-slot-idx]');
    imgs.forEach((imgEl) => {
      const idx = Number(imgEl.getAttribute('data-crop-slot-idx'));
      if (!Number.isNaN(idx)) {
        applyCoverCropStyle(imgEl, slotTransforms[idx] || { offsetX: 0, offsetY: 0, zoom: 1 });
      }
    });
  }, [slotTransforms, activePreviewPoseIndex, isCropEditorOpen]);

  useEffect(() => {
    const el = cropViewportRef.current;
    if (!el) return undefined;

    const handleWheel = (e) => {
      e.preventDefault();
      const { safeSlotIdx: slotIdx, currentTransform: transform } = wheelStateRef.current;
      const step = e.ctrlKey ? -e.deltaY * 0.01 : -e.deltaY * 0.002;
      const nextZoom = clampCropValue(Number(((transform.zoom || 1) + step).toFixed(3)), 1, 2.5);
      setSlotTransforms((prev) => ({
        ...prev,
        [slotIdx]: { ...transform, zoom: nextZoom }
      }));
      setQrCodeDataUri(null);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const normalizeDownloadUrl = (raw) => {
    if (!raw || typeof window === 'undefined') return raw;
    try {
      const parsed = new URL(raw, window.location.origin);
      if (
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        return `${window.location.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
      return raw;
    } catch {
      return raw;
    }
  };
  const [activeCropSlot, setActiveCropSlot] = useState(null);
  const [photoOrder, setPhotoOrder] = useState(() => (Array.isArray(photos) ? photos.map((_, idx) => idx) : []));

  const printTimerRef = useRef(null);
  const isPrintingRef = useRef(false);
  const hasAutoPrintedRef = useRef(false);
  const hasAutoSavedRef = useRef(false);
  const isMountedRef = useRef(true);
  const printCancelRef = useRef(false);
  const printProgressInfoRef = useRef({ currentSheet: 1, totalSheets: 1 });
  const dragStartRef = useRef(null);
  const activePointersRef = useRef(new Map());
  const pinchStartRef = useRef(null);

  // Choice items for print selection: Full Frame composite + all pose photos
  const choiceItems = [];
  if (compositeUrl) {
    choiceItems.push({
      id: 'composite',
      type: 'composite',
      label: 'Full Frame',
      url: compositeUrl,
      isComposite: true
    });
  }
  if (Array.isArray(photos)) {
    photos.forEach((photo, idx) => {
      if (!photo) return;
      choiceItems.push({
        id: `pose_${idx}`,
        poseIndex: idx,
        type: 'pose',
        label: `Foto #${idx + 1}`,
        url: rawPhotoUrls[idx] || photo,
        isComposite: false
      });
    });
  }

  // Track component mounted status across async operations & clear print timer on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (printTimerRef.current) {
        clearTimeout(printTimerRef.current);
        printTimerRef.current = null;
      }
    };
  }, []);

  // Sync selected poses when choice items change (default: all available choices selected by default)
  useEffect(() => {
    if (choiceItems.length > 0) {
      setSelectedPoseIndices(choiceItems.map((_, idx) => idx));
    }
  }, [compositeUrl, Array.isArray(photos) ? photos.length : 0]);

  // Handle escape key to dismiss Print Choice modal
  useEffect(() => {
    if (!isPrintChoiceOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsPrintChoiceOpen(false);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isPrintChoiceOpen]);

  const orderedPhotos = (Array.isArray(photos) && photoOrder.length === photos.length)
    ? photoOrder.map((origIdx) => photos[origIdx])
    : photos;

  const swapPhotoSlots = (fromIdx, toIdx) => {
    if (
      !Array.isArray(photos) ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= photos.length ||
      toIdx >= photos.length ||
      fromIdx === toIdx
    ) {
      return;
    }
    setPhotoOrder((prev) => {
      const base = prev.length === photos.length ? [...prev] : photos.map((_, i) => i);
      const tmp = base[fromIdx];
      base[fromIdx] = base[toIdx];
      base[toIdx] = tmp;
      return base;
    });
    setSlotTransforms((prev) => {
      const next = { ...prev };
      const fromT = next[fromIdx];
      const toT = next[toIdx];
      if (toT) next[fromIdx] = toT;
      else delete next[fromIdx];
      if (fromT) next[toIdx] = fromT;
      else delete next[toIdx];
      return next;
    });
    setActiveCropSlot(toIdx);
    setQrCodeDataUri(null);
  };

  // Compose Full Frame composite locally in canvas for instant preview
  useEffect(() => {
    let isSubscribed = true;

    async function renderComposite() {
      if (!orderedPhotos || orderedPhotos.length === 0) return;

      try {
        const res = await composePhotosToFrame(orderedPhotos, {
          layoutType: layoutConfig?.layoutType || 'STRIP_3',
          frameColor: layoutConfig?.palette?.hex || layoutConfig?.frameColor || '#FFFFFF',
          textColor: layoutConfig?.palette?.text || layoutConfig?.textColor || '#1e293b',
          customFrame: layoutConfig?.customFrame,
          filterPreset: selectedFilter,
          slotTransforms
        });

        if (isSubscribed && res?.dataUrl) {
          setCompositeUrl(res.dataUrl);
          setUploadError(false);
        }
      } catch (err) {
        if (typeof console !== 'undefined' && console.error) {
          console.error('Failed to compose photo frame:', err);
        }
        if (isSubscribed) {
          setUploadError(true);
        }
      }
    }

    renderComposite();

    return () => {
      isSubscribed = false;
    };
  }, [photos, photoOrder, layoutConfig, selectedFilter, slotTransforms]);

  // Build non-destructive metadata payload for PATCH /api/sessions/:id/metadata
  const buildMetadataPayload = () => {
    const cw = Number(layoutConfig?.customFrame?.width) || Number(layoutConfig?.customFrame?.canvasWidth) || 1200;
    const ch = Number(layoutConfig?.customFrame?.height) || Number(layoutConfig?.customFrame?.canvasHeight) || 1800;
    return {
      filter: selectedFilter,
      slotTransforms,
      photoOrder,
      frameId: layoutConfig?.customFrame?.id || null,
      frameUrl: layoutConfig?.customFrame?.imageUrl || layoutConfig?.customFrame?.overlayUrl || null,
      layerMode: layoutConfig?.customFrame?.layerMode || 'background',
      frameColor: layoutConfig?.palette?.hex || layoutConfig?.frameColor || '#FFFFFF',
      canvasWidth: cw,
      canvasHeight: ch,
      slots: Array.isArray(layoutConfig?.customFrame?.slots)
        ? layoutConfig.customFrame.slots.map((s) => ({
            x: (s.x / cw) * 100,
            y: (s.y / ch) * 100,
            width: (s.width / cw) * 100,
            height: (s.height / ch) * 100,
            radius: s.radius || 0
          }))
        : undefined
    };
  };

  // Disabled: saving is now triggered manually via the "Simpan" button
  useEffect(() => {
    return;
    if (!photos || photos.length === 0 || hasAutoSavedRef.current) return;
    hasAutoSavedRef.current = true;

    setIsUploading(true);

    async function autoSaveSession() {
      const activeSessionId = sessionId || `session_${Date.now()}`;
      const uploadEndpoint = resolveApiUrl('/api/photos/upload', apiBaseUrl);
      // Used by the server when this upload creates the session row
      const sessionMeta = {
        eventId: eventId || null,
        frameTemplate: layoutConfig?.id || 'custom',
        photoCount: photos.length
      };

      try {
        // Upload only original pose photos (HD from camera when URL, or data URI) to server & database in parallel
        const toDataUrl = async (src) => {
          if (!src || typeof src !== 'string') return '';
          if (src.startsWith('data:image/')) return src;
          const res = await fetch(src);
          if (!res.ok) throw new Error(`Failed to fetch HD photo (${res.status})`);
          const blob = await res.blob();
          return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Failed to read HD photo blob'));
            reader.readAsDataURL(blob);
          });
        };

        const uploadedPoseUrls = {};
        await Promise.all(
          photos.map(async (poseImg, i) => {
            if (!poseImg) return;
            try {
              const rawSrc = typeof poseImg === 'string' ? poseImg : (poseImg.url || poseImg.dataUrl || '');
              const imageBase64 = await toDataUrl(rawSrc);
              if (!imageBase64) return;
              const poseRes = await fetch(uploadEndpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  imageBase64,
                  sessionId: activeSessionId,
                  ...sessionMeta,
                  poseIndex: i + 1,
                  isComposite: false
                })
              });
              if (poseRes.ok) {
                const poseData = await poseRes.json();
                if (poseData?.rawUrl || poseData?.relativeUrl) {
                  uploadedPoseUrls[i] = resolveApiUrl(poseData.relativeUrl || poseData.rawUrl, apiBaseUrl);
                }
              }
            } catch (pErr) {
              if (typeof console !== 'undefined' && console.warn) {
                console.warn(`Failed to upload pose ${i + 1}:`, pErr);
              }
            }
          })
        );

        if (isMountedRef.current) {
          setRawPhotoUrls(uploadedPoseUrls);
        }

        // Trigger 1x metadata update immediately after image uploads finish
        if (activeSessionId) {
          const metaEndpoint = resolveApiUrl(`/api/sessions/${encodeURIComponent(activeSessionId)}/metadata`, apiBaseUrl);
          await fetch(metaEndpoint, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(buildMetadataPayload())
          }).catch(() => {});
        }
      } catch (err) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('Failed to auto-save session to backend:', err);
        }
      } finally {
        if (isMountedRef.current) {
          setIsUploading(false);
        }
      }
    }

    autoSaveSession();
  }, [compositeUrl, photos, sessionId, apiBaseUrl]);

  // Manual save handler: uploads composite frame + original pose photos + renderMetadata
  const handleSaveSession = async () => {
    if (!compositeUrl || !photos || photos.length === 0 || isUploading) return;
    setIsUploading(true);
    setUploadError(false);

    const activeSessionId = sessionId || `session_${Date.now()}`;
    const uploadEndpoint = resolveApiUrl('/api/photos/upload', apiBaseUrl);
    const sessionMeta = {
      eventId: eventId || null,
      frameTemplate: layoutConfig?.id || 'custom',
      photoCount: photos.length
    };

    try {
      // 1. Upload composite full frame (replaces any previous composite for this session)
      const compRes = await fetch(uploadEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: compositeUrl,
          sessionId: activeSessionId,
          ...sessionMeta,
          isComposite: true
        })
      });
      if (compRes.ok) {
        const compData = await compRes.json();
        if (isMountedRef.current) {
          const rawUrl = compData.downloadUrl || '';
          const normUrl = normalizeDownloadUrl(rawUrl);
          if (normUrl) setDownloadUrl(normUrl);
          if (compData.qrCodeDataUri && normUrl === rawUrl) {
            setQrCodeDataUri(compData.qrCodeDataUri);
          } else if (normUrl) {
            const qrRes = await fetch(resolveApiUrl('/api/photos/qr-generate', apiBaseUrl), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ url: normUrl })
            }).catch(() => null);
            if (qrRes?.ok) {
              const qrJson = await qrRes.json();
              if (qrJson?.qrCodeDataUri) setQrCodeDataUri(qrJson.qrCodeDataUri);
            }
          }
        }
      }

      // 2. Upload original pose photos
      const toDataUrl = async (src) => {
        if (!src || typeof src !== 'string') return '';
        if (src.startsWith('data:image/')) return src;
        const res = await fetch(src);
        if (!res.ok) throw new Error(`Failed to fetch photo (${res.status})`);
        const blob = await res.blob();
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Failed to read photo blob'));
          reader.readAsDataURL(blob);
        });
      };

      const uploadedPoseUrls = {};
      await Promise.all(
        photos.map(async (poseImg, i) => {
          if (!poseImg) return;
          try {
            const rawSrc = typeof poseImg === 'string' ? poseImg : (poseImg.url || poseImg.dataUrl || '');
            const imageBase64 = await toDataUrl(rawSrc);
            if (!imageBase64) return;
            const poseRes = await fetch(uploadEndpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                imageBase64,
                sessionId: activeSessionId,
                ...sessionMeta,
                poseIndex: i + 1,
                isComposite: false
              })
            });
            if (poseRes.ok) {
              const poseData = await poseRes.json();
              if (poseData?.rawUrl || poseData?.relativeUrl) {
                uploadedPoseUrls[i] = resolveApiUrl(poseData.relativeUrl || poseData.rawUrl, apiBaseUrl);
              }
            }
          } catch (pErr) {
            console.warn(`Failed to upload pose ${i + 1}:`, pErr);
          }
        })
      );

      if (isMountedRef.current) {
        setRawPhotoUrls(uploadedPoseUrls);
      }

      // 3. Persist renderMetadata to database
      await fetch(
        resolveApiUrl(`/api/sessions/${encodeURIComponent(activeSessionId)}/metadata`, apiBaseUrl),
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildMetadataPayload())
        }
      ).catch(() => {});

      hasAutoSavedRef.current = true;
      if (isMountedRef.current) {
        setIsSaved(true);
        setShowSavedBadge(true);
        if (savedBadgeTimerRef.current) clearTimeout(savedBadgeTimerRef.current);
        savedBadgeTimerRef.current = setTimeout(() => {
          if (isMountedRef.current) setShowSavedBadge(false);
        }, 2500);
      }
    } catch (err) {
      console.error('Failed to save session:', err);
      if (isMountedRef.current) {
        setUploadError(true);
      }
    } finally {
      if (isMountedRef.current) {
        setIsUploading(false);
      }
    }
  };

  // Mark unsaved whenever user changes filter, crop, or photo order
  useEffect(() => {
    setIsSaved(false);
  }, [selectedFilter, slotTransforms, photoOrder]);

  // Read autoPrint config from localStorage or prop once composite is ready and upload has finished
  useEffect(() => {
    if (!compositeUrl || isUploading || hasAutoPrintedRef.current) return;

    let printerConfig = {};
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        printerConfig = JSON.parse(window.localStorage.getItem('photobooth_landing_config') || '{}');
      } catch (e) {}
    }

    const effectiveConfig = {
      ...(propPrinterConfig || {}),
      ...printerConfig
    };

    if (effectiveConfig.autoPrint) {
      hasAutoPrintedRef.current = true;
      handlePrint('frame');
    }
  }, [compositeUrl, isUploading]);

  const handleDownloadQr = async () => {
    const targetUrl = compositeUrl;
    if (!targetUrl) return;

    setIsQrOpen(true);
    if (!qrCodeDataUri) {
      setIsUploading(true);
      try {
        const uploadEndpoint = resolveApiUrl('/api/photos/upload', apiBaseUrl);
        const res = await fetch(uploadEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: targetUrl,
            sessionId: sessionId || undefined,
            eventId: eventId || null,
            frameTemplate: layoutConfig?.id || 'custom',
            photoCount: Array.isArray(photos) ? photos.length : 1,
            isComposite: true
          })
        });

        if (!res.ok) {
          throw new Error(`Upload returned status ${res.status}`);
        }

        const data = await res.json();
        setQrCodeDataUri(data.qrCodeDataUri || null);
        setDownloadUrl(data.downloadUrl || targetUrl);
      } catch (err) {
        setDownloadUrl(targetUrl);
      } finally {
        setIsUploading(false);
      }
    }
  };

  const handlePrint = async (overrideMode, overrideIndices, overrideCopies) => {
    // Concurrency guard: ignore duplicate triggers while active print job is running
    if (isPrintingRef.current) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('Proses cetak sedang berlangsung, mengabaikan panggilan ganda.');
      }
      return;
    }

    const activeMode = overrideMode || printMode;
    const activeIndices = overrideIndices !== undefined ? overrideIndices : selectedPoseIndices;

    if (activeMode === 'frame') {
      if (!compositeUrl || isUploading) return;
    } else {
      if (activeIndices.length === 0 || isUploading) return;
    }

    let resolvedPrintJobs = [];

    try {
      isPrintingRef.current = true;
      printCancelRef.current = false;
      printProgressInfoRef.current = { currentSheet: 1, totalSheets: 1 };
      setIsPrinting(true);

      // 1. Live server fetch to ensure latest printer configuration is always applied
      let freshServerConfig = null;
      if (typeof window !== 'undefined' && window.location && window.location.host) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 1200);
          const res = await fetch(`/api/config/landing?t=${Date.now()}`, {
            signal: controller.signal,
            headers: { 'Cache-Control': 'no-cache' }
          });
          clearTimeout(timeoutId);
          if (res.ok) {
            const data = await res.json();
            freshServerConfig = data?.config || data;
            if (freshServerConfig && typeof window !== 'undefined' && window.localStorage) {
              try {
                window.localStorage.setItem('photobooth_landing_config', JSON.stringify(freshServerConfig));
              } catch (_) {}
            }
          }
        } catch (_) {}
      }

      // 2. Read local storage cache
      let storedConfig = {};
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          storedConfig = JSON.parse(window.localStorage.getItem('photobooth_landing_config') || '{}');
        } catch (e) {}
      }

      // Priority: freshServerConfig > storedConfig > propPrinterConfig
      const printerConfig = {
        ...(propPrinterConfig || {}),
        ...storedConfig,
        ...(freshServerConfig || {})
      };

      const printMethod = printerConfig.printMethod || 'kiosk';
      // Safety clamp: copies can only be between 1 and 3 to prevent runaway print loops
      const copies = Math.min(Math.max(1, Number(printerConfig.printCopies) || 1), 3);
      const printerName = printerConfig.printerName || 'Default System Printer';

      const printJobs = [];

      if (activeMode === 'frame') {
        const frameCopies = overrideCopies !== undefined ? overrideCopies : fullFrameCopies;
        printJobs.push({ url: compositeUrl, copies: frameCopies });
      } else {
        setPrintStatus('Menyiapkan lembar foto...');
        const targetIndices = activeIndices.length > 0 ? activeIndices : choiceItems.map((_, i) => i);
        for (const idx of targetIndices) {
          const item = choiceItems[idx];
          if (!item) continue;
          const copiesForThisItem = itemCopies[idx] || 1;
          if (item.isComposite) {
            printJobs.push({ url: item.url, copies: copiesForThisItem });
          } else {
            const poseIdx = item.poseIndex !== undefined ? item.poseIndex : idx;
            if (rawPhotoUrls[poseIdx]) {
              printJobs.push({ url: rawPhotoUrls[poseIdx], copies: copiesForThisItem });
            } else if (photos[poseIdx]) {
              try {
                const res = await renderPhotoToPaper(photos[poseIdx], {
                  paperSize: layoutConfig?.customFrame?.paperSize || '4R',
                  orientation: layoutConfig?.customFrame?.orientation || 'portrait',
                  customFrame: layoutConfig?.customFrame
                });
                if (res?.dataUrl) {
                  setRawPhotoUrls((prev) => ({ ...prev, [poseIdx]: res.dataUrl }));
                  printJobs.push({ url: res.dataUrl, copies: copiesForThisItem });
                } else {
                  printJobs.push({ url: photos[poseIdx], copies: copiesForThisItem });
                }
              } catch (err) {
                printJobs.push({ url: photos[poseIdx], copies: copiesForThisItem });
              }
            }
          }
        }
      }

      if (printJobs.length === 0) {
        isPrintingRef.current = false;
        setIsPrinting(false);
        return;
      }

      resolvedPrintJobs = printJobs;
      const totalSheetsToPrint = printJobs.reduce((sum, job) => sum + job.copies, 0);

      if (printMethod === 'bluetooth') {
        printProgressInfoRef.current = { currentSheet: 1, totalSheets: totalSheetsToPrint };
        setPrintStatus(`Menghubungkan Bluetooth (${totalSheetsToPrint} lembar)...`);
        try {
          if (typeof bluetoothPrinter !== 'undefined' && bluetoothPrinter.printImage) {
            if (!bluetoothPrinter.isConnected && typeof navigator !== 'undefined' && navigator.bluetooth) {
              setPrintStatus('Menyambungkan printer Bluetooth...');
              await bluetoothPrinter.connect();
            }

            const btDensity = Number(printerConfig.bluetoothDensity ?? 1);
            const btBrightness = Number(printerConfig.bluetoothBrightness ?? 0);
            const btContrast = Number(printerConfig.bluetoothContrast ?? 1.10);
            const btGamma = Number(printerConfig.bluetoothGamma ?? 1.15);
            const btDither = printerConfig.bluetoothDither || 'atkinson';
            const btSharpen = printerConfig.bluetoothSharpen !== false;
            const btLabelSize = printerConfig.bluetoothLabelSize || '50x50';
            const btLabelWidthMm = Number(printerConfig.bluetoothLabelWidthMm ?? 50);
            const btLabelHeightMm = btLabelSize === 'continuous' ? 0 : Number(printerConfig.bluetoothLabelHeightMm ?? 50);
            const btMarginMm = Number(printerConfig.bluetoothMarginMm ?? 0);
            const btFitMode = printerConfig.bluetoothFitMode || 'fit';
            const btAutoRotate = printerConfig.bluetoothAutoRotate !== false;
            const btOrientation = printerConfig.printOrientation || 'portrait';

            let sheetCounter = 0;
            for (let i = 0; i < printJobs.length; i++) {
              if (printCancelRef.current) break;
              const job = printJobs[i];
              for (let c = 0; c < job.copies; c++) {
                if (printCancelRef.current) break;
                sheetCounter++;
                printProgressInfoRef.current = { currentSheet: sheetCounter, totalSheets: totalSheetsToPrint };
                setPrintStatus(`Mencetak lembar ${sheetCounter} dari ${totalSheetsToPrint}...`);
                await bluetoothPrinter.printImage(job.url, {
                  printerModelPreset: printerConfig.printerModelPreset || 'b1_pro',
                  density: btDensity,
                  brightness: btBrightness,
                  contrast: btContrast,
                  gamma: btGamma,
                  ditherMethod: btDither,
                  sharpen: btSharpen,
                  labelWidthMm: btLabelWidthMm,
                  labelHeightMm: btLabelHeightMm,
                  marginMm: btMarginMm,
                  fitMode: btFitMode,
                  autoRotate: btAutoRotate,
                  orientation: btOrientation,
                  onProgress: (statusMsg) => {
                    setPrintStatus(`Lembar ${sheetCounter}/${totalSheetsToPrint}: ${statusMsg}`);
                  }
                });
                if (sheetCounter < totalSheetsToPrint && !printCancelRef.current) {
                  await new Promise((r) => setTimeout(r, 600));
                }
              }
            }
          }
          if (!printCancelRef.current) {
            setPrintStatus('Cetak Bluetooth Berhasil!');
            if (printTimerRef.current) clearTimeout(printTimerRef.current);
            printTimerRef.current = setTimeout(() => {
              setPrintStatus(null);
              printTimerRef.current = null;
            }, 3000);
          }
        } catch (btErr) {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('Bluetooth print error:', btErr);
          }
          setPrintStatus(`Bluetooth Error: ${btErr.message || 'Gagal cetak'}`);
          if (printTimerRef.current) clearTimeout(printTimerRef.current);
          printTimerRef.current = setTimeout(() => {
            setPrintStatus(null);
            printTimerRef.current = null;
          }, 4000);
        } finally {
          isPrintingRef.current = false;
          setIsPrinting(false);
        }
        return;
      }

      if (printMethod === 'browser') {
        printProgressInfoRef.current = { currentSheet: 1, totalSheets: totalSheetsToPrint };
        setPrintStatus(`Menyiapkan ${totalSheetsToPrint} lembar untuk dialog browser...`);

        const printed = await printWithBrowserDialog(printJobs, {
          isCancelled: () => printCancelRef.current,
          onBeforeOpenDialog: () => {
            setIsPrinting(false);
          }
        });

        if (printCancelRef.current) {
          throw new Error('Pencetakan dibatalkan oleh pengguna.');
        }

        isPrintingRef.current = false;
        setIsPrinting(false);

        if (printed) {
          setPrintStatus('Jendela cetak peramban dibuka!');
          if (printTimerRef.current) {
            clearTimeout(printTimerRef.current);
          }
          printTimerRef.current = setTimeout(() => {
            setPrintStatus(null);
            printTimerRef.current = null;
          }, 3000);
        } else {
          setPrintStatus(null);
        }
        return;
      }

      // Kiosk Server API Print or Windows Print Agent Relay
      setPrintStatus(
        printJobs.length > 1 || totalSheetsToPrint > 1
          ? `Mengirim ${totalSheetsToPrint} lembar ke printer...`
          : 'Mengirim ke printer...'
      );

      let localAgentBase = '';
      try {
        localAgentBase = (window.localStorage.getItem('photobooth:localAgentUrl') || '').trim().replace(/\/+$/, '');
      } catch {}
      const useDirectLocalPrint = printMethod === 'agent' && Boolean(localAgentBase);
      const printEndpoint = useDirectLocalPrint
        ? `${localAgentBase}/api/print`
        : resolveApiUrl('/api/print', apiBaseUrl);
      printProgressInfoRef.current = { currentSheet: 1, totalSheets: printJobs.length };
      for (let i = 0; i < printJobs.length; i++) {
        if (printCancelRef.current) {
          throw new Error('Pencetakan dibatalkan oleh pengguna.');
        }
        const job = printJobs[i];
        printProgressInfoRef.current = { currentSheet: i + 1, totalSheets: printJobs.length };
        const res = await fetch(printEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            printMethod,
            copies: job.copies,
            printerName,
            paperSize: printerConfig.paperSize || layoutConfig?.customFrame?.paperSize || '4R',
            orientation: printerConfig.printOrientation || layoutConfig?.customFrame?.orientation || 'portrait',
            sessionId: sessionId || undefined,
            sheetIndex: i,
            totalSheets: printJobs.length,
            imageUrl: job.url,
            imageBase64: job.url,
            imageDataUrl: job.url
          })
        });

        if (!res.ok) {
          let errPayload = null;
          try {
            errPayload = await res.json();
          } catch {
            errPayload = null;
          }
          const serverMsg = errPayload?.error || `Print server returned status ${res.status}`;
          const err = new Error(serverMsg);
          err.isAgentError = printMethod === 'agent';
          throw err;
        }

        if (printMethod === 'agent' && !useDirectLocalPrint) {
          const data = await res.json();
          const jobId = data?.jobId;
          if (jobId) {
            const jobStatusUrl = resolveApiUrl(`/api/print/jobs/${encodeURIComponent(jobId)}`, apiBaseUrl);
            for (let attempt = 0; attempt < 15; attempt++) {
              if (printCancelRef.current) break;
              await new Promise((r) => setTimeout(r, 700));
              try {
                const statusRes = await fetch(jobStatusUrl);
                if (statusRes.ok) {
                  const jobState = await statusRes.json();
                  if (jobState.status === 'COMPLETED') break;
                  if (jobState.status === 'FAILED') {
                    const failErr = new Error(jobState.error || 'Gagal mencetak di Print Agent Windows');
                    failErr.isAgentError = true;
                    throw failErr;
                  }
                }
              } catch (pollErr) {
                if (pollErr.isAgentError) throw pollErr;
              }
            }
          }
        }
      }

      setPrintStatus(
        totalSheetsToPrint > 1
          ? `${totalSheetsToPrint} lembar terkirim ke antrean cetak!`
          : 'Terkirim ke antrean cetak!'
      );

      if (printTimerRef.current) {
        clearTimeout(printTimerRef.current);
      }
      printTimerRef.current = setTimeout(() => {
        setPrintStatus(null);
        printTimerRef.current = null;
      }, 3000);
    } catch (err) {
      if (printCancelRef.current || err?.message?.includes('dibatalkan')) {
        setPrintStatus('Pencetakan dibatalkan.');
        if (printTimerRef.current) clearTimeout(printTimerRef.current);
        printTimerRef.current = setTimeout(() => {
          setPrintStatus(null);
          printTimerRef.current = null;
        }, 2000);
      } else if (err?.isAgentError) {
        setPrintStatus(`Gagal cetak: ${err.message}`);
        if (printTimerRef.current) clearTimeout(printTimerRef.current);
        printTimerRef.current = setTimeout(() => {
          setPrintStatus(null);
          printTimerRef.current = null;
        }, 5000);
      } else {
        // Fallback: trigger native browser window print dialog with resolved photo sheets
        setPrintStatus(null);
        const fallbackJobs = resolvedPrintJobs.length > 0
          ? resolvedPrintJobs
          : (compositeUrl ? [{ url: compositeUrl, copies: 1 }] : []);
        await printWithBrowserDialog(fallbackJobs, {
          isCancelled: () => printCancelRef.current,
          onBeforeOpenDialog: () => {
            setIsPrinting(false);
          }
        });
      }
    } finally {
      isPrintingRef.current = false;
      setIsPrinting(false);
    }
  };

  const handleCancelPrint = () => {
    printCancelRef.current = true;
    setPrintStatus('Pencetakan dibatalkan.');
    isPrintingRef.current = false;
    setIsPrinting(false);
    if (printTimerRef.current) {
      clearTimeout(printTimerRef.current);
      printTimerRef.current = null;
    }
    setTimeout(() => {
      setPrintStatus(null);
    }, 2000);
  };

  const handlePrintButtonClick = () => {
    if (isUploading) return;
    if (Array.isArray(photos) && photos.length > 0) {
      if (choiceItems.length > 0) {
        setSelectedPoseIndices(choiceItems.map((_, i) => i));
      }
      setFullFrameCopies(1);
      setItemCopies({});
      setIsPrintChoiceOpen(true);
    } else {
      return handlePrint('frame');
    }
  };

  const handleConfirmReset = async () => {
    setIsResetOpen(false);

    // Retain photos and session on the server/store so admin and users can revisit/download anytime.
    // Purge only volatile local client display state.
    setCompositeUrl(null);
    setQrCodeDataUri(null);
    setDownloadUrl(null);
    setRawPhotoUrls({});
    setFullFrameCopies(1);
    setItemCopies({});
    hasAutoSavedRef.current = false;
    hasAutoPrintedRef.current = false;

    if (onResetSession) {
      onResetSession();
    }
  };

  // Preview items for 1:1 view with SessionManagerModal (Full Frame + Raw Poses)
  const previewItems = [];
  if (compositeUrl) {
    previewItems.push({
      type: 'composite',
      label: 'Full Frame',
      url: compositeUrl,
      isComposite: true
    });
  }
  if (Array.isArray(photos)) {
    photos.forEach((photo, idx) => {
      if (!photo) return;
      previewItems.push({
        type: 'pose',
        label: `Pose ${idx + 1}`,
        url: rawPhotoUrls[idx] || photo,
        isPose: true,
        photoIndex: idx
      });
    });
  }

  const activePreviewItem = previewItems[activePreviewPoseIndex] || previewItems[0];
  const activeImageUrl = activePreviewItem?.url || compositeUrl;

  // Print button is strictly disabled while background upload to server is ongoing
  const isPrintDisabled = isPrinting || isUploading || !compositeUrl;

  return (
    <div className="fixed inset-0 z-30 flex flex-col md:flex-row h-[100dvh] w-full bg-[#f4f4f5] text-slate-900 select-none overflow-hidden">
      {/* Main Content: Fullscreen Studio (Left: Canvas Preview, Right: Docked Filters Sidebar) */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* LEFT PANE: Full-bleed Studio Canvas with subtle studio backdrop */}
        <div
          className="flex-1 min-w-0 min-h-0 flex flex-col items-center justify-between p-4 md:p-6 overflow-hidden relative"
          style={{
            backgroundImage: 'radial-gradient(rgba(15,23,42,0.08) 1px, transparent 1px)',
            backgroundSize: '20px 20px'
          }}
        >
          {/* Top Canvas Bar */}
          <div className="w-full flex items-center justify-between gap-2 shrink-0 mb-2">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-xl font-extrabold tracking-tight text-slate-900 leading-tight truncate">
                Hasil Fotomu Siap
              </h2>
              <p className="hidden sm:block text-slate-500 text-xs">
                Sesuaikan filter atau posisi foto sebelum cetak &amp; unduh.
              </p>
            </div>
          </div>

          <div
            className="flex-1 flex items-center justify-center w-full min-h-0 overflow-hidden py-2 touch-none cursor-grab active:cursor-grabbing"
            title="Geser langsung untuk atur posisi, scroll/pinch untuk zoom slot aktif"
            onPointerDown={(e) => {
              if (!activeImageUrl || !Array.isArray(orderedPhotos) || orderedPhotos.length === 0) return;
              const safeSlotIdx = Math.min(activeCropSlot, orderedPhotos.length - 1);
              const currentTransform = slotTransforms[safeSlotIdx] || { offsetX: 0, offsetY: 0, zoom: 1 };
              e.currentTarget.setPointerCapture?.(e.pointerId);
              activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              if (activePointersRef.current.size === 2) {
                const pts = Array.from(activePointersRef.current.values());
                pinchStartRef.current = {
                  initialDist: getPointerDistance(pts[0], pts[1]),
                  initialZoom: currentTransform.zoom || 1
                };
                dragStartRef.current = null;
              } else if (activePointersRef.current.size === 1) {
                dragStartRef.current = {
                  x: e.clientX,
                  y: e.clientY,
                  offsetX: currentTransform.offsetX || 0,
                  offsetY: currentTransform.offsetY || 0
                };
              }
            }}
            onPointerMove={(e) => {
              if (!activePointersRef.current.has(e.pointerId) || !Array.isArray(orderedPhotos) || orderedPhotos.length === 0) return;
              const safeSlotIdx = Math.min(activeCropSlot, orderedPhotos.length - 1);
              const currentTransform = slotTransforms[safeSlotIdx] || { offsetX: 0, offsetY: 0, zoom: 1 };
              activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

              if (activePointersRef.current.size >= 2 && pinchStartRef.current) {
                const pts = Array.from(activePointersRef.current.values());
                const currDist = getPointerDistance(pts[0], pts[1]);
                const nextZoom = computePinchZoom(
                  pinchStartRef.current.initialZoom,
                  pinchStartRef.current.initialDist,
                  currDist,
                  1,
                  2.5
                );
                setSlotTransforms((prev) => ({
                  ...prev,
                  [safeSlotIdx]: { ...currentTransform, zoom: nextZoom }
                }));
                setQrCodeDataUri(null);
                return;
              }

              if (activePointersRef.current.size === 1 && dragStartRef.current) {
                const rawDx = e.clientX - dragStartRef.current.x;
                const rawDy = e.clientY - dragStartRef.current.y;
                const { offsetX, offsetY } = computePanOffsets(
                  dragStartRef.current.offsetX,
                  dragStartRef.current.offsetY,
                  rawDx,
                  rawDy,
                  140
                );
                setSlotTransforms((prev) => ({
                  ...prev,
                  [safeSlotIdx]: {
                    ...currentTransform,
                    zoom: (currentTransform.zoom || 1) <= 1 && (Math.abs(rawDx) > 4 || Math.abs(rawDy) > 4) ? 1.2 : (currentTransform.zoom || 1),
                    offsetX,
                    offsetY
                  }
                }));
                setQrCodeDataUri(null);
              }
            }}
            onPointerUp={(e) => {
              activePointersRef.current.delete(e.pointerId);
              if (activePointersRef.current.size < 2) pinchStartRef.current = null;
              if (activePointersRef.current.size === 0) dragStartRef.current = null;
            }}
            onPointerCancel={(e) => {
              activePointersRef.current.delete(e.pointerId);
              if (activePointersRef.current.size < 2) pinchStartRef.current = null;
              if (activePointersRef.current.size === 0) dragStartRef.current = null;
            }}
            onWheel={(e) => {
              if (!activeImageUrl || !Array.isArray(orderedPhotos) || orderedPhotos.length === 0) return;
              const safeSlotIdx = Math.min(activeCropSlot, orderedPhotos.length - 1);
              const currentTransform = slotTransforms[safeSlotIdx] || { offsetX: 0, offsetY: 0, zoom: 1 };
              const step = e.ctrlKey ? -e.deltaY * 0.01 : -e.deltaY * 0.002;
              setSlotTransforms((prev) => ({
                ...prev,
                [safeSlotIdx]: {
                  ...currentTransform,
                  zoom: clampCropValue(Number(((currentTransform.zoom || 1) + step).toFixed(3)), 1, 2.5)
                }
              }));
              setQrCodeDataUri(null);
            }}
          >
            {activeImageUrl ? (
              activePreviewItem?.type === 'pose' ? (() => {
                const poseIdx = Math.max(0, Math.min(orderedPhotos.length - 1, Number(activePreviewItem.poseIndex ?? activePreviewItem.index ?? (activePreviewPoseIndex - 1)) || 0));
                const slotMeta = layoutConfig?.customFrame?.slots?.[poseIdx];
                const slotW = Number(slotMeta?.width) > 0 ? Number(slotMeta.width) : 4;
                const slotH = Number(slotMeta?.height) > 0 ? Number(slotMeta.height) : 3;
                const poseTransform = slotTransforms[poseIdx] || { offsetX: 0, offsetY: 0, zoom: 1 };
                return (
                  <div
                    style={{
                      aspectRatio: `${slotW} / ${slotH}`,
                      width: `min(100%, calc((100dvh - 180px) * ${slotW} / ${slotH}))`,
                      maxHeight: '100%'
                    }}
                    className="relative overflow-hidden rounded-xl shadow-[0_20px_50px_-12px_rgba(15,23,42,0.22)] ring-1 ring-slate-900/5 bg-black"
                  >
                    <img
                      data-crop-slot-idx={poseIdx}
                      src={activeImageUrl}
                      alt={activePreviewItem?.label || `Pose ${poseIdx + 1}`}
                      draggable={false}
                      onLoad={(e) => applyCoverCropStyle(e.currentTarget, poseTransform)}
                      style={{
                        maxWidth: 'none',
                        maxHeight: 'none',
                        filter: PHOTO_FILTER_PRESETS.find((f) => f.id === selectedFilter)?.ctxFilter || 'none'
                      }}
                      className="absolute left-1/2 top-1/2 pointer-events-none select-none"
                    />
                  </div>
                );
              })() : (
                <img
                  src={activeImageUrl}
                  alt={activePreviewItem?.label || "Hasil Fotomu Siap"}
                  draggable={false}
                  style={{ filter: 'none' }}
                  className="max-h-full w-auto max-w-full object-contain rounded-xl shadow-[0_20px_50px_-12px_rgba(15,23,42,0.22)] ring-1 ring-slate-900/5 bg-white transition-all duration-200 pointer-events-none select-none"
                />
              )
            ) : uploadError ? (
              <div className="flex flex-col items-center justify-center p-6 text-center animate-fade-in bg-rose-50/70 border border-rose-200 rounded-2xl max-w-sm">
                <AlertCircle size={36} className="text-rose-600 mb-2" />
                <div className="font-bold text-slate-800 text-sm sm:text-base">Gagal Merender Komposit</div>
                <div className="text-slate-500 text-xs mt-1">
                  Gagal memproses foto ke dalam frame. Silakan coba lagi.
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUploadError(false);
                    setCompositeUrl(null);
                  }}
                  className="mt-4 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <RefreshCcw size={14} />
                  <span>Coba Lagi</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-2.5 p-4 text-center animate-fade-in">
                <Loader2 size={32} className="text-rose-500 animate-spin" />
                <div className="text-slate-400 text-xs sm:text-sm">
                  Merender komposit...
                </div>
              </div>
            )}
          </div>

          {/* Focus Crop Overlay when a slot is actively selected */}
          {isCropEditorOpen && activeCropSlot !== null && Array.isArray(orderedPhotos) && orderedPhotos[activeCropSlot] && (() => {
            const safeSlotIdx = Math.min(activeCropSlot, orderedPhotos.length - 1);
            const currentTransform = slotTransforms[safeSlotIdx] || { offsetX: 0, offsetY: 0, zoom: 1 };
            const slotMeta = layoutConfig?.customFrame?.slots?.[safeSlotIdx];
            const slotW = Number(slotMeta?.width) > 0 ? Number(slotMeta.width) : 4;
            const slotH = Number(slotMeta?.height) > 0 ? Number(slotMeta.height) : 3;
            const activePhotoUrl = orderedPhotos[safeSlotIdx];
            const clampFocusCrop = (ox, oy) => ({
              offsetX: clampCropValue(ox, -1, 1),
              offsetY: clampCropValue(oy, -1, 1)
            });
            return (
              <div className="hidden md:flex absolute inset-0 z-20 bg-slate-950/90 backdrop-blur-sm flex-col items-center justify-center p-4 sm:p-6 gap-3 overflow-hidden">
                {/* Top Header (aligned to slot frame left/right edges) */}
                <div
                  style={{
                    width: `min(100%, calc((100dvh - 220px) * ${slotW} / ${slotH}))`,
                    maxWidth: '100%'
                  }}
                  className="relative z-20 flex items-center justify-between text-white"
                >
                  <span className="text-xs sm:text-sm font-bold">
                    Focus Crop — Slot {safeSlotIdx + 1} / {orderedPhotos.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveCropSlot(null)}
                    className="px-3 py-1 rounded-full bg-white text-slate-900 text-xs font-bold hover:bg-slate-100 transition cursor-pointer"
                  >
                    Selesai
                  </button>
                </div>

                {/* Zoomed Slot Crop Canvas (Fixed Crop Frame / Stationary Crop Window) */}
                <div
                  style={{
                    aspectRatio: `${slotW} / ${slotH}`,
                    width: `min(100%, calc((100dvh - 220px) * ${slotW} / ${slotH}))`,
                    maxWidth: '100%',
                    maxHeight: 'calc(100dvh - 220px)'
                  }}
                  className="relative rounded-2xl touch-none cursor-grab active:cursor-grabbing shrink-0 overflow-visible"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                    if (activePointersRef.current.size === 2) {
                      const pts = Array.from(activePointersRef.current.values());
                      pinchStartRef.current = {
                        initialDist: getPointerDistance(pts[0], pts[1]),
                        initialZoom: currentTransform.zoom || 1
                      };
                      dragStartRef.current = null;
                    } else if (activePointersRef.current.size === 1) {
                      dragStartRef.current = {
                        x: e.clientX,
                        y: e.clientY,
                        offsetX: currentTransform.offsetX || 0,
                        offsetY: currentTransform.offsetY || 0
                      };
                    }
                  }}
                  onPointerMove={(e) => {
                    if (!activePointersRef.current.has(e.pointerId)) return;
                    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                    if (activePointersRef.current.size >= 2 && pinchStartRef.current) {
                      const pts = Array.from(activePointersRef.current.values());
                      const currDist = getPointerDistance(pts[0], pts[1]);
                      const nextZoom = computePinchZoom(
                        pinchStartRef.current.initialZoom,
                        pinchStartRef.current.initialDist,
                        currDist,
                        1,
                        2.5
                      );
                      const clamped = clampFocusCrop(currentTransform.offsetX || 0, currentTransform.offsetY || 0, nextZoom);
                      setSlotTransforms((prev) => ({
                        ...prev,
                        [safeSlotIdx]: { ...currentTransform, zoom: nextZoom, ...clamped }
                      }));
                      setQrCodeDataUri(null);
                      return;
                    }
                    if (activePointersRef.current.size === 1 && dragStartRef.current) {
                      const rawDx = e.clientX - dragStartRef.current.x;
                      const rawDy = e.clientY - dragStartRef.current.y;
                      const rawOffsetX = dragStartRef.current.offsetX - rawDx / 180;
                      const rawOffsetY = dragStartRef.current.offsetY - rawDy / 180;
                      const { offsetX: clampedX, offsetY: clampedY } = clampFocusCrop(
                        rawOffsetX,
                        rawOffsetY,
                        currentTransform.zoom || 1
                      );
                      setSlotTransforms((prev) => ({
                        ...prev,
                        [safeSlotIdx]: {
                          ...currentTransform,
                          zoom: currentTransform.zoom || 1,
                          offsetX: clampedX,
                          offsetY: clampedY
                        }
                      }));
                      setQrCodeDataUri(null);
                    }
                  }}
                  onPointerUp={(e) => {
                    activePointersRef.current.delete(e.pointerId);
                    if (activePointersRef.current.size < 2) pinchStartRef.current = null;
                    if (activePointersRef.current.size === 0) dragStartRef.current = null;
                  }}
                  onWheel={(e) => {
                    const step = e.ctrlKey ? -e.deltaY * 0.01 : -e.deltaY * 0.002;
                    const nextZoom = clampCropValue(Number(((currentTransform.zoom || 1) + step).toFixed(3)), 1, 2.5);
                    const clamped = clampFocusCrop(currentTransform.offsetX || 0, currentTransform.offsetY || 0, nextZoom);
                    setSlotTransforms((prev) => ({
                      ...prev,
                      [safeSlotIdx]: {
                        ...currentTransform,
                        zoom: nextZoom,
                        ...clamped
                      }
                    }));
                    setQrCodeDataUri(null);
                  }}
                >
                  {/* Full uncropped photo moving behind the fixed crop window */}
                  <img
                    data-focus-crop-img="true"
                    data-crop-slot-idx={safeSlotIdx}
                    src={activePhotoUrl}
                    alt={`Focus Crop Slot ${safeSlotIdx + 1}`}
                    draggable={false}
                    onLoad={(e) => applyCoverCropStyle(e.currentTarget, currentTransform)}
                    className="absolute left-1/2 top-1/2 pointer-events-none select-none z-0"
                    style={{
                      maxWidth: 'none',
                      maxHeight: 'none',
                      filter: PHOTO_FILTER_PRESETS.find((f) => f.id === selectedFilter)?.ctxFilter || 'none'
                    }}
                  />
                  {/* Fixed, stationary crop window overlay with matte scrim */}
                  <div
                    className="absolute inset-0 rounded-2xl border-2 border-white/60 pointer-events-none z-10 grid grid-cols-3 grid-rows-3"
                    style={{ boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.65)' }}
                  >
                    <div className="border-r border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-b border-white/25" />
                    <div className="border-r border-white/25" />
                    <div className="border-r border-white/25" />
                    <div />
                  </div>
                </div>

                {/* Bottom Controls: Zoom + Prev/Next + Reset */}
                <div className="relative z-20 w-full max-w-lg flex flex-col gap-2">
                  <div className="flex items-center gap-2 bg-white/10 backdrop-blur-md rounded-full px-4 py-2 text-xs text-white">
                    <span className="font-semibold text-white/80 shrink-0">Zoom</span>
                    <input
                      type="range"
                      min="1"
                      max="2.5"
                      step="0.05"
                      value={currentTransform.zoom || 1}
                      onChange={(e) => {
                        const nextZoom = Number(e.target.value);
                        const clamped = clampFocusCrop(currentTransform.offsetX || 0, currentTransform.offsetY || 0, nextZoom);
                        setSlotTransforms((prev) => ({
                          ...prev,
                          [safeSlotIdx]: { ...currentTransform, zoom: nextZoom, ...clamped }
                        }));
                        setQrCodeDataUri(null);
                      }}
                      className="flex-1 accent-rose-500 cursor-pointer"
                    />
                    <span className="font-mono w-9 text-right">{(currentTransform.zoom || 1).toFixed(1)}x</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSlotTransforms((prev) => {
                          const next = { ...prev };
                          delete next[safeSlotIdx];
                          return next;
                        });
                        setQrCodeDataUri(null);
                      }}
                      className="text-amber-300 hover:text-amber-200 font-bold pl-1 cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                  <div className="w-full flex items-center gap-2 bg-black/70 backdrop-blur-md border border-white/15 rounded-full px-3 py-1.5 text-[11px] text-white">
                    <span className="font-semibold text-white/80 shrink-0">Rotate</span>
                    <input
                      type="range"
                      min="-180"
                      max="180"
                      step="0.1"
                      value={currentTransform.rotation || 0}
                      onChange={(e) => {
                        const rotation = Number(e.target.value);
                        setSlotTransforms((prev) => ({
                          ...prev,
                          [safeSlotIdx]: { ...currentTransform, rotation }
                        }));
                        setQrCodeDataUri(null);
                      }}
                      className="flex-1 accent-rose-500 cursor-pointer"
                    />
                    <span className="font-mono text-white/80 w-12 text-right">{Number(currentTransform.rotation || 0).toFixed(1)}°</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSlotTransforms((prev) => ({
                          ...prev,
                          [safeSlotIdx]: { ...currentTransform, rotation: 0 }
                        }));
                        setQrCodeDataUri(null);
                      }}
                      className="text-white/60 hover:text-white font-semibold pl-1 cursor-pointer"
                    >
                      0°
                    </button>
                  </div>
                  {orderedPhotos.length > 1 && (
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={safeSlotIdx === 0}
                        onClick={() => setActiveCropSlot(safeSlotIdx - 1)}
                        className="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-30 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                      >
                        ← Slot Sebelumnya
                      </button>
                      <button
                        type="button"
                        disabled={safeSlotIdx >= orderedPhotos.length - 1}
                        onClick={() => setActiveCropSlot(safeSlotIdx + 1)}
                        className="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-30 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                      >
                        Slot Berikutnya →
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Pose switcher segmented control */}
          {previewItems.length > 1 && (
            <div className="inline-flex items-center justify-center gap-1 mt-2 p-1 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-sm overflow-x-auto max-w-full shrink-0">
              {previewItems.map((item, idx) => {
                const isSelected = (activePreviewPoseIndex === idx) || (!previewItems[activePreviewPoseIndex] && idx === 0);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActivePreviewPoseIndex(idx)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {item.type === 'composite' ? <Layers size={13} /> : <ImageIcon size={13} />}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT DOCKED SIDEBAR: 2 Tabs (Filters / Crop) + Inline Actions */}
        <div className="w-full md:w-[280px] max-h-[42dvh] md:max-h-none shrink-0 bg-white border-t md:border-t-0 md:border-l border-slate-200/90 flex flex-col md:h-full overflow-hidden shadow-[0_-4px_20px_rgba(15,23,42,0.04)] md:shadow-none">
          {/* 2 Main Tabs (Mobile only; desktop shows Filters + Crop stacked) */}
          <div className="grid md:hidden grid-cols-2 gap-1 p-2 border-b border-slate-200/80 bg-slate-50/70 shrink-0">
            <button
              type="button"
              onClick={() => setActiveStudioTab('filters')}
              className={`py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeStudioTab === 'filters'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Sparkles size={13} className={activeStudioTab === 'filters' ? 'text-rose-500' : 'text-slate-400'} />
              <span>Filters</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveStudioTab('crop')}
              className={`py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeStudioTab === 'crop'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <ArrowLeftRight size={13} className={activeStudioTab === 'crop' ? 'text-rose-500' : 'text-slate-400'} />
              <span>Crop</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 flex flex-col gap-3">
          {Array.isArray(orderedPhotos) && orderedPhotos.length > 0 && (() => {
            const currentGroup = PHOTO_FILTER_GROUPS.includes(activeFilterGroup) ? activeFilterGroup : PHOTO_FILTER_GROUPS[0];
            const groupPresets = PHOTO_FILTER_PRESETS.filter((p) => p.group === currentGroup);
            return (
              <div className={`w-full shrink-0 space-y-2.5 ${activeStudioTab === 'filters' ? 'block' : 'hidden md:block'}`}>
                <div className="hidden md:flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Sparkles size={13} className="text-rose-500" />
                  <span>Filters</span>
                </div>
                {/* Mobile: Group Sub-tabs (Horizontal Scroll) */}
                <div className="flex md:hidden items-center gap-1.5 overflow-x-auto custom-scrollbar pb-1">
                  {PHOTO_FILTER_GROUPS.map((group) => {
                    const isActiveGroup = group === currentGroup;
                    return (
                      <button
                        key={group}
                        type="button"
                        onClick={() => setActiveFilterGroup(group)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          isActiveGroup
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {group}
                      </button>
                    );
                  })}
                </div>

                {/* Mobile: Horizontal Scroll Filter List */}
                <div className="flex md:hidden items-start gap-2.5 overflow-x-auto custom-scrollbar pb-2 pt-0.5 px-0.5">
                  {groupPresets.map((preset) => {
                    const isActive = selectedFilter === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setSelectedFilter(preset.id);
                          setQrCodeDataUri(null);
                        }}
                        className="group flex flex-col items-center gap-1.5 shrink-0 w-[68px] cursor-pointer"
                      >
                        <div className={`w-[64px] h-[64px] rounded-xl overflow-hidden transition-all ${
                          isActive
                            ? 'ring-2 ring-rose-500 ring-offset-2 shadow-sm'
                            : 'border border-slate-200 group-hover:border-slate-300'
                        }`}>
                          {staticFilterThumb ? (
                            <img
                              src={staticFilterThumb}
                              alt={preset.label}
                              className="w-full h-full object-cover"
                              style={{ filter: preset.ctxFilter }}
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-br from-slate-200 to-slate-400" />
                          )}
                        </div>
                        <span className={`text-[10px] font-semibold leading-tight text-center truncate w-full ${
                          isActive ? 'text-rose-600' : 'text-slate-600'
                        }`}>
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Desktop: All Groups stacked vertically, 2-column grid per group */}
                <div className="hidden md:flex md:flex-col md:gap-4 md:overflow-y-auto custom-scrollbar md:max-h-[50vh] md:pr-1">
                  {PHOTO_FILTER_GROUPS.map((group) => {
                    const presets = PHOTO_FILTER_PRESETS.filter((p) => p.group === group);
                    if (presets.length === 0) return null;
                    return (
                      <div key={group} className="space-y-2">
                        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          {group}
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          {presets.map((preset) => {
                            const isActive = selectedFilter === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => {
                                  setSelectedFilter(preset.id);
                                  setQrCodeDataUri(null);
                                }}
                                className="group flex flex-col items-center gap-1.5 w-full cursor-pointer"
                              >
                                <div className={`w-full aspect-square rounded-xl overflow-hidden transition-all ${
                                  isActive
                                    ? 'ring-2 ring-rose-500 ring-offset-2 shadow-sm'
                                    : 'border border-slate-200 group-hover:border-slate-300'
                                }`}>
                                  {staticFilterThumb ? (
                                    <img
                                      src={staticFilterThumb}
                                      alt={preset.label}
                                      className="w-full h-full object-cover"
                                      style={{ filter: preset.ctxFilter }}
                                    />
                                  ) : (
                                    <div className="w-full h-full bg-gradient-to-br from-slate-200 to-slate-400" />
                                  )}
                                </div>
                                <span className={`text-[10px] font-semibold leading-tight text-center truncate w-full ${
                                  isActive ? 'text-rose-600' : 'text-slate-600'
                                }`}>
                                  {preset.label}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

        {/* Crop Editor: Fullscreen modal on mobile, inline section below Filters on desktop */}
        {Array.isArray(orderedPhotos) && orderedPhotos.length > 0 && (() => {
          const isMobileCropOpen = activeStudioTab === 'crop' && isCropEditorOpen;
          const hasActiveSlot = activeCropSlot !== null && activeCropSlot >= 0 && activeCropSlot < orderedPhotos.length;
          const safeSlotIdx = hasActiveSlot ? activeCropSlot : 0;
          const currentTransform = slotTransforms[safeSlotIdx] || { offsetX: 0, offsetY: 0, zoom: 1 };
          const activePhotoUrl = orderedPhotos[safeSlotIdx];
          return (
            <div
              role={isMobileCropOpen ? 'dialog' : undefined}
              aria-modal={isMobileCropOpen ? 'true' : undefined}
              aria-label="Atur Crop dan Posisi Foto"
              onClick={() => isMobileCropOpen && setActiveStudioTab('filters')}
              className={
                isMobileCropOpen
                  ? 'fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-4 md:static md:inset-auto md:z-auto md:block md:bg-transparent md:backdrop-blur-none md:p-0 md:border-t md:border-slate-200/80 md:pt-3'
                  : 'hidden md:block md:border-t md:border-slate-200/80 md:pt-3'
              }
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className={
                  isMobileCropOpen
                    ? 'w-full max-w-2xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden md:max-w-none md:h-auto md:max-h-none md:border-0 md:rounded-none md:shadow-none md:overflow-visible'
                    : 'flex flex-col'
                }
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50 shrink-0 md:px-0 md:py-0 md:pb-2 md:border-b-0 md:bg-transparent">
                  <div className="flex items-center gap-1.5">
                    <ArrowLeftRight size={13} className="text-rose-500" />
                    <h3 className="text-sm md:text-xs font-bold text-slate-900">Atur Crop &amp; Posisi Foto</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStudioTab('filters')}
                    className="md:hidden px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Selesai
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4 md:p-0 md:overflow-visible space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {orderedPhotos.map((_, sIdx) => (
                    <button
                      key={sIdx}
                      type="button"
                      draggable={orderedPhotos.length > 1}
                      onDragStart={(e) => {
                        e.dataTransfer?.setData('text/plain', String(sIdx));
                      }}
                      onDragOver={(e) => {
                        if (orderedPhotos.length > 1) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromIdx = Number(e.dataTransfer?.getData('text/plain'));
                        if (Number.isInteger(fromIdx)) {
                          swapPhotoSlots(fromIdx, sIdx);
                        }
                      }}
                      onClick={() => setActiveCropSlot((prev) => (prev === sIdx ? null : sIdx))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                        activeCropSlot === sIdx
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Slot {sIdx + 1}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {orderedPhotos.length > 1 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={!hasActiveSlot || safeSlotIdx === 0}
                        onClick={() => hasActiveSlot && swapPhotoSlots(safeSlotIdx, safeSlotIdx - 1)}
                        title="Geser posisi foto ke slot sebelumnya"
                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-[11px] font-semibold text-slate-700 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                      >
                        ← Geser
                      </button>
                      <button
                        type="button"
                        disabled={!hasActiveSlot || safeSlotIdx >= orderedPhotos.length - 1}
                        onClick={() => hasActiveSlot && swapPhotoSlots(safeSlotIdx, safeSlotIdx + 1)}
                        title="Geser posisi foto ke slot berikutnya"
                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-[11px] font-semibold text-slate-700 whitespace-nowrap flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowLeftRight size={10} />
                        <span>Geser →</span>
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSlotTransforms((prev) => {
                        const next = { ...prev };
                        delete next[safeSlotIdx];
                        return next;
                      });
                      setQrCodeDataUri(null);
                    }}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw size={11} />
                    <span>Reset</span>
                  </button>
                </div>
              </div>
              <div className="flex flex-col gap-2.5">
                <div
                  ref={(el) => {
                    cropViewportRef.current = el;
                    wheelStateRef.current = { safeSlotIdx, currentTransform };
                  }}
                  tabIndex={0}
                  aria-label={`Area crop Foto ${safeSlotIdx + 1}`}
                  style={{
                    aspectRatio: (() => {
                      const s = layoutConfig?.customFrame?.slots?.[safeSlotIdx];
                      const sw = Number(s?.width) > 0 ? Number(s.width) : 4;
                      const sh = Number(s?.height) > 0 ? Number(s.height) : 3;
                      return `${sw} / ${sh}`;
                    })()
                  }}
                  className="relative w-full rounded-xl overflow-hidden bg-slate-100 border border-slate-300 shrink-0 touch-none cursor-grab active:cursor-grabbing focus:outline-none focus:ring-2 focus:ring-rose-500"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

                    if (activePointersRef.current.size === 2) {
                      const pts = Array.from(activePointersRef.current.values());
                      const initialDist = getPointerDistance(pts[0], pts[1]);
                      pinchStartRef.current = {
                        initialDist,
                        initialZoom: currentTransform.zoom || 1
                      };
                      dragStartRef.current = null;
                    } else if (activePointersRef.current.size === 1) {
                      dragStartRef.current = {
                        x: e.clientX,
                        y: e.clientY,
                        offsetX: currentTransform.offsetX || 0,
                        offsetY: currentTransform.offsetY || 0
                      };
                    }
                  }}
                  onPointerMove={(e) => {
                    if (activePointersRef.current.has(e.pointerId)) {
                      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                    }

                    if (activePointersRef.current.size >= 2 && pinchStartRef.current) {
                      const pts = Array.from(activePointersRef.current.values());
                      const currDist = getPointerDistance(pts[0], pts[1]);
                      const nextZoom = computePinchZoom(
                        pinchStartRef.current.initialZoom,
                        pinchStartRef.current.initialDist,
                        currDist,
                        1,
                        2.5
                      );
                      setSlotTransforms((prev) => ({
                        ...prev,
                        [safeSlotIdx]: { ...currentTransform, zoom: nextZoom }
                      }));
                      setQrCodeDataUri(null);
                      return;
                    }

                    if (activePointersRef.current.size === 1 && dragStartRef.current) {
                      const rawDx = e.clientX - dragStartRef.current.x;
                      const rawDy = e.clientY - dragStartRef.current.y;
                      const { offsetX: nextX, offsetY: nextY } = computePanOffsets(
                        dragStartRef.current.offsetX,
                        dragStartRef.current.offsetY,
                        rawDx,
                        rawDy,
                        56
                      );
                      const nextZoom = (currentTransform.zoom || 1) <= 1 && (Math.abs(rawDx) > 4 || Math.abs(rawDy) > 4)
                        ? 1.2
                        : (currentTransform.zoom || 1);
                      setSlotTransforms((prev) => ({
                        ...prev,
                        [safeSlotIdx]: { ...currentTransform, zoom: nextZoom, offsetX: nextX, offsetY: nextY }
                      }));
                      setQrCodeDataUri(null);
                    }
                  }}
                  onPointerUp={(e) => {
                    activePointersRef.current.delete(e.pointerId);
                    if (activePointersRef.current.size < 2) {
                      pinchStartRef.current = null;
                    }
                    if (activePointersRef.current.size === 1) {
                      const remaining = Array.from(activePointersRef.current.values())[0];
                      dragStartRef.current = {
                        x: remaining.x,
                        y: remaining.y,
                        offsetX: currentTransform.offsetX || 0,
                        offsetY: currentTransform.offsetY || 0
                      };
                    } else if (activePointersRef.current.size === 0) {
                      dragStartRef.current = null;
                    }
                  }}
                  onPointerCancel={(e) => {
                    activePointersRef.current.delete(e.pointerId);
                    if (activePointersRef.current.size < 2) pinchStartRef.current = null;
                    if (activePointersRef.current.size === 0) dragStartRef.current = null;
                  }}
                  onKeyDown={(e) => {
                    const nudge = e.shiftKey ? 0.02 : 0.08;
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      setSlotTransforms((prev) => ({
                        ...prev,
                        [safeSlotIdx]: { ...currentTransform, offsetX: clampCropValue((currentTransform.offsetX || 0) - nudge, -1, 1) }
                      }));
                      setQrCodeDataUri(null);
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      setSlotTransforms((prev) => ({
                        ...prev,
                        [safeSlotIdx]: { ...currentTransform, offsetX: clampCropValue((currentTransform.offsetX || 0) + nudge, -1, 1) }
                      }));
                      setQrCodeDataUri(null);
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSlotTransforms((prev) => ({
                        ...prev,
                        [safeSlotIdx]: { ...currentTransform, offsetY: clampCropValue((currentTransform.offsetY || 0) - nudge, -1, 1) }
                      }));
                      setQrCodeDataUri(null);
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSlotTransforms((prev) => ({
                        ...prev,
                        [safeSlotIdx]: { ...currentTransform, offsetY: clampCropValue((currentTransform.offsetY || 0) + nudge, -1, 1) }
                      }));
                      setQrCodeDataUri(null);
                    } else if (e.key === '+' || e.key === '=') {
                      e.preventDefault();
                      setSlotTransforms((prev) => ({
                        ...prev,
                        [safeSlotIdx]: { ...currentTransform, zoom: clampCropValue(Number(((currentTransform.zoom || 1) + 0.1).toFixed(2)), 1, 2.5) }
                      }));
                      setQrCodeDataUri(null);
                    } else if (e.key === '-' || e.key === '_') {
                      e.preventDefault();
                      setSlotTransforms((prev) => ({
                        ...prev,
                        [safeSlotIdx]: { ...currentTransform, zoom: clampCropValue(Number(((currentTransform.zoom || 1) - 0.1).toFixed(2)), 1, 2.5) }
                      }));
                      setQrCodeDataUri(null);
                    } else if (e.key === '0') {
                      e.preventDefault();
                      setSlotTransforms((prev) => {
                        const next = { ...prev };
                        delete next[safeSlotIdx];
                        return next;
                      });
                      setQrCodeDataUri(null);
                    }
                  }}
                >
                  {activePhotoUrl && (
                    <>
                      <img
                        data-crop-slot-idx={safeSlotIdx}
                        src={activePhotoUrl}
                        alt={`Crop Foto ${safeSlotIdx + 1}`}
                        draggable={false}
                        onLoad={(e) => applyCoverCropStyle(e.currentTarget, currentTransform)}
                        className="absolute left-1/2 top-1/2 pointer-events-none select-none"
                        style={{
                          maxWidth: 'none',
                          maxHeight: 'none'
                        }}
                      />
                      <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3">
                        <div className="border-r border-b border-white/25" />
                        <div className="border-r border-b border-white/25" />
                        <div className="border-b border-white/25" />
                        <div className="border-r border-b border-white/25" />
                        <div className="border-r border-b border-white/25" />
                        <div className="border-b border-white/25" />
                        <div className="border-r border-white/25" />
                        <div className="border-r border-white/25" />
                        <div />
                      </div>
                    </>
                  )}
                </div>
                <div className="flex-1 space-y-1.5 text-[11px]">
                  <div className="text-slate-500 font-medium">
                    Geser untuk atur posisi, <b>pinch / scroll</b> untuk zoom, atau panah keyboard (<code>+</code>/<code>-</code>, <code>0</code> reset).
                  </div>
                  <label className="flex items-center gap-2">
                    <span className="font-semibold text-slate-700 w-10">Zoom</span>
                    <input
                      type="range"
                      min="1"
                      max="2.5"
                      step="0.05"
                      value={currentTransform.zoom || 1}
                      onChange={(e) => {
                        const zoom = Number(e.target.value);
                        setSlotTransforms((prev) => ({
                          ...prev,
                          [safeSlotIdx]: { ...currentTransform, zoom }
                        }));
                        setQrCodeDataUri(null);
                      }}
                      className="flex-1 accent-rose-600 cursor-pointer"
                    />
                    <span className="w-9 text-right font-mono text-slate-600">{(currentTransform.zoom || 1).toFixed(1)}x</span>
                  </label>
                </div>
              </div>
                </div>
              </div>
            </div>
          );
        })()}
          </div>

          {/* FIXED BOTTOM ACTION FOOTER inside Right Column */}
          <div className="shrink-0 p-4 border-t border-slate-200/90 bg-white space-y-2.5">
            {printStatus && (
              <div className={`flex items-center justify-center gap-1.5 font-semibold text-xs px-3 py-1.5 rounded-xl border animate-fade-in text-center ${
                printStatus.toLowerCase().includes('error') || printStatus.toLowerCase().includes('gagal')
                  ? 'text-rose-700 bg-rose-50 border-rose-200'
                  : printStatus.includes('...') || printStatus.toLowerCase().includes('proses') || printStatus.toLowerCase().includes('mengirim')
                  ? 'text-purple-700 bg-purple-50 border-purple-200'
                  : 'text-emerald-700 bg-emerald-50 border-emerald-200'
              }`}>
                {printStatus.toLowerCase().includes('error') || printStatus.toLowerCase().includes('gagal') ? (
                  <AlertCircle size={14} className="shrink-0 text-rose-600" />
                ) : printStatus.includes('...') || printStatus.toLowerCase().includes('proses') || printStatus.toLowerCase().includes('mengirim') ? (
                  <Loader2 size={14} className="shrink-0 animate-spin text-purple-600" />
                ) : (
                  <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
                )}
                <span>{printStatus}</span>
              </div>
            )}

            <button
              onClick={handleSaveSession}
              disabled={isUploading || !compositeUrl}
              type="button"
              className={`w-full whitespace-nowrap py-2.5 px-3 font-semibold rounded-xl shadow-xs flex items-center justify-center gap-1.5 text-xs sm:text-sm transition-all cursor-pointer disabled:cursor-not-allowed active:scale-98 ${
                showSavedBadge
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-300'
              }`}
            >
              {isUploading ? <Loader2 size={14} className="animate-spin" /> : null}
              <span>{isUploading ? 'Menyimpan...' : showSavedBadge ? 'Tersimpan ✓' : 'Simpan'}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handlePrintButtonClick}
                disabled={isPrintDisabled || !isSaved}
                type="button"
                className="whitespace-nowrap py-2.5 px-3 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-semibold rounded-xl shadow-xs flex items-center justify-center gap-1.5 text-xs sm:text-sm transition-all cursor-pointer disabled:cursor-not-allowed active:scale-98"
              >
                {isPrinting ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : isUploading ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Printer size={14} />
                )}
                <span>{isPrinting ? 'Mencetak...' : isUploading ? 'Menyimpan...' : 'Print Foto'}</span>
              </button>

              <button
                onClick={handleDownloadQr}
                disabled={isPrintDisabled || !isSaved}
                type="button"
                className="whitespace-nowrap py-2.5 px-3 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300 text-white font-semibold rounded-xl shadow-xs flex items-center justify-center gap-1.5 text-xs sm:text-sm transition-all cursor-pointer disabled:cursor-not-allowed active:scale-98"
              >
                {isUploading && !qrCodeDataUri ? <Loader2 size={14} className="animate-spin" /> : <QrCode size={14} />}
                <span>Download (QR)</span>
              </button>
            </div>

            <button
              onClick={() => setIsResetOpen(true)}
              type="button"
              className="w-full whitespace-nowrap py-2 px-3 bg-white hover:bg-slate-50 text-slate-700 font-semibold rounded-xl border border-slate-300 shadow-xs flex items-center justify-center gap-1.5 text-xs transition-colors cursor-pointer active:scale-98"
            >
              <RefreshCcw size={13} className="text-slate-500 shrink-0" />
              <span>Mulai Sesi Baru</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4: QrModal */}
      <QrModal
        isOpen={isQrOpen}
        onClose={() => setIsQrOpen(false)}
        qrCodeDataUri={qrCodeDataUri}
        downloadUrl={downloadUrl}
        isUploading={isUploading}
      />

      {/* 5: ResetConfirmModal */}
      <ResetConfirmModal
        isOpen={isResetOpen}
        onConfirm={handleConfirmReset}
        onCancel={() => setIsResetOpen(false)}
      />

      {/* 6: Print Choice Modal (Full Frame vs Foto Saja) */}
      {isPrintChoiceOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pilihan Cetak Foto"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-4 animate-fade-in"
          onClick={() => setIsPrintChoiceOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[90vh] animate-scale-up"
          >
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-xs">
                  <Printer size={18} />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
                    Pilihan Cetak Foto
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                    Pilih format lembar yang ingin dicetak:
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPrintChoiceOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center text-sm font-bold transition-colors cursor-pointer"
                title="Tutup dialog"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 custom-scrollbar">
              {/* Opsi Kartu Mode Cetak */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* Mode: Full Frame */}
                <button
                  type="button"
                  onClick={() => setPrintMode('frame')}
                  className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer relative flex flex-col justify-between ${
                    printMode === 'frame'
                      ? 'border-rose-500 bg-rose-50/70 shadow-sm ring-2 ring-rose-400/30'
                      : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                      printMode === 'frame' ? 'bg-rose-500 text-white' : 'bg-slate-200 text-slate-600'
                    }`}>
                      <Layers size={16} />
                    </div>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                      printMode === 'frame' ? 'border-rose-500 bg-rose-500 text-white' : 'border-slate-300'
                    }`}>
                      {printMode === 'frame' && <Check size={11} strokeWidth={3} />}
                    </div>
                  </div>
                  <div>
                    <div className="font-extrabold text-xs sm:text-sm text-slate-900">Full Frame</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      Cetak lengkap desain frame, dekorasi & teks
                    </div>
                  </div>
                  <div
                    className="mt-2.5 pt-2 border-t border-slate-200/80 flex items-center justify-between text-[10px]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="font-semibold text-slate-500">Salinan (Copies):</span>
                    <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5 shadow-2xs">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFullFrameCopies((prev) => Math.max(1, prev - 1));
                        }}
                        className="w-6 h-6 rounded flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer active:scale-95 transition-all"
                        title="Kurangi lembar"
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min="1"
                        max="10"
                        value={fullFrameCopies}
                        onChange={(e) => {
                          e.stopPropagation();
                          const val = Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 1));
                          setFullFrameCopies(val);
                        }}
                        className="w-7 text-center text-xs sm:text-sm font-extrabold text-slate-800 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFullFrameCopies((prev) => Math.min(10, prev + 1));
                        }}
                        className="w-6 h-6 rounded flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer active:scale-95 transition-all"
                        title="Tambah lembar"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </button>

                {/* Mode: Custom (Pilih Lembar) */}
                <button
                  type="button"
                  onClick={() => {
                    setPrintMode('custom');
                    setSelectedPoseIndices(choiceItems.map((_, i) => i));
                  }}
                  className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer relative flex flex-col justify-between ${
                    printMode === 'custom' || printMode === 'raw'
                      ? 'border-rose-500 bg-rose-50/70 shadow-sm ring-2 ring-rose-400/30'
                      : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                      printMode === 'custom' || printMode === 'raw' ? 'bg-rose-500 text-white' : 'bg-slate-200 text-slate-600'
                    }`}>
                      <SlidersHorizontal size={16} />
                    </div>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                      printMode === 'custom' || printMode === 'raw' ? 'border-rose-500 bg-rose-500 text-white' : 'border-slate-300'
                    }`}>
                      {(printMode === 'custom' || printMode === 'raw') && <Check size={11} strokeWidth={3} />}
                    </div>
                  </div>
                  <div>
                    <div className="font-extrabold text-xs sm:text-sm text-slate-900">Custom (Pilih Lembar)</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      Pilih bebas cetak foto dengan frame atau foto saja
                    </div>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-slate-200/80 flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-slate-500">Terpilih:</span>
                    <span className="font-extrabold text-rose-700 bg-rose-100/80 px-2 py-0.5 rounded-full">
                      {selectedPoseIndices.reduce((sum, idx) => sum + (itemCopies[idx] || 1), 0)} Lembar
                    </span>
                  </div>
                </button>
              </div>

              {/* Sub-section: Daftar Foto untuk Custom (Menampilkan foto dengan frame & pose foto kamera) */}
              {(printMode === 'custom' || printMode === 'raw') && choiceItems.length > 0 && (
                <div className="pt-2 border-t border-slate-100 flex flex-col gap-2 animate-fade-in">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700">
                      Pilih Lembar Cetak ({selectedPoseIndices.length} dari {choiceItems.length} terpilih):
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedPoseIndices.length === choiceItems.length) {
                          setSelectedPoseIndices([]);
                        } else {
                          setSelectedPoseIndices(choiceItems.map((_, i) => i));
                        }
                      }}
                      className="text-xs text-rose-600 hover:text-rose-700 font-bold hover:underline cursor-pointer"
                    >
                      {selectedPoseIndices.length === choiceItems.length ? 'Hapus Pilihan' : 'Pilih Semua'}
                    </button>
                  </div>

                  {/* Thumbnail grid */}
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-[32vh] overflow-y-auto p-1.5 bg-slate-50 rounded-xl border border-slate-200/80 custom-scrollbar">
                    {choiceItems.map((item, idx) => {
                      const isChecked = selectedPoseIndices.includes(idx);
                      return (
                        <div
                          key={idx}
                          onClick={() => {
                            setSelectedPoseIndices((prev) =>
                              prev.includes(idx)
                                ? prev.filter((i) => i !== idx)
                                : [...prev, idx].sort((a, b) => a - b)
                            );
                          }}
                          className={`group relative rounded-xl border-2 overflow-hidden cursor-pointer transition-all flex flex-col items-center bg-white shadow-2xs ${
                            isChecked
                              ? 'border-rose-500 ring-2 ring-rose-400/40'
                              : 'border-slate-200 opacity-60 hover:opacity-100'
                          }`}
                        >
                          <div className="w-full aspect-[3/4] relative overflow-hidden bg-slate-100">
                            <img
                              src={item.url}
                              alt={item.label}
                              className="w-full h-full object-cover"
                            />
                            {/* Checkbox badge */}
                            <div className={`absolute top-1 right-1 w-5 h-5 rounded-md flex items-center justify-center transition-colors shadow-xs ${
                              isChecked ? 'bg-rose-500 text-white' : 'bg-slate-900/50 text-white/40 border border-white/60'
                            }`}>
                              {isChecked ? <Check size={13} strokeWidth={3} /> : null}
                            </div>
                            {/* Frame badge if composite */}
                            {item.isComposite && (
                              <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-bold text-white flex items-center gap-0.5">
                                <Layers size={9} className="text-rose-400" />
                                <span>Frame</span>
                              </div>
                            )}
                          </div>
                          <div className="py-1.5 px-1.5 w-full text-center bg-white flex flex-col items-center">
                            <span className={`text-[11px] font-extrabold ${isChecked ? 'text-rose-600' : 'text-slate-500'}`}>
                              {item.label}
                            </span>
                            {/* Copies stepper per checked photo: borderless & larger touch targets */}
                            {isChecked && (
                              <div
                                className="mt-1 flex items-center justify-center gap-1.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setItemCopies((prev) => ({
                                      ...prev,
                                      [idx]: Math.max(1, (prev[idx] || 1) - 1)
                                    }));
                                  }}
                                  className="w-6 h-6 rounded-full flex items-center justify-center bg-slate-100 hover:bg-rose-100 hover:text-rose-600 active:bg-rose-200 text-slate-700 font-bold text-xs cursor-pointer active:scale-90 transition-all select-none"
                                  title="Kurangi lembar"
                                >
                                  -
                                </button>
                                <span className="min-w-[18px] text-center text-xs font-black text-slate-800 select-none">
                                  {itemCopies[idx] || 1}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setItemCopies((prev) => ({
                                      ...prev,
                                      [idx]: Math.min(10, (prev[idx] || 1) + 1)
                                    }));
                                  }}
                                  className="w-6 h-6 rounded-full flex items-center justify-center bg-slate-100 hover:bg-rose-100 hover:text-rose-600 active:bg-rose-200 text-slate-700 font-bold text-xs cursor-pointer active:scale-90 transition-all select-none"
                                  title="Tambah lembar"
                                >
                                  +
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {selectedPoseIndices.length === 0 && (
                    <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 p-2 rounded-xl font-medium text-center">
                      ⚠️ Pilih minimal 1 foto di atas untuk melanjutkan cetak.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Footer Buttons */}
            <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50/70 flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsPrintChoiceOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                Batal
              </button>

              <button
                type="button"
                disabled={isPrinting || isUploading || ((printMode === 'custom' || printMode === 'raw') && selectedPoseIndices.length === 0)}
                onClick={() => {
                  setIsPrintChoiceOpen(false);
                  handlePrint(printMode, selectedPoseIndices);
                }}
                className="flex-1 py-2.5 px-4 bg-slate-900 hover:bg-black disabled:opacity-40 text-white font-extrabold rounded-xl shadow-md flex items-center justify-center gap-2 text-xs sm:text-sm transition-all cursor-pointer active:scale-98"
              >
                {isPrinting ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : isUploading ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Printer size={15} />
                )}
                <span>
                  {isPrinting
                    ? 'Sedang Mencetak...'
                    : printMode === 'frame'
                    ? `Cetak Full Frame (${fullFrameCopies} Lembar)`
                    : selectedPoseIndices.length > 0
                    ? `Cetak Foto (${selectedPoseIndices.reduce((sum, idx) => sum + (itemCopies[idx] || 1), 0)} Lembar)`
                    : 'Pilih Foto Terlebih Dahulu'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print Progress Modal with Animation & Cancel CTA */}
      <PrintProgressModal
        isOpen={isPrinting}
        status={printStatus || 'Sedang memproses antrean cetak...'}
        currentSheet={printProgressInfoRef.current?.currentSheet || 1}
        totalSheets={printProgressInfoRef.current?.totalSheets || 1}
        onCancel={handleCancelPrint}
        isFinished={printStatus?.toLowerCase()?.includes('berhasil') || printStatus?.toLowerCase()?.includes('terkirim')}
        isError={printStatus?.toLowerCase()?.includes('error') || printStatus?.toLowerCase()?.includes('gagal')}
      />
    </div>
  );
}
