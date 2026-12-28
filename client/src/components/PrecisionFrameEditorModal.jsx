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
  };

  const handleSelectTextLayer = (id) => {
    setActiveSelectionType('text');
    setSidebarTab('text');
    setSelectedTextLayerId(id);
    slotOps.setSelectedSlotIndex(null);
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

    const applyMove = (moveX, moveY) => {
      let newX = Math.round(initialX + (moveX - startX) * sc);
      let newY = Math.round(initialY + (moveY - startY) * sc);
      if (Math.abs(newX - Math.round(canvasW / 2)) < 18) newX = Math.round(canvasW / 2);
      newX = Math.max(0, Math.min(canvasW, newX));
      newY = Math.max(0, Math.min(canvasH, newY));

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

  const { handleSlotDragStart, handleResizeStart } = useSlotInteractions({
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
      />

      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Desktop Left Sidebar */}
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
        />

        {/* Desktop Right Inspector */}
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

        {/* Mobile Bottom Sheet for Layers / Inspector */}
        {mobilePanel !== 'canvas' && (
          <div className="lg:hidden absolute inset-x-0 bottom-0 z-50 max-h-[55vh] flex flex-col bg-white border-t border-zinc-200 rounded-t-2xl shadow-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setMobilePanel('canvas')}
              className="w-full py-2 flex items-center justify-center shrink-0 border-b border-zinc-200 cursor-pointer"
              aria-label="Tutup panel"
            >
              <span className="w-10 h-1 rounded-full bg-zinc-600" />
            </button>
            <div className="flex-1 min-h-0 flex overflow-hidden">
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
