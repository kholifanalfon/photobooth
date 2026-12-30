import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Layers, Sliders, Maximize2 } from 'lucide-react';
import {
  PAPER_PRESETS,
  SLOT_PRESETS,
  resolveSlotsPhotoMapping,
  buildPhotoboothPreviewData,
  PHOTOBOOTH_DYNAMIC_FIELDS,
} from '../constants/framePresets.js';

import { useFrameHistory } from './frame-studio/useFrameHistory.js';
import { useSlotOperations } from './frame-studio/useSlotOperations.js';
import { useSlotInteractions } from './frame-studio/useSlotInteractions.js';
import { useFrameUpload } from './frame-studio/useFrameUpload.js';
import { EditorHeaderBar } from './frame-studio/EditorHeaderBar.jsx';
import { EditorToolbar } from './frame-studio/EditorToolbar.jsx';
import { FrameCanvas } from './frame-studio/FrameCanvas.jsx';
import { FrameLeftBar } from './frame-studio/FrameLeftBar.jsx';
import { FrameRightInspector } from './frame-studio/FrameRightInspector.jsx';

export default function PrecisionFrameEditorModal({
  isOpen,
  onClose,
  customFrame,
  onUpdateFrame,
  frameName = 'Photobooth Frame',
  config = {},
  events = [],
  onSave,
}) {
  const MIN_ZOOM = 50;
  const MAX_ZOOM = 300;
  const [zoomLevel, setZoomLevel] = useState(100);
  const [showGrid, setShowGrid] = useState(true);
  const [gridSize, setGridSize] = useState('standard');
  const [showPlaceholders, setShowPlaceholders] = useState(true);
  const [frameOpacity, setFrameOpacity] = useState(100);
  const [activeSelectionType, setActiveSelectionType] = useState('frame');
  const [sidebarTab, setSidebarTab] = useState('frame');
  const [selectedTextLayerId, setSelectedTextLayerId] = useState(null);
  const [clipboardTextLayer, setClipboardTextLayer] = useState(null);
  const [mobilePanel, setMobilePanel] = useState('canvas');
  const [showLeftSidebar, setShowLeftSidebar] = useState(true);
  const [showRightSidebar, setShowRightSidebar] = useState(false);
  const [textSnapGuides, setTextSnapGuides] = useState([]);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const canvasViewportRef = useRef(null);
  const canvasBoxRef = useRef(null);

  useEffect(() => {
    const el = canvasViewportRef.current;
    if (!el || !isOpen) return;
    const onWheel = (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -15 : 15;
        setZoomLevel((z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z + delta)));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [isOpen, MIN_ZOOM, MAX_ZOOM]);

  const activeEvent = useMemo(() => {
    if (!Array.isArray(events) || events.length === 0) return null;
    const assigned = customFrame?.assignedEventIds || [];
    if (assigned.length > 0) {
      return events.find((e) => e.id === assigned[0]) || events[0];
    }
    return events.find((e) => e.active || e.isActive) || events[0];
  }, [events, customFrame?.assignedEventIds]);

  const previewData = useMemo(
    () => buildPhotoboothPreviewData(config, activeEvent),
    [config, activeEvent]
  );

  const paperPreset = PAPER_PRESETS[customFrame?.paperSize || '4R'] || PAPER_PRESETS['4R'];
  const isLandscape = customFrame?.orientation === 'landscape';
  const canvasW = Number(
    customFrame?.width || (isLandscape ? paperPreset.landscape.width : paperPreset.portrait.width)
  );
  const canvasH = Number(
    customFrame?.height || (isLandscape ? paperPreset.landscape.height : paperPreset.portrait.height)
  );

  const isMobile = viewportWidth < 1024;
  const baseMaxWidth = isMobile
    ? Math.max(240, Math.min(viewportWidth - 48, isLandscape ? 520 : 340))
    : isLandscape
      ? 640
      : 420;
  const displayWidthPx = Math.round(baseMaxWidth * (zoomLevel / 100));
  const displayHeightPx = Math.round(displayWidthPx * (canvasH / Math.max(1, canvasW)));

  const {
    localSlots,
    setLocalSlots,
    latestSlotsRef,
    localTextLayers,
    latestTextLayersRef,
    dragInfoRef,
    resizeInfoRef,
    historyState,
    pushHistory,
    handleUndo,
    handleRedo,
    commitSlots,
    commitTextLayers,
  } = useFrameHistory(customFrame?.slots, customFrame?.textLayers, onUpdateFrame);

  useEffect(() => {
    if (selectedTextLayerId && !localTextLayers.some((l) => l.id === selectedTextLayerId)) {
      setSelectedTextLayerId(null);
      setActiveSelectionType('frame');
      setSidebarTab('frame');
    }
  }, [localTextLayers, selectedTextLayerId]);

  const slotOps = useSlotOperations({
    activeSlots: localSlots,
    canvasW,
    canvasH,
    commitSlots,
  });

  const { isUploading, uploadError, fileInputRef, handleFileUpload } = useFrameUpload({
    customFrame,
    canvasW,
    canvasH,
    activeSlots: localSlots,
    commitSlots,
    onUpdateFrame,
    setToastMessage: slotOps.setToastMessage,
  });

  const { slotPhotoIndices, uniquePhotoCount } = useMemo(
    () => resolveSlotsPhotoMapping(localSlots),
    [localSlots]
  );
  const isMirrorModeActive = localSlots.some(
    (s) => s.mirrorFromSlot !== null && s.mirrorFromSlot !== undefined
  );

  const showToast = (msg) => {
    slotOps.setToastMessage(msg);
    setTimeout(() => slotOps.setToastMessage(''), 2000);
  };

  // Text Layer Operations
  const handleSelectFrame = () => {
    setActiveSelectionType('frame');
    setSidebarTab('frame');
    slotOps.setSelectedSlotIndex(null);
    setSelectedTextLayerId(null);
  };

  const handleSelectSlot = (idx) => {
    setActiveSelectionType('slot');
    setSidebarTab('slots');
    slotOps.setSelectedSlotIndex(idx);
    setSelectedTextLayerId(null);
    setShowRightSidebar(true);
  };

  const handleSelectTextLayer = (id) => {
    setActiveSelectionType('text');
    setSidebarTab('text');
    setSelectedTextLayerId(id);
    slotOps.setSelectedSlotIndex(null);
    setShowRightSidebar(true);
  };

  const handleAddTextLayer = () => {
    const defaultField = PHOTOBOOTH_DYNAMIC_FIELDS[0];
    const newLayer = {
      id: `txt-${Date.now()}`,
      field: defaultField.value,
      label: defaultField.label,
      fontFamily: "'Plus Jakarta Sans', sans-serif",
      fontSize: Math.round(Math.max(24, canvasW * 0.04)),
      fontWeight: 700,
      fontStyle: 'normal',
      color: '#1E293B',
      align: 'center',
      x: Math.round(canvasW / 2),
      y: Math.round(canvasH * 0.12),
      letterSpacing: 0,
      textTransform: 'none',
      fallbackText: '',
      lineHeight: 1.2,
    };
    const updated = [...localTextLayers, newLayer];
    commitTextLayers(updated, true);
    handleSelectTextLayer(newLayer.id);
    showToast('Text layer ditambahkan');
  };

  const handleUpdateTextLayer = (id, patch) => {
    const updated = localTextLayers.map((l) => (l.id === id ? { ...l, ...patch } : l));
    commitTextLayers(updated, true);
  };

  const handleRemoveTextLayer = (id) => {
    const updated = localTextLayers.filter((l) => l.id !== id);
    commitTextLayers(updated, true);
    if (selectedTextLayerId === id) {
      handleSelectFrame();
    }
    showToast('Text layer dihapus');
  };

  const handleDuplicateTextLayer = (id) => {
    const src = localTextLayers.find((l) => l.id === id);
    if (!src) return;
    const copy = {
      ...src,
      id: `txt-${Date.now()}`,
      y: Math.min(canvasH - 20, (src.y || 100) + 40),
    };
    const updated = [...localTextLayers, copy];
    commitTextLayers(updated, true);
    handleSelectTextLayer(copy.id);
    showToast('Text layer diduplikat');
  };

  const handleReorderTextLayers = (fromIndex, toIndex) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= localTextLayers.length ||
      toIndex >= localTextLayers.length
    ) {
      return;
    }
    const updated = [...localTextLayers];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    commitTextLayers(updated, true);
  };

  const copySelectedTextLayer = () => {
    const src = localTextLayers.find((l) => l.id === selectedTextLayerId);
    if (!src) return;
    setClipboardTextLayer({ ...src });
    showToast('Text layer disalin');
  };

  const pasteTextLayer = () => {
    if (!clipboardTextLayer) return;
    const copy = {
      ...clipboardTextLayer,
      id: `txt-${Date.now()}`,
      y: Math.min(canvasH - 20, (clipboardTextLayer.y || 100) + 40),
    };
    const updated = [...localTextLayers, copy];
    commitTextLayers(updated, true);
    handleSelectTextLayer(copy.id);
    showToast('Text layer ditempelkan');
  };

  const handleTextDragStart = (clientX, clientY, layerId) => {
    const target = latestTextLayersRef.current.find((l) => l.id === layerId);
    if (!target) return;
    const startX = clientX;
    const startY = clientY;
    const initialX = target.x != null ? target.x : Math.round(canvasW / 2);
    const initialY = target.y ?? 100;
    const sc = canvasW / Math.max(1, displayWidthPx);
    const el = canvasBoxRef.current?.querySelector(`[data-text-layer-id="${layerId}"]`);
    const textWidth = el ? el.offsetWidth * sc : 0;
    const align = target.align || 'center';
    const leftOffset = align === 'center' ? -textWidth / 2 : align === 'right' ? -textWidth : 0;
    const rightOffset = leftOffset + textWidth;

    const applyMove = (moveX, moveY) => {
      let newX = Math.round(initialX + (moveX - startX) * sc);
      let newY = Math.round(initialY + (moveY - startY) * sc);
      const activeGuides = [];
      const SNAP_THRESH = 12;

      // 1. Canvas center (vertical & horizontal)
      const cx = Math.round(canvasW / 2);
      const cy = Math.round(canvasH / 2);
      if (Math.abs(newX - cx) < 18) {
        newX = cx;
        activeGuides.push({ type: 'v', pos: cx, kind: 'center' });
      }
      if (Math.abs(newY - cy) < 18) {
        newY = cy;
        activeGuides.push({ type: 'h', pos: cy, kind: 'center' });
      }

      // 2. Align with photo slots (left edge, right edge, & center)
      latestSlotsRef.current.forEach((slot) => {
        const sRight = slot.x + slot.width;
        const sBottom = slot.y + slot.height;
        const sCx = Math.round(slot.x + slot.width / 2);
        const sCy = Math.round(slot.y + slot.height / 2);

        const curLeft = newX + leftOffset;
        const curRight = newX + rightOffset;

        if (Math.abs(curLeft - slot.x) < SNAP_THRESH) {
          newX = Math.round(slot.x - leftOffset);
          activeGuides.push({ type: 'v', pos: slot.x, kind: 'object' });
        } else if (Math.abs(curRight - sRight) < SNAP_THRESH) {
          newX = Math.round(sRight - rightOffset);
          activeGuides.push({ type: 'v', pos: sRight, kind: 'object' });
        } else if (Math.abs(curLeft - sRight) < SNAP_THRESH) {
          newX = Math.round(sRight - leftOffset);
          activeGuides.push({ type: 'v', pos: sRight, kind: 'object' });
        } else if (Math.abs(curRight - slot.x) < SNAP_THRESH) {
          newX = Math.round(slot.x - rightOffset);
          activeGuides.push({ type: 'v', pos: slot.x, kind: 'object' });
        } else if (Math.abs(newX - sCx) < SNAP_THRESH) {
          newX = sCx;
          activeGuides.push({ type: 'v', pos: sCx, kind: 'object' });
        }

        if (Math.abs(newY - slot.y) < SNAP_THRESH) {
          newY = slot.y;
          activeGuides.push({ type: 'h', pos: slot.y, kind: 'object' });
        } else if (Math.abs(newY - sBottom) < SNAP_THRESH) {
          newY = sBottom;
          activeGuides.push({ type: 'h', pos: sBottom, kind: 'object' });
        } else if (Math.abs(newY - sCy) < SNAP_THRESH) {
          newY = sCy;
          activeGuides.push({ type: 'h', pos: sCy, kind: 'object' });
        }
      });

      // 3. Align with other text layers
      latestTextLayersRef.current.forEach((other) => {
        if (other.id === layerId) return;
        const ox = other.x != null ? other.x : cx;
        const oy = other.y ?? 100;
        if (Math.abs(newX - ox) < SNAP_THRESH) {
          newX = ox;
          activeGuides.push({ type: 'v', pos: ox, kind: 'object' });
        }
        if (Math.abs(newY - oy) < SNAP_THRESH) {
          newY = oy;
          activeGuides.push({ type: 'h', pos: oy, kind: 'object' });
        }
      });

      newX = Math.max(0, Math.min(canvasW, newX));
      newY = Math.max(0, Math.min(canvasH, newY));
      setTextSnapGuides(activeGuides);

      const updated = latestTextLayersRef.current.map((l) =>
        l.id === layerId ? { ...l, x: newX, y: newY } : l
      );
      commitTextLayers(updated, false);
    };

    const onMouseMove = (e) => applyMove(e.clientX, e.clientY);
    const onTouchMove = (e) => {
      if (e.touches && e.touches[0]) applyMove(e.touches[0].clientX, e.touches[0].clientY);
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onPointerUp, true);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onPointerUp, true);
      setTextSnapGuides([]);
    };
    const onPointerUp = () => {
      pushHistory(latestSlotsRef.current, latestTextLayersRef.current);
      cleanup();
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onPointerUp, true);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onPointerUp, true);
  };

  const handleTextRotateStart = (clientX, clientY, layerId) => {
    const el = canvasBoxRef.current?.querySelector(`[data-text-layer-id="${layerId}"]`);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const applyRotate = (mx, my, snap) => {
      let deg = Math.round((Math.atan2(my - cy, mx - cx) * 180) / Math.PI + 45);
      if (snap) deg = Math.round(deg / 15) * 15;
      while (deg > 180) deg -= 360;
      while (deg < -180) deg += 360;
      const updated = latestTextLayersRef.current.map((l) =>
        l.id === layerId ? { ...l, rotation: deg } : l
      );
      commitTextLayers(updated, false);
    };
    const onMove = (e) => applyRotate(e.clientX, e.clientY, e.shiftKey);
    const onTouch = (e) => {
      if (e.touches && e.touches[0]) applyRotate(e.touches[0].clientX, e.touches[0].clientY, false);
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp, true);
      window.removeEventListener('touchmove', onTouch);
      window.removeEventListener('touchend', onUp, true);
    };
    const onUp = () => {
      pushHistory(latestSlotsRef.current, latestTextLayersRef.current);
      cleanup();
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('touchmove', onTouch, { passive: true });
    window.addEventListener('touchend', onUp, true);
  };

  const handleSlotRotateStart = (clientX, clientY, slotIdx, slotEl) => {
    if (!slotEl) return;
    const rect = slotEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const applyRotate = (mx, my, snap) => {
      let deg = Math.round((Math.atan2(my - cy, mx - cx) * 180) / Math.PI + 45);
      if (snap) deg = Math.round(deg / 15) * 15;
      while (deg > 180) deg -= 360;
      while (deg < -180) deg += 360;
      const updated = latestSlotsRef.current.map((s, i) =>
        i === slotIdx ? { ...s, rotation: deg } : s
      );
      setLocalSlots(updated);
      latestSlotsRef.current = updated;
      onUpdateFrame({ slots: updated });
    };
    const onMove = (e) => applyRotate(e.clientX, e.clientY, e.shiftKey);
    const onTouch = (e) => {
      if (e.touches && e.touches[0]) applyRotate(e.touches[0].clientX, e.touches[0].clientY, false);
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp, true);
      window.removeEventListener('touchmove', onTouch);
      window.removeEventListener('touchend', onUp, true);
    };
    const onUp = () => {
      pushHistory(latestSlotsRef.current, latestTextLayersRef.current);
      cleanup();
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('touchmove', onTouch, { passive: true });
    window.addEventListener('touchend', onUp, true);
  };

  const handleTextResizeStart = (clientX, clientY, layerId, handle) => {
    const target = latestTextLayersRef.current.find((l) => l.id === layerId);
    if (!target) return;
    const sc = canvasW / Math.max(1, displayWidthPx);
    const el = canvasBoxRef.current?.querySelector(`[data-text-layer-id="${layerId}"]`);
    const initialW = target.maxWidth || (el ? Math.round(el.offsetWidth * sc) : 400);
    const initialH = target.boxHeight || (el ? Math.round(el.offsetHeight * sc) : 80);
    const initialFontSize = target.fontSize || 36;
    const startX = clientX;
    const startY = clientY;

    const applyResize = (moveX, moveY) => {
      if (handle === 'n' || handle === 's') {
        const dy = (moveY - startY) * sc;
        const sign = handle === 's' ? 1 : -1;
        const nextH = Math.max(24, Math.min(canvasH, Math.round(initialH + sign * dy * 2)));
        const updated = latestTextLayersRef.current.map((l) =>
          l.id === layerId ? { ...l, boxHeight: nextH } : l
        );
        commitTextLayers(updated, false);
        return;
      }

      const dx = (moveX - startX) * sc;
      const sign = handle === 'e' ? 1 : -1;
      const align = target.align || 'center';
      const isLocked = target.lockWidthResize !== false;
      const alignFactor = isLocked && align === 'center' ? 2 : 1;
      let nextW = Math.max(80, Math.min(canvasW, Math.round(initialW + sign * dx * alignFactor)));
      let nextX = target.x != null ? target.x : Math.round(canvasW / 2);

      // When unlocked, resizing one side keeps the opposite side anchored
      if (!isLocked) {
        const halfDelta = (nextW - initialW) / 2;
        if (align === 'center') {
          nextX = Math.round((target.x != null ? target.x : canvasW / 2) + sign * halfDelta);
        } else if (align === 'left' && handle === 'w') {
          nextX = Math.round((target.x != null ? target.x : 0) - (nextW - initialW));
        } else if (align === 'right' && handle === 'e') {
          nextX = Math.round((target.x != null ? target.x : canvasW) + (nextW - initialW));
        }
      }

      const activeGuides = [];
      const SNAP_THRESH = 12;
      const anchorX = target.x != null ? target.x : Math.round(canvasW / 2);

      // Snap text box width / edges to nearby slots
      latestSlotsRef.current.forEach((slot) => {
        const sRight = slot.x + slot.width;
        const leftOffset = align === 'center' ? -nextW / 2 : align === 'right' ? -nextW : 0;
        const curLeft = anchorX + leftOffset;
        const curRight = curLeft + nextW;

        if (handle === 'e') {
          if (Math.abs(curRight - sRight) < SNAP_THRESH) {
            nextW = Math.max(80, Math.round(align === 'center' ? (sRight - anchorX) * 2 : sRight - curLeft));
            activeGuides.push({ type: 'v', pos: sRight, kind: 'object' });
          } else if (Math.abs(curRight - slot.x) < SNAP_THRESH) {
            nextW = Math.max(80, Math.round(align === 'center' ? (slot.x - anchorX) * 2 : slot.x - curLeft));
            activeGuides.push({ type: 'v', pos: slot.x, kind: 'object' });
          }
        } else if (handle === 'w') {
          if (Math.abs(curLeft - slot.x) < SNAP_THRESH) {
            nextW = Math.max(80, Math.round(align === 'center' ? (anchorX - slot.x) * 2 : curRight - slot.x));
            activeGuides.push({ type: 'v', pos: slot.x, kind: 'object' });
          } else if (Math.abs(curLeft - sRight) < SNAP_THRESH) {
            nextW = Math.max(80, Math.round(align === 'center' ? (anchorX - sRight) * 2 : curRight - sRight));
            activeGuides.push({ type: 'v', pos: sRight, kind: 'object' });
          }
        }

        // Also snap to matching width of a slot
        if (Math.abs(nextW - slot.width) < SNAP_THRESH) {
          nextW = slot.width;
          activeGuides.push({ type: 'v', pos: slot.x, kind: 'object' });
          activeGuides.push({ type: 'v', pos: sRight, kind: 'object' });
        }
      });

      setTextSnapGuides(activeGuides);

      const updated = latestTextLayersRef.current.map((l) =>
        l.id === layerId ? { ...l, maxWidth: nextW, x: nextX } : l
      );
      commitTextLayers(updated, false);
    };

    const onMouseMove = (e) => applyResize(e.clientX, e.clientY);
    const onTouchMove = (e) => {
      if (e.touches && e.touches[0]) applyResize(e.touches[0].clientX, e.touches[0].clientY);
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onPointerUp, true);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onPointerUp, true);
      setTextSnapGuides([]);
    };
    const onPointerUp = () => {
      pushHistory(latestSlotsRef.current, latestTextLayersRef.current);
      cleanup();
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onPointerUp, true);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onPointerUp, true);
  };

  const { snapGuides, handleSlotDragStart, handleResizeStart } = useSlotInteractions({
    isOpen,
    canvasW,
    canvasH,
    displayWidthPx,
    latestSlotsRef,
    dragInfoRef,
    resizeInfoRef,
    safeSelectedIdx: slotOps.safeSelectedIdx,
    activeSlotsCount: localSlots.length,
    setSelectedSlotIndex: slotOps.setSelectedSlotIndex,
    setLocalSlots,
    commitSlots,
    pushHistory,
    handleUndo,
    handleRedo,
    copySelectedSlot: slotOps.copySelectedSlot,
    pasteSlot: slotOps.pasteSlot,
    removeSlot: slotOps.removeSlot,
    onUpdateFrame,
    sidebarTab,
    selectedTextLayerId,
    setSelectedTextLayerId,
    onSelectFrame: handleSelectFrame,
    latestTextLayersRef,
    commitTextLayers,
    removeTextLayer: handleRemoveTextLayer,
    duplicateTextLayer: handleDuplicateTextLayer,
    copySelectedTextLayer,
    pasteTextLayer,
    setZoomLevel,
    MIN_ZOOM,
    MAX_ZOOM,
  });

  const handlePaperSizeChange = (newPaperSize) => {
    const preset = PAPER_PRESETS[newPaperSize] || PAPER_PRESETS['4R'];
    const dims = isLandscape && preset.hasOrientation ? preset.landscape : preset.portrait;
    onUpdateFrame({
      paperSize: newPaperSize,
      width: dims.width,
      height: dims.height,
    });
    showToast(`Kertas diubah ke ${preset.label}`);
  };

  const handleOrientationChange = (newOrientation) => {
    const dims = newOrientation === 'landscape' ? paperPreset.landscape : paperPreset.portrait;
    onUpdateFrame({
      orientation: newOrientation,
      width: dims.width,
      height: dims.height,
    });
  };

  const handleApplySlotPreset = (count) => {
    const preset = SLOT_PRESETS[count];
    if (!preset) return;
    const raw = isLandscape ? preset.landscape : preset.portrait;
    const cloned = raw.map((s) => ({ ...s }));
    commitSlots(cloned, true);
    handleSelectSlot(0);
    showToast(`Preset ${count} foto diterapkan`);
  };

  const handleSaveAndClose = () => {
    const finalFrame = {
      ...customFrame,
      slots: latestSlotsRef.current,
      textLayers: latestTextLayersRef.current,
    };
    onUpdateFrame(finalFrame);
    if (typeof onSave === 'function') onSave(finalFrame);
    onClose();
  };

  const selectedTextLayer = localTextLayers.find((l) => l.id === selectedTextLayerId) || null;

  if (!isOpen) return null;

  const modalContent = (
    <div className="fixed inset-0 z-[100] bg-zinc-100 flex flex-col overflow-hidden text-zinc-900">
      <EditorHeaderBar
        frameName={frameName}
        paperPreset={paperPreset}
        isLandscape={isLandscape}
        canvasW={canvasW}
        canvasH={canvasH}
        isMirrorModeActive={isMirrorModeActive}
        uniquePhotoCount={uniquePhotoCount}
        handleUndo={handleUndo}
        handleRedo={handleRedo}
        historyState={historyState}
        zoomLevel={zoomLevel}
        setZoomLevel={setZoomLevel}
        MIN_ZOOM={MIN_ZOOM}
        MAX_ZOOM={MAX_ZOOM}
        handleSaveAndClose={handleSaveAndClose}
        onClose={onClose}
      />

      <EditorToolbar
        showGrid={showGrid}
        setShowGrid={setShowGrid}
        gridSize={gridSize}
        setGridSize={setGridSize}
        frameImageUrl={customFrame?.imageUrl || ''}
        showPlaceholders={showPlaceholders}
        setShowPlaceholders={setShowPlaceholders}
        frameOpacity={frameOpacity}
        setFrameOpacity={setFrameOpacity}
        showLeftSidebar={showLeftSidebar}
        onToggleLeftSidebar={() => setShowLeftSidebar((v) => !v)}
        showRightSidebar={showRightSidebar}
        onToggleRightSidebar={() => setShowRightSidebar((v) => !v)}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Desktop Left Sidebar */}
        {showLeftSidebar && (
          <div className="hidden lg:flex shrink-0">
          <FrameLeftBar
            customFrame={customFrame}
            activeSlots={localSlots}
            localTextLayers={localTextLayers}
            activeSelectionType={activeSelectionType}
            safeSelectedIdx={slotOps.safeSelectedIdx}
            selectedTextLayerId={selectedTextLayerId}
            slotPhotoIndices={slotPhotoIndices}
            previewData={previewData}
            onSelectFrame={handleSelectFrame}
            onSelectSlot={handleSelectSlot}
            onSelectTextLayer={handleSelectTextLayer}
            onAddSlot={slotOps.addSlot}
            onRemoveSlot={slotOps.removeSlot}
            onAddMirrorSlot={slotOps.addMirrorSlot}
            onReorderSlots={slotOps.reorderSlots}
            onAddTextLayer={handleAddTextLayer}
            onRemoveTextLayer={handleRemoveTextLayer}
            onDuplicateTextLayer={handleDuplicateTextLayer}
            onReorderTextLayers={handleReorderTextLayers}
          />
          </div>
        )}

        <FrameCanvas
          canvasViewportRef={canvasViewportRef}
          canvasBoxRef={canvasBoxRef}
          customFrame={customFrame}
          canvasW={canvasW}
          canvasH={canvasH}
          displayWidthPx={displayWidthPx}
          displayHeightPx={displayHeightPx}
          showGrid={showGrid}
          gridSize={gridSize}
          snapGuides={snapGuides.length > 0 ? snapGuides : textSnapGuides}
          showPlaceholders={showPlaceholders}
          frameOpacity={frameOpacity}
          activeSlots={localSlots}
          localTextLayers={localTextLayers}
          slotPhotoIndices={slotPhotoIndices}
          previewData={previewData}
          activeSelectionType={activeSelectionType}
          safeSelectedIdx={slotOps.safeSelectedIdx}
          selectedTextLayerId={selectedTextLayerId}
          onSelectFrame={handleSelectFrame}
          onSelectSlot={handleSelectSlot}
          onSelectTextLayer={handleSelectTextLayer}
          onSlotDragStart={handleSlotDragStart}
          onResizeStart={handleResizeStart}
          onTextDragStart={handleTextDragStart}
          onTextResizeStart={handleTextResizeStart}
          onTextRotateStart={handleTextRotateStart}
          onSlotRotateStart={handleSlotRotateStart}
        />

        {/* Desktop Right Inspector */}
        {showRightSidebar && (
          <div className="hidden lg:flex shrink-0">
          <FrameRightInspector
            customFrame={customFrame}
            activeSelectionType={activeSelectionType}
            canvasW={canvasW}
            canvasH={canvasH}
            isLandscape={isLandscape}
            paperPreset={paperPreset}
            selectedSlot={slotOps.selectedSlot}
            safeSelectedIdx={slotOps.safeSelectedIdx}
            activeSlots={localSlots}
            clipboardSlot={slotOps.clipboardSlot}
            selectedTextLayer={selectedTextLayer}
            previewData={previewData}
            isUploading={isUploading}
            uploadError={uploadError}
            fileInputRef={fileInputRef}
            onUploadClick={() => fileInputRef.current?.click()}
            onFileUpload={handleFileUpload}
            onPaperSizeChange={handlePaperSizeChange}
            onOrientationChange={handleOrientationChange}
            onApplySlotPreset={handleApplySlotPreset}
            onUpdateFrame={onUpdateFrame}
            onUpdateSelectedSlot={slotOps.updateSelectedSlot}
            onCopySelectedSlot={slotOps.copySelectedSlot}
            onPasteSlot={slotOps.pasteSlot}
            onApplySizeToAllSlots={slotOps.applySizeToAllSlots}
            onApplyStyleToAllSlots={slotOps.applyStyleToAllSlots}
            onSetSlotMirrorSource={slotOps.setSlotMirrorSource}
            onRemoveSlot={slotOps.removeSlot}
            onUpdateTextLayer={handleUpdateTextLayer}
            onDuplicateTextLayer={handleDuplicateTextLayer}
            onRemoveTextLayer={handleRemoveTextLayer}
          />
          </div>
        )}

        {/* Mobile Bottom Sheet for Layers / Inspector */}
        {mobilePanel !== 'canvas' && (
          <div className="lg:hidden absolute inset-x-0 bottom-0 z-50 h-[55vh] max-h-[65dvh] flex flex-col bg-white border-t border-zinc-200 rounded-t-2xl shadow-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setMobilePanel('canvas')}
              className="w-full py-2 flex items-center justify-center shrink-0 border-b border-zinc-200 cursor-pointer"
              aria-label="Tutup panel"
            >
              <span className="w-10 h-1 rounded-full bg-zinc-600" />
            </button>
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
              {mobilePanel === 'layers' ? (
                <FrameLeftBar
                  className="w-full h-full"
                  customFrame={customFrame}
                  activeSlots={localSlots}
                  localTextLayers={localTextLayers}
                  activeSelectionType={activeSelectionType}
                  safeSelectedIdx={slotOps.safeSelectedIdx}
                  selectedTextLayerId={selectedTextLayerId}
                  slotPhotoIndices={slotPhotoIndices}
                  previewData={previewData}
                  onSelectFrame={() => {
                    handleSelectFrame();
                    setMobilePanel('inspector');
                  }}
                  onSelectSlot={(idx) => {
                    handleSelectSlot(idx);
                    setMobilePanel('inspector');
                  }}
                  onSelectTextLayer={(id) => {
                    handleSelectTextLayer(id);
                    setMobilePanel('inspector');
                  }}
                  onAddSlot={slotOps.addSlot}
                  onRemoveSlot={slotOps.removeSlot}
                  onAddMirrorSlot={slotOps.addMirrorSlot}
                  onReorderSlots={slotOps.reorderSlots}
                  onAddTextLayer={() => {
                    handleAddTextLayer();
                    setMobilePanel('inspector');
                  }}
                  onRemoveTextLayer={handleRemoveTextLayer}
                  onDuplicateTextLayer={handleDuplicateTextLayer}
                  onReorderTextLayers={handleReorderTextLayers}
                />
              ) : (
                <FrameRightInspector
                  className="w-full h-full"
                  customFrame={customFrame}
                  activeSelectionType={activeSelectionType}
                  canvasW={canvasW}
                  canvasH={canvasH}
                  isLandscape={isLandscape}
                  paperPreset={paperPreset}
                  selectedSlot={slotOps.selectedSlot}
                  safeSelectedIdx={slotOps.safeSelectedIdx}
                  activeSlots={localSlots}
                  clipboardSlot={slotOps.clipboardSlot}
                  selectedTextLayer={selectedTextLayer}
                  previewData={previewData}
                  isUploading={isUploading}
                  uploadError={uploadError}
                  fileInputRef={fileInputRef}
                  onUploadClick={() => fileInputRef.current?.click()}
                  onFileUpload={handleFileUpload}
                  onPaperSizeChange={handlePaperSizeChange}
                  onOrientationChange={handleOrientationChange}
                  onApplySlotPreset={handleApplySlotPreset}
                  onUpdateFrame={onUpdateFrame}
                  onUpdateSelectedSlot={slotOps.updateSelectedSlot}
                  onCopySelectedSlot={slotOps.copySelectedSlot}
                  onPasteSlot={slotOps.pasteSlot}
                  onApplySizeToAllSlots={slotOps.applySizeToAllSlots}
                  onApplyStyleToAllSlots={slotOps.applyStyleToAllSlots}
                  onSetSlotMirrorSource={slotOps.setSlotMirrorSource}
                  onRemoveSlot={slotOps.removeSlot}
                  onUpdateTextLayer={handleUpdateTextLayer}
                  onDuplicateTextLayer={handleDuplicateTextLayer}
                  onRemoveTextLayer={handleRemoveTextLayer}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="lg:hidden h-14 bg-white border-t border-zinc-200 grid grid-cols-3 shrink-0 z-50">
        {[
          { id: 'canvas', label: 'Kanvas', icon: Maximize2 },
          { id: 'layers', label: 'Layer', icon: Layers },
          { id: 'inspector', label: 'Properti', icon: Sliders },
        ].map(({ id, label, icon: Icon }) => {
          const active = mobilePanel === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setMobilePanel(id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                active ? 'text-rose-600 bg-rose-500/10' : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <Icon size={17} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {slotOps.toastMessage && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-full bg-zinc-100 border border-zinc-200 text-xs font-semibold text-zinc-900 shadow-xl pointer-events-none">
          {slotOps.toastMessage}
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
