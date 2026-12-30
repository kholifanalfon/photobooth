import React, { useState, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Layers,
  Plus,
  Copy,
  Trash2,
  Check,
  Upload,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Sliders,
  Sparkles,
  Edit3,
  FileText,
  Search,
  Globe,
  Calendar
} from 'lucide-react';
import { PAPER_PRESETS, SLOT_PRESETS } from '../constants/framePresets.js';
import PrecisionFrameEditorModal from './PrecisionFrameEditorModal.jsx';
import { resolveApiUrl } from '../utils/apiConfig.js';

export default function FrameManagerModal({
  isOpen,
  onClose,
  config = {},
  onUpdateConfig,
  customFrames,
  events = [],
  onSaveFrames
}) {
  const [selectedFrameIndex, setSelectedFrameIndex] = useState(0);
  const [isPrecisionModalOpen, setIsPrecisionModalOpen] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [deleteConfirmFrame, setDeleteConfirmFrame] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const fileInputRef = useRef(null);

  const availableEvents = useMemo(() => {
    if (Array.isArray(events) && events.length > 0) {
      return events;
    }
    if (Array.isArray(config?.events) && config.events.length > 0) {
      return config.events;
    }
    return [];
  }, [events, config?.events]);

  const rawFrames = useMemo(() => {
    let sourceList = null;
    if (Array.isArray(customFrames) && customFrames.length > 0) {
      sourceList = customFrames;
    } else if (Array.isArray(config?.customFrames) && config.customFrames.length > 0) {
      sourceList = config.customFrames;
    }

    if (sourceList && sourceList.length > 0) {
      return sourceList.map((f) => ({
        ...f,
        isGlobal: f.isGlobal !== false,
        assignedEventIds: Array.isArray(f.assignedEventIds) ? f.assignedEventIds : []
      }));
    }

    const fallbackFrame = config?.customFrame || {
      id: 'frame-1',
      name: 'Frame 1 (4R)',
      enabled: true,
      imageUrl: '',
      orientation: 'portrait',
      paperSize: '4R',
      width: 1200,
      height: 1800,
      slots: (SLOT_PRESETS[4]?.portrait || []).map((s) => ({ ...s }))
    };

    return [
      {
        ...fallbackFrame,
        isGlobal: fallbackFrame.isGlobal !== false,
        assignedEventIds: Array.isArray(fallbackFrame.assignedEventIds)
          ? fallbackFrame.assignedEventIds
          : []
      }
    ];
  }, [customFrames, config?.customFrames, config?.customFrame]);

  const filteredFrames = useMemo(() => {
    if (!searchQuery.trim()) return rawFrames;
    const q = searchQuery.toLowerCase();
    return rawFrames.filter((f) => {
      const matchName = (f?.name || '').toLowerCase().includes(q);
      const matchEvent = (f?.assignedEventIds || []).some((evId) => {
        const ev = availableEvents.find((e) => e.id === evId);
        return ev && (ev.name || '').toLowerCase().includes(q);
      });
      return matchName || matchEvent;
    });
  }, [rawFrames, searchQuery, availableEvents]);

  const activeCount = useMemo(() => {
    return rawFrames.filter((f) => f && f.enabled).length;
  }, [rawFrames]);

  const safeFrameIndex = Math.min(
    Math.max(0, selectedFrameIndex),
    Math.max(0, rawFrames.length - 1)
  );
  const currentEditingFrame = rawFrames[safeFrameIndex] || rawFrames[0];

  const emitChanges = (updated) => {
    const activeFrame = updated.find((f) => f.enabled) || updated[0];
    if (typeof onUpdateConfig === 'function') {
      onUpdateConfig({
        customFrames: updated,
        customFrame: activeFrame
      });
    }
    if (typeof onSaveFrames === 'function') {
      onSaveFrames(updated);
    }
  };

  const updateFrameAtIndex = (idxToUpdate, patch) => {
    const updated = rawFrames.map((f, idx) => {
      if (idx === idxToUpdate) {
        return { ...f, ...patch };
      }
      return f;
    });
    emitChanges(updated);
  };

  const handleAddNewFrame = () => {
    const newId = `frame-${Date.now()}`;
    const newName = `Frame ${rawFrames.length + 1}`;
    const newFrame = {
      id: newId,
      name: newName,
      enabled: true,
      isGlobal: true,
      assignedEventIds: [],
      imageUrl: '',
      orientation: 'portrait',
      paperSize: '4R',
      width: 1200,
      height: 1800,
      slots: (SLOT_PRESETS[4]?.portrait || []).map((s) => ({ ...s }))
    };
    const updated = [...rawFrames, newFrame];
    setSelectedFrameIndex(rawFrames.length);
    emitChanges(updated);
  };

  const handleDuplicateFrame = (indexToDup) => {
    const source = rawFrames[indexToDup] || currentEditingFrame;
    const newId = `frame-${Date.now()}`;
    const newFrame = {
      ...JSON.parse(JSON.stringify(source)),
      id: newId,
      name: `${source.name || 'Frame'} (Salinan)`,
      enabled: true,
      isGlobal: source.isGlobal !== false,
      assignedEventIds: Array.isArray(source.assignedEventIds) ? [...source.assignedEventIds] : []
    };
    const updated = [...rawFrames, newFrame];
    setSelectedFrameIndex(rawFrames.length);
    emitChanges(updated);
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmFrame) return;
    const indexToRemove = rawFrames.findIndex((f) => f.id === deleteConfirmFrame.id);
    if (indexToRemove === -1 || rawFrames.length <= 1) {
      setDeleteConfirmFrame(null);
      return;
    }

    const frameToDelete = rawFrames[indexToRemove];
    const updated = rawFrames.filter((_, idx) => idx !== indexToRemove);
    const nextIdx = Math.max(0, indexToRemove - 1);
    setSelectedFrameIndex(nextIdx);

    emitChanges(updated);

    // Delete frame file from server if it was an uploaded file
    if (
      frameToDelete?.imageUrl &&
      (frameToDelete.imageUrl.includes('/uploads/') || frameToDelete.imageUrl.startsWith('frame_'))
    ) {
      try {
        const endpoint = resolveApiUrl('/api/config/frame');
        await fetch(endpoint, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            frameId: frameToDelete.id,
            imageUrl: frameToDelete.imageUrl
          })
        });
      } catch (err) {
        console.warn('Failed to delete frame file from server:', err);
      }
    }

    setDeleteConfirmFrame(null);
  };

  const handleUploadFrameFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploading(true);
      const formData = new FormData();
      formData.append('video', file); // Endpoint accepts 'video' field with category=frames
      formData.append('category', 'frames');

      const endpoint = resolveApiUrl('/api/photos/upload-video?category=frames');
      const res = await fetch(endpoint, {
        method: 'POST',
        body: formData
      });
      const data = await res.json();

      if (data.success && (data.videoUrl || data.mediaUrl)) {
        const frameUrl = data.videoUrl || data.mediaUrl;
        const img = new Image();
        img.onload = () => {
          const naturalW = img.naturalWidth || 1200;
          const naturalH = img.naturalHeight || 1800;
          const isLand = naturalW > naturalH;
          const isStandard4R =
            (naturalW === 1200 && naturalH === 1800) || (naturalW === 1800 && naturalH === 1200);

          const newId = `frame-${Date.now()}`;
          const cleanName =
            file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ') || `Frame ${rawFrames.length + 1}`;

          const newFrame = {
            id: newId,
            name: cleanName,
            enabled: true,
            isGlobal: true,
            assignedEventIds: [],
            imageUrl: frameUrl,
            orientation: isLand ? 'landscape' : 'portrait',
            paperSize: isStandard4R ? '4R' : 'image',
            width: naturalW,
            height: naturalH,
            slots: (SLOT_PRESETS[4]?.[isLand ? 'landscape' : 'portrait'] || []).map((s) => ({ ...s }))
          };

          const updated = [...rawFrames, newFrame];
          setSelectedFrameIndex(rawFrames.length);
          emitChanges(updated);
          setIsUploading(false);
          setIsPrecisionModalOpen(true);
        };
        img.onerror = () => {
          setIsUploading(false);
        };
        img.src = resolveApiUrl(frameUrl);
      } else {
        setIsUploading(false);
      }
    } catch (err) {
      console.error('Failed to upload frame file:', err);
      setIsUploading(false);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const openEditorForFrame = (frameId) => {
    const idx = rawFrames.findIndex((f) => f.id === frameId);
    if (idx !== -1) {
      setSelectedFrameIndex(idx);
      setIsPrecisionModalOpen(true);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="frame-manager-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-2 sm:p-4 select-none"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 10 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col bg-white border border-zinc-200 rounded-2xl w-full max-w-5xl h-[92vh] max-h-[92vh] shadow-2xl overflow-hidden text-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 border-b border-zinc-200 bg-zinc-50 shrink-0">
          <div className="flex items-center justify-between gap-3 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-zinc-100 border border-zinc-200 flex items-center justify-center text-zinc-800 shrink-0">
                <Layers size={17} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 id="frame-manager-title" className="text-sm sm:text-base font-semibold tracking-tight text-zinc-900 leading-tight truncate">
                    Kelola Frame
                  </h2>
                  <span className="text-[11px] font-mono tabular-nums text-zinc-500 whitespace-nowrap shrink-0">
                    {rawFrames.length} desain · {activeCount} aktif
                  </span>
                </div>
                <p className="hidden sm:block text-xs text-zinc-500 mt-0.5">
                  Katalog desain, ukuran kertas, dan pemetaan slot foto.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Dialog Kelola Frame"
              className="sm:hidden p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <input
              type="file"
              ref={fileInputRef}
              accept=".png,.jpg,.jpeg,.webp"
              onChange={handleUploadFrameFile}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="flex-1 sm:flex-initial justify-center px-3.5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors active:scale-[0.98] whitespace-nowrap"
            >
              <Upload size={14} />
              <span>{isUploading ? 'Mengunggah...' : 'Upload Frame'}</span>
            </button>

            <button
              type="button"
              onClick={handleAddNewFrame}
              className="flex-1 sm:flex-initial justify-center px-3.5 py-2 bg-white hover:bg-zinc-100 border border-zinc-300 text-zinc-800 hover:text-zinc-900 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors whitespace-nowrap"
            >
              <Plus size={14} />
              <span>Tambah</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Dialog Kelola Frame"
              className="hidden sm:flex p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* TOOLBAR: Search */}
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-6 border-b border-zinc-200 bg-white shrink-0">
          <div className="relative w-full sm:w-80">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              placeholder="Cari nama frame..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-zinc-100 border border-zinc-200 text-xs text-zinc-900 placeholder-zinc-400 focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {/* FRAME CARDS GRID CONTENT */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-white">
          {filteredFrames.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-zinc-500 space-y-3 text-center px-4">
              <ImageIcon size={44} className="text-zinc-600" />
              <div>
                <p className="text-base font-bold text-zinc-700">Tidak Ada Frame yang Cocok</p>
                <p className="text-xs text-zinc-500 mt-1">
                  {searchQuery ? 'Coba ubah kata kunci pencarian Anda.' : 'Mulai dengan menambahkan atau mengunggah frame baru.'}
                </p>
              </div>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="px-3.5 py-1.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-rose-600 cursor-pointer"
                >
                  Reset Pencarian
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredFrames.map((f, idx) => {
                const globalIndex = rawFrames.findIndex((rf) => rf.id === f.id);
                const isSelected = globalIndex === safeFrameIndex;
                const slotCount = Array.isArray(f.slots) ? f.slots.length : 0;
                const isOrientLandscape = f.orientation === 'landscape';
                const paperKey = f.paperSize || '4R';
                const paperPreset = PAPER_PRESETS[paperKey] || PAPER_PRESETS['4R'];

                const isImageSize =
                  f.paperSize === 'image' ||
                  (Number(f.width) > 0 &&
                    Number(f.height) > 0 &&
                    f.paperSize !== '4R' &&
                    f.paperSize !== '3x5cm' &&
                    f.paperSize !== '5x5cm' &&
                    (Number(f.width) !== 1200 || Number(f.height) !== 1800) &&
                    (Number(f.width) !== 1800 || Number(f.height) !== 1200));

                let frameW = f.orientation === 'landscape' ? 1800 : 1200;
                let frameH = f.orientation === 'landscape' ? 1200 : 1800;

                if (Number(f.width) > 0 && Number(f.height) > 0) {
                  const rawW = Number(f.width);
                  const rawH = Number(f.height);
                  if (isImageSize || paperPreset.hasOrientation === false || rawW === rawH) {
                    frameW = rawW;
                    frameH = rawH;
                  } else if (f.orientation === 'landscape') {
                    frameW = Math.max(rawW, rawH);
                    frameH = Math.min(rawW, rawH);
                  } else {
                    frameW = Math.min(rawW, rawH);
                    frameH = Math.max(rawW, rawH);
                  }
                } else if (paperPreset && paperPreset.id !== 'image') {
                  const isLand = paperPreset.hasOrientation && f.orientation === 'landscape';
                  frameW = isLand ? paperPreset.landscape.width : paperPreset.portrait.width;
                  frameH = isLand ? paperPreset.landscape.height : paperPreset.portrait.height;
                }

                const isSquare = frameW === frameH;
                const paperBadgeLabel = (() => {
                  if (isImageSize) {
                    if (isSquare) return 'Ukuran Frame (Kotak)';
                    return `Ukuran Frame ${isOrientLandscape ? 'Landscape' : 'Portrait'}`;
                  }
                  if (f.paperSize === '5x5cm') return '5×5 cm';
                  if (f.paperSize === '3x5cm') return `3×5 cm ${isOrientLandscape ? 'Landscape' : 'Portrait'}`;
                  return `4R ${isOrientLandscape ? 'Landscape' : 'Portrait'}`;
                })();

                const isGlobal = f.isGlobal !== false;
                const assignedCount = Array.isArray(f.assignedEventIds) ? f.assignedEventIds.length : 0;

                return (
                  <motion.div
                    key={`fman-frame-${f.id || 'custom'}-${idx}`}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.15, delay: Math.min(idx * 0.03, 0.25) }}
                    className={`flex flex-col bg-white hover:bg-zinc-100 border rounded-2xl overflow-hidden shadow-md transition-all group ${
                      isSelected
                        ? 'border-zinc-200 hover:border-zinc-300'
                        : f.enabled
                        ? 'border-zinc-200 hover:border-zinc-300'
                        : 'border-zinc-200 opacity-70 hover:opacity-100'
                    }`}
                  >
                    {/* Compact Visual Canvas Thumbnail dengan explicit height dan aspect-ratio */}
                    <div
                      onClick={() => openEditorForFrame(f.id)}
                      className="relative w-full h-36 sm:h-40 bg-zinc-100 flex items-center justify-center p-2.5 cursor-pointer group/thumb overflow-hidden select-none"
                    >
                      {/* Frame Container with strict dynamic aspect ratio and explicit height */}
                      <div
                        style={{
                          aspectRatio: `${frameW} / ${frameH}`,
                          height: '100%',
                          maxHeight: '100%',
                          maxWidth: '100%'
                        }}
                        className="relative rounded-md overflow-hidden border border-zinc-200 shadow-md bg-white flex items-center justify-center transition-transform group-hover/thumb:scale-105"
                      >
                        {/* Background custom frame image with resolveApiUrl & fallback */}
                        {f.imageUrl ? (
                          <img
                            src={resolveApiUrl(f.imageUrl)}
                            alt={f.name || 'Frame'}
                            className="w-full h-full object-contain pointer-events-none z-10"
                            onError={(e) => {
                              console.warn('Frame image failed to load:', f.imageUrl);
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="w-full h-full bg-zinc-100 flex items-center justify-center pointer-events-none">
                            <span className="text-[9px] text-zinc-500 font-mono">Frame Bawaan</span>
                          </div>
                        )}

                        {/* Slot boxes rendering */}
                        <div className="absolute inset-0 pointer-events-none z-20">
                          {(f.slots || []).map((slot, sIdx) => {
                            const leftPct = (slot.x / frameW) * 100;
                            const topPct = (slot.y / frameH) * 100;
                            const widthPct = (slot.width / frameW) * 100;
                            const heightPct = (slot.height / frameH) * 100;
                            return (
                              <div
                                key={`fman-slot-${f.id || 'f'}-${slot.id !== undefined && slot.id !== null ? slot.id : sIdx}-${sIdx}`}
                                style={{
                                  left: `${leftPct}%`,
                                  top: `${topPct}%`,
                                  width: `${widthPct}%`,
                                  height: `${heightPct}%`,
                                  transform: slot.rotation ? `rotate(${slot.rotation}deg)` : undefined,
                                  borderRadius: slot.radius ? `${(slot.radius / frameW) * 100}%` : undefined,
                                }}
                                className="absolute border border-rose-400/90 bg-rose-500/25 flex items-center justify-center"
                              >
                                <span className="text-[8px] font-bold text-white bg-rose-600/90 px-1 rounded-xs shadow-xs">
                                  {sIdx + 1}
                                </span>
                              </div>
                            );
                          })}

                          {/* Text layers preview */}
                          {(f.textLayers || []).map((layer, tIdx) => {
                            const xPct = ((layer.x != null ? layer.x : frameW / 2) / frameW) * 100;
                            const yPct = ((layer.y ?? 100) / frameH) * 100;
                            const align = layer.align || 'center';
                            const tx = align === 'center' ? '-50%' : align === 'right' ? '-100%' : '0%';
                            const rawText = layer.fallbackText || layer.label || 'Teks';
                            const displayText =
                              layer.textOrientation === 'upright' && (layer.textStyle || 'normal') === 'normal'
                                ? rawText.split('').join('\n')
                                : rawText;
                            return (
                              <div
                                key={`fman-txt-${f.id || 'f'}-${layer.id || tIdx}`}
                                style={{
                                  left: `${xPct}%`,
                                  top: `${yPct}%`,
                                  width: layer.maxWidth ? `${(layer.maxWidth / frameW) * 100}%` : 'max-content',
                                  height: layer.boxHeight ? `${(layer.boxHeight / frameH) * 100}%` : undefined,
                                  transform: `translate(${tx}, -50%)${layer.textStyle === 'bottom-top' ? ' rotate(180deg)' : ''}${layer.rotation ? ` rotate(${layer.rotation}deg)` : ''}`,
                                  writingMode:
                                    layer.textStyle === 'top-bottom' || layer.textStyle === 'bottom-top'
                                      ? 'vertical-rl'
                                      : undefined,
                                  textOrientation: layer.textOrientation || 'mixed',
                                  color: layer.color || '#1E293B',
                                  fontFamily: layer.fontFamily || undefined,
                                  fontWeight: layer.fontWeight || 600,
                                  fontSize: `${Math.max(4, (layer.fontSize || 36) / frameH * 140)}px`,
                                  lineHeight: layer.lineHeight || 1.2,
                                  textAlign: align,
                                  textTransform: layer.textTransform || 'none',
                                }}
                                className={`absolute pointer-events-none ${
                                  layer.wrap === false ? 'whitespace-nowrap' : 'whitespace-pre-wrap break-words'
                                }`}
                              >
                                {displayText}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Status dot in thumbnail corner */}
                      <span
                        className={`absolute top-2 right-2 w-2.5 h-2.5 rounded-full border border-zinc-900 z-30 ${
                          f.enabled ? 'bg-emerald-500 shadow-xs shadow-emerald-500/50' : 'bg-zinc-600'
                        }`}
                        title={f.enabled ? 'Frame Aktif untuk Tamu' : 'Frame Nonaktif'}
                      />

                      {/* Hover Overlay CTA */}
                      <div className="absolute inset-0 bg-zinc-50 opacity-0 group-hover/thumb:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-zinc-900 font-bold text-xs pointer-events-none z-40">
                        <Sliders size={14} className="text-rose-600" />
                        <span>Klik untuk Atur Slot</span>
                      </div>
                    </div>

                    {/* Compact Details & Meta Area */}
                    <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-between">
                      <div className="space-y-2">
                        {/* Editable Name Input */}
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={f.name || ''}
                            onChange={(e) => updateFrameAtIndex(globalIndex, { name: e.target.value })}
                            placeholder="Nama Desain Frame"
                            className="w-full text-xs font-bold text-zinc-900 bg-zinc-50 hover:bg-white focus:bg-white border border-zinc-200 focus:border-rose-500 rounded-lg px-2 py-1 outline-none transition-colors"
                          />
                          <Edit3 size={12} className="text-zinc-500 shrink-0 pointer-events-none" />
                        </div>

                        {/* Badges: Paper size, Slot count, Dimensions, and Global/Event assignment */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                            <FileText size={10} className="text-zinc-500" />
                            <span>{paperBadgeLabel}</span>
                          </span>
                          <span className="font-semibold bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-md">
                            {slotCount} Slot Foto
                          </span>
                          <span className="font-mono text-zinc-500">
                            {frameW} × {frameH} px
                          </span>

                          {/* Event Assignment Badge */}
                          {isGlobal ? (
                            <span
                              className="font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-md flex items-center gap-1"
                              title="Tersedia untuk Semua Event (Global)"
                            >
                              <Globe size={10} className="text-indigo-600" />
                              <span>Global</span>
                            </span>
                          ) : (
                            <span
                              className="font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-md flex items-center gap-1"
                              title={`Ditugaskan ke ${assignedCount} Event`}
                            >
                              <Calendar size={10} className="text-amber-400" />
                              <span>{assignedCount} Event</span>
                            </span>
                          )}
                        </div>

                        {/* Penugasan Event / Global Event toggle */}
                        <div className="pt-2 border-t border-zinc-200 space-y-2 text-[11px]">
                          <div className="flex items-center justify-between">
                            <label className="font-medium text-zinc-700 flex items-center gap-1.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={isGlobal}
                                onChange={(e) => {
                                  const nextGlobal = e.target.checked;
                                  updateFrameAtIndex(globalIndex, {
                                    isGlobal: nextGlobal,
                                    assignedEventIds: Array.isArray(f.assignedEventIds) ? f.assignedEventIds : []
                                  });
                                }}
                                className="w-3.5 h-3.5 accent-rose-500 cursor-pointer rounded"
                              />
                              <span>Tersedia untuk Semua Event (Global)</span>
                            </label>
                            {isGlobal && (
                              <span className="text-[10px] font-semibold text-indigo-400 flex items-center gap-1 shrink-0">
                                <Globe size={11} />
                                <span>Semua Event</span>
                              </span>
                            )}
                          </div>

                          {/* When not global: show event checklist */}
                          {!isGlobal && (
                            <div className="bg-zinc-100 p-2.5 rounded-xl border border-zinc-200/70 space-y-1.5">
                              <div className="flex items-center justify-between text-[10px] font-semibold text-zinc-500">
                                <span className="flex items-center gap-1">
                                  <Calendar size={11} className="text-amber-400" />
                                  <span>Penugasan Event:</span>
                                </span>
                                <span className="text-amber-300">
                                  {assignedCount} dipilih
                                </span>
                              </div>

                              {availableEvents.length === 0 ? (
                                <p className="text-[10px] text-zinc-500 italic py-1">
                                  Belum ada event terdaftar. Frame tidak akan muncul di event manapun sampai event ditugaskan.
                                </p>
                              ) : (
                                <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                                  {availableEvents.map((ev) => {
                                    const isAssigned = (f.assignedEventIds || []).includes(ev.id);
                                    return (
                                      <label
                                        key={ev.id}
                                        className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-zinc-100 cursor-pointer text-zinc-700 hover:text-zinc-900 transition-colors"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={isAssigned}
                                          onChange={(e) => {
                                            const currentAssigned = Array.isArray(f.assignedEventIds)
                                              ? f.assignedEventIds
                                              : [];
                                            const nextAssigned = e.target.checked
                                              ? [...currentAssigned, ev.id]
                                              : currentAssigned.filter((id) => id !== ev.id);
                                            updateFrameAtIndex(globalIndex, { assignedEventIds: nextAssigned });
                                          }}
                                          className="w-3.5 h-3.5 accent-rose-500 rounded cursor-pointer"
                                        />
                                        <span className="truncate text-[11px]">{ev.name || ev.id}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Toggle: Aktif untuk Tamu */}
                      <div className="pt-2 border-t border-zinc-200 flex items-center justify-between text-[11px]">
                        <label className="font-medium text-zinc-700 flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(f.enabled)}
                            onChange={(e) => updateFrameAtIndex(globalIndex, { enabled: e.target.checked })}
                            className="w-3.5 h-3.5 accent-rose-500 cursor-pointer rounded"
                          />
                          <span>{f.enabled ? 'Aktif untuk Tamu' : 'Nonaktif (Disembunyikan)'}</span>
                        </label>
                        {f.enabled && (
                          <span className="text-[10px] font-semibold text-emerald-600 flex items-center gap-1">
                            <CheckCircle2 size={12} />
                            <span>Aktif</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Compact Action Buttons */}
                    <div className="p-2 bg-white/70 border-t border-zinc-200 flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditorForFrame(f.id)}
                        className="flex-1 py-1.5 px-2 bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-600 hover:to-pink-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-98"
                      >
                        <Sliders size={13} />
                        <span>Atur Slot Foto</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDuplicateFrame(globalIndex)}
                        title="Duplikat Frame"
                        className="p-1.5 text-zinc-700 hover:text-zinc-900 bg-zinc-100 hover:bg-zinc-200 border border-zinc-200 rounded-lg transition-colors cursor-pointer shadow-xs"
                      >
                        <Copy size={13} />
                      </button>

                      {rawFrames.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmFrame(f)}
                          title="Hapus Frame"
                          className="p-1.5 text-rose-600 hover:text-rose-700 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded-lg transition-colors cursor-pointer shadow-xs"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>

        {/* FOOTER: Identik dengan tema gelap SessionManagerModal */}
        <div className="px-5 py-3.5 border-t border-zinc-200 bg-zinc-50 flex items-center justify-between text-xs text-zinc-500 shrink-0">
          <div>
            Perubahan nama, status aktif, dan penugasan event frame tersimpan secara otomatis.
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 hover:text-zinc-900 border border-zinc-200 rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
          >
            Selesai
          </button>
        </div>
      </motion.div>

      {/* Precision Frame Editor Modal Integration */}
      <PrecisionFrameEditorModal
        isOpen={isPrecisionModalOpen}
        onClose={() => setIsPrecisionModalOpen(false)}
        customFrame={currentEditingFrame}
        onUpdateFrame={(patch) => {
          updateFrameAtIndex(safeFrameIndex, patch);
        }}
        frameName={currentEditingFrame?.name || `Frame #${safeFrameIndex + 1}`}
        config={config}
        events={availableEvents}
      />

      {/* Delete Confirmation Modal (Dark Theme) */}
      <AnimatePresence>
        {deleteConfirmFrame && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-sm bg-white rounded-2xl p-5 shadow-2xl border border-zinc-200 text-center space-y-4 text-white"
            >
              <div className="w-12 h-12 rounded-full bg-rose-500/20 text-rose-600 border border-rose-500/30 flex items-center justify-center mx-auto">
                <Trash2 size={22} />
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-base text-white">Hapus Desain Frame?</h3>
                <p className="text-xs text-zinc-500">
                  Frame <strong className="text-zinc-800">"{deleteConfirmFrame.name}"</strong> akan dihapus dari sistem beserta file gambarnya.
                </p>
              </div>
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmFrame(null)}
                  className="flex-1 py-2 rounded-xl text-xs font-semibold text-zinc-700 bg-zinc-100 hover:bg-zinc-200 border border-zinc-200 transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="flex-1 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors cursor-pointer shadow-xs"
                >
                  Ya, Hapus
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
