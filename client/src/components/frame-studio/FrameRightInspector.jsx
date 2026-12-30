import React, { useState, useRef, useEffect } from 'react';
import {
  Sliders,
  Upload,
  Copy,
  ClipboardPaste,
  Trash2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Maximize2,
  Type,
  Sparkles,
  Image as ImageIcon,
  ChevronDown,
  Check,
} from 'lucide-react';
import {
  PAPER_PRESETS,
  SLOT_PRESETS,
  PHOTOBOOTH_DYNAMIC_FIELDS,
  PHOTOBOOTH_STUDIO_FONTS,
  resolvePhotoboothDynamicText,
} from '../../constants/framePresets.js';

export function FrameRightInspector({
  customFrame,
  activeSelectionType,
  canvasW,
  canvasH,
  isLandscape,
  paperPreset,
  selectedSlot,
  safeSelectedIdx,
  activeSlots,
  clipboardSlot,
  selectedTextLayer,
  previewData,
  isUploading,
  uploadError,
  fileInputRef,
  onUploadClick,
  onFileUpload,
  onPaperSizeChange,
  onOrientationChange,
  onApplySlotPreset,
  onUpdateFrame,
  onUpdateSelectedSlot,
  onCopySelectedSlot,
  onPasteSlot,
  onApplySizeToAllSlots,
  onApplyStyleToAllSlots,
  onSetSlotMirrorSource,
  onRemoveSlot,
  onUpdateTextLayer,
  onDuplicateTextLayer,
  onRemoveTextLayer,
  className = '',
}) {
  const [isPaperOpen, setIsPaperOpen] = useState(false);
  const paperDropdownRef = useRef(null);

  useEffect(() => {
    if (!isPaperOpen) return;
    const onOutsideClick = (e) => {
      if (paperDropdownRef.current && !paperDropdownRef.current.contains(e.target)) {
        setIsPaperOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setIsPaperOpen(false);
    };
    document.addEventListener('mousedown', onOutsideClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutsideClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [isPaperOpen]);

  const currentPaperId = customFrame?.paperSize || '4R';
  const currentPaperOption = Object.values(PAPER_PRESETS).find((p) => p.id === currentPaperId) || Object.values(PAPER_PRESETS)[0];

  return (
    <aside className={`bg-white lg:border-l border-zinc-200 flex flex-col shrink-0 text-zinc-900 overflow-hidden ${className || 'w-full lg:w-80'}`}>
      <div className="px-4 py-2.5 border-b border-zinc-200 flex items-center gap-2 text-xs font-bold text-zinc-800">
        {activeSelectionType === 'text' ? (
          <>
            <Type size={14} className="text-amber-600" />
            <span>Inspektor Text Layer</span>
          </>
        ) : activeSelectionType === 'slot' ? (
          <>
            <Sliders size={14} className="text-emerald-600" />
            <span>Inspektor Slot #{safeSelectedIdx + 1}</span>
          </>
        ) : (
          <>
            <ImageIcon size={14} className="text-rose-600" />
            <span>Inspektor Frame & Kanvas</span>
          </>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={onFileUpload}
          className="hidden"
        />

        {/* === FRAME INSPECTOR === */}
        {activeSelectionType === 'frame' && (
          <>
            <div className="space-y-2">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Ukuran Kertas & Rasio
              </label>
              <div ref={paperDropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsPaperOpen((o) => !o)}
                  aria-haspopup="listbox"
                  aria-expanded={isPaperOpen}
                  className={`w-full px-3 py-2 rounded-lg bg-zinc-50 hover:bg-zinc-100 border text-zinc-900 text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors focus:outline-none ${
                    isPaperOpen
                      ? 'border-rose-400 ring-2 ring-rose-500/20 bg-white'
                      : 'border-zinc-200'
                  }`}
                >
                  <span className="truncate">{currentPaperOption?.name}</span>
                  <ChevronDown
                    size={14}
                    className={`text-zinc-400 shrink-0 transition-transform ${isPaperOpen ? 'rotate-180 text-rose-500' : ''}`}
                  />
                </button>

                {isPaperOpen && (
                  <div
                    role="listbox"
                    className="absolute z-50 left-0 right-0 mt-1.5 bg-white border border-zinc-200 rounded-xl shadow-lg p-1 space-y-0.5 max-h-60 overflow-y-auto custom-scrollbar"
                  >
                    {Object.values(PAPER_PRESETS).map((p) => {
                      const isSelected = p.id === currentPaperId;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            onPaperSizeChange(p.id);
                            setIsPaperOpen(false);
                          }}
                          className={`w-full px-2.5 py-2 rounded-lg text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-rose-50 text-rose-700 font-semibold'
                              : 'text-zinc-700 hover:bg-zinc-100 font-medium'
                          }`}
                        >
                          <span className="truncate">{p.name}</span>
                          {isSelected && <Check size={13} className="text-rose-600 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {paperPreset.hasOrientation && (
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onOrientationChange('portrait')}
                    className={`py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                      !isLandscape
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-zinc-100 border-zinc-200 text-zinc-700 hover:bg-zinc-200'
                    }`}
                  >
                    Portrait
                  </button>
                  <button
                    type="button"
                    onClick={() => onOrientationChange('landscape')}
                    className={`py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                      isLandscape
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-zinc-100 border-zinc-200 text-zinc-700 hover:bg-zinc-200'
                    }`}
                  >
                    Landscape
                  </button>
                </div>
              )}

              <div className="text-[10px] font-mono text-zinc-500 pt-0.5">
                Dimensi kanvas: <span className="text-zinc-800">{canvasW} × {canvasH} px</span>
              </div>
            </div>

            <div className="space-y-2 border-t border-zinc-200 pt-3">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Artwork Frame (PNG / JPG / WebP)
              </label>
              <button
                type="button"
                onClick={onUploadClick}
                disabled={isUploading}
                className="w-full p-3 rounded-xl border-2 border-dashed border-zinc-300 hover:border-rose-400 bg-zinc-50 hover:bg-rose-50/40 text-left cursor-pointer transition-colors disabled:opacity-50"
              >
                {customFrame?.imageUrl ? (
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-lg bg-white border border-zinc-200 overflow-hidden shrink-0 flex items-center justify-center">
                      <img
                        src={customFrame.imageUrl}
                        alt="Artwork frame"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-zinc-800 truncate">
                        {isUploading ? 'Mengunggah...' : 'Gambar frame terpasang'}
                      </div>
                      <div className="text-[10px] text-zinc-500 mt-0.5">
                        Klik untuk ganti · PNG / JPG / WebP
                      </div>
                    </div>
                    <div className="w-7 h-7 rounded-lg bg-white border border-zinc-200 flex items-center justify-center text-rose-600 shrink-0">
                      <Upload size={13} />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center text-center py-2 gap-1.5">
                    <div className="w-9 h-9 rounded-full bg-white border border-zinc-200 flex items-center justify-center text-rose-600">
                      <Upload size={15} />
                    </div>
                    <div className="text-xs font-semibold text-zinc-800">
                      {isUploading ? 'Mengunggah...' : 'Klik untuk upload gambar frame'}
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      Mendukung PNG transparan, JPG, atau WebP
                    </div>
                  </div>
                )}
              </button>
              {uploadError && (
                <p className="text-[10px] text-rose-600">{uploadError}</p>
              )}

              {customFrame?.imageUrl && (
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onUpdateFrame({ layerMode: 'overlay' })}
                    className={`py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      customFrame.layerMode !== 'background'
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-zinc-100 border-zinc-200 text-zinc-700'
                    }`}
                  >
                    Overlay (Di Atas)
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateFrame({ layerMode: 'background' })}
                    className={`py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      customFrame.layerMode === 'background'
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-zinc-100 border-zinc-200 text-zinc-700'
                    }`}
                  >
                    Background
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-zinc-200 pt-3">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Template Preset Slot Cepat
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {Object.entries(SLOT_PRESETS).map(([count, preset]) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => onApplySlotPreset(Number(count))}
                    className="px-2 py-2 rounded-lg bg-zinc-100 hover:bg-zinc-200 border border-zinc-200 text-left cursor-pointer transition-colors"
                  >
                    <div className="text-[11px] font-bold text-zinc-900">{count} Foto</div>
                    <div className="text-[9px] text-zinc-500 truncate">{preset.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-zinc-200 pt-3">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Sumber Data Dinamis (Config Photobooth)
              </label>
              <div className="rounded-lg bg-zinc-50 border border-zinc-200 p-2.5 space-y-1.5 text-[10px]">
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Judul:</span>
                  <span className="text-zinc-800 truncate font-medium">{previewData?.title || '—'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Pasangan:</span>
                  <span className="text-zinc-800 truncate font-medium">{previewData?.coupleNames || '—'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Tanggal:</span>
                  <span className="text-zinc-800 truncate font-medium">{previewData?.eventDate || '—'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Lokasi:</span>
                  <span className="text-zinc-800 truncate font-medium">{previewData?.venue || '—'}</span>
                </div>
              </div>
            </div>
          </>
        )}

        {/* === SLOT INSPECTOR === */}
        {activeSelectionType === 'slot' && selectedSlot && (
          <>
            <div className="space-y-1 pb-2 border-b border-zinc-200">
              <div className="flex items-center justify-between text-[10px] font-medium text-zinc-500">
                <span>Rotasi Slot (°)</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={-180}
                  max={180}
                  value={selectedSlot.rotation || 0}
                  onChange={(e) => onUpdateSelectedSlot('rotation', Number(e.target.value))}
                  className="flex-1 accent-rose-500 cursor-pointer"
                />
                <input
                  type="number"
                  min={-180}
                  max={180}
                  value={selectedSlot.rotation || 0}
                  onChange={(e) => onUpdateSelectedSlot('rotation', Number(e.target.value) || 0)}
                  className="w-16 px-2 py-1 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs text-center"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Posisi X', field: 'x' },
                { label: 'Posisi Y', field: 'y' },
                { label: 'Lebar (W)', field: 'width' },
                { label: 'Tinggi (H)', field: 'height' },
              ].map(({ label, field }) => (
                <div key={field} className="space-y-1">
                  <label className="text-[10px] font-medium text-zinc-500">{label}</label>
                  <input
                    type="number"
                    value={Math.round(selectedSlot[field] ?? 0)}
                    onChange={(e) => onUpdateSelectedSlot(field, e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-zinc-200 pt-3">
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-zinc-500">Radius Sudut</label>
                <input
                  type="number"
                  min={0}
                  value={selectedSlot.radius ?? 0}
                  onChange={(e) => onUpdateSelectedSlot('radius', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-zinc-500">Tebal Garis</label>
                <input
                  type="number"
                  min={0}
                  value={selectedSlot.borderWidth ?? 0}
                  onChange={(e) => onUpdateSelectedSlot('borderWidth', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-medium text-zinc-500">Warna Garis Slot</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={selectedSlot.borderColor || '#FFFFFF'}
                  onChange={(e) => onUpdateSelectedSlot('borderColor', e.target.value)}
                  className="w-9 h-8 rounded border border-zinc-200 bg-zinc-100 cursor-pointer"
                />
                <input
                  type="text"
                  value={selectedSlot.borderColor || '#FFFFFF'}
                  onChange={(e) => onUpdateSelectedSlot('borderColor', e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5 border-t border-zinc-200 pt-3">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1">
                <Sparkles size={11} className="text-amber-600" />
                <span>Mirror Sumber Foto</span>
              </label>
              <select
                value={
                  selectedSlot.mirrorFromSlot !== null && selectedSlot.mirrorFromSlot !== undefined
                    ? String(selectedSlot.mirrorFromSlot)
                    : ''
                }
                onChange={(e) =>
                  onSetSlotMirrorSource(
                    safeSelectedIdx,
                    e.target.value === '' ? null : Number(e.target.value)
                  )
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 text-xs"
              >
                <option value="">Foto Unik (Pose Baru)</option>
                {activeSlots.map((_, idx) =>
                  idx === safeSelectedIdx ? null : (
                    <option key={idx} value={String(idx)}>
                      Mirror dari Slot #{idx + 1}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="space-y-1.5 border-t border-zinc-200 pt-3">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Aksi Cepat & Massal
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onCopySelectedSlot}
                  className="py-1.5 px-2 rounded-lg bg-zinc-100 hover:bg-zinc-200 border border-zinc-200 text-zinc-800 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Copy size={12} />
                  <span>Salin</span>
                </button>
                <button
                  type="button"
                  onClick={onPasteSlot}
                  disabled={!clipboardSlot}
                  className="py-1.5 px-2 rounded-lg bg-zinc-100 hover:bg-zinc-200 disabled:opacity-40 border border-zinc-200 text-zinc-800 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <ClipboardPaste size={12} />
                  <span>Tempel</span>
                </button>
              </div>
              <button
                type="button"
                onClick={onApplySizeToAllSlots}
                className="w-full py-1.5 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Maximize2 size={12} />
                <span>Samakan Ukuran ke Semua Slot</span>
              </button>
              <button
                type="button"
                onClick={onApplyStyleToAllSlots}
                className="w-full py-1.5 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-700 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sliders size={12} />
                <span>Samakan Garis & Radius ke Semua</span>
              </button>
              {activeSlots.length > 1 && (
                <button
                  type="button"
                  onClick={() => onRemoveSlot(safeSelectedIdx)}
                  className="w-full py-1.5 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 size={12} />
                  <span>Hapus Slot #{safeSelectedIdx + 1}</span>
                </button>
              )}
            </div>
          </>
        )}

        {/* === TEXT LAYER INSPECTOR === */}
        {activeSelectionType === 'text' && selectedTextLayer && (
          <>
            <div className="space-y-1.5">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Sumber Data (Konfigurasi Photobooth)
              </label>
              <select
                value={selectedTextLayer.field}
                onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { field: e.target.value })}
                className="w-full px-2.5 py-2 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 text-xs"
              >
                {PHOTOBOOTH_DYNAMIC_FIELDS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
              <div className="text-[10px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2 py-1 truncate">
                Preview: {resolvePhotoboothDynamicText(selectedTextLayer, previewData) || '—'}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-medium text-zinc-500">
                {selectedTextLayer.field === 'customText' ? 'Isi Teks Kustom' : 'Teks Cadangan (Fallback)'}
              </label>
              <input
                type="text"
                value={selectedTextLayer.fallbackText || ''}
                onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { fallbackText: e.target.value })}
                placeholder="Kosongkan untuk pakai data konfigurasi"
                className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 text-xs"
              />
            </div>

            <div className="space-y-1 border-t border-zinc-200 pt-3">
              <label className="text-[10px] font-medium text-zinc-500">Font Family</label>
              <select
                value={selectedTextLayer.fontFamily}
                onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { fontFamily: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 text-xs"
              >
                {PHOTOBOOTH_STUDIO_FONTS.map((font) => (
                  <option key={font.value} value={font.value}>
                    {font.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-zinc-500">Ukuran (px)</label>
                <input
                  type="number"
                  min={8}
                  max={300}
                  value={selectedTextLayer.fontSize ?? 36}
                  onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { fontSize: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-zinc-500">Letter Spacing</label>
                <input
                  type="number"
                  min={-5}
                  max={40}
                  value={selectedTextLayer.letterSpacing ?? 0}
                  onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { letterSpacing: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-zinc-500">Ketebalan</label>
                <select
                  value={String(selectedTextLayer.fontWeight ?? 600)}
                  onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { fontWeight: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 text-xs"
                >
                  <option value="300">Light (300)</option>
                  <option value="400">Regular (400)</option>
                  <option value="500">Medium (500)</option>
                  <option value="600">SemiBold (600)</option>
                  <option value="700">Bold (700)</option>
                  <option value="800">ExtraBold (800)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-zinc-500">Transformasi</label>
                <select
                  value={selectedTextLayer.textTransform || 'none'}
                  onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { textTransform: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 text-xs"
                >
                  <option value="none">Normal</option>
                  <option value="uppercase">UPPERCASE</option>
                  <option value="capitalize">Capitalize</option>
                </select>
              </div>
            </div>

            <div className="space-y-2 border-t border-zinc-200 pt-3">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Box, Wrap &amp; Gaya Teks
              </label>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <div className="h-5 flex items-center justify-between">
                    <label className="text-[10px] font-medium text-zinc-500">Lebar Box (px)</label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateTextLayer(selectedTextLayer.id, {
                          lockWidthResize: selectedTextLayer.lockWidthResize === false ? true : false,
                        })
                      }
                      className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                        selectedTextLayer.lockWidthResize !== false
                          ? 'bg-rose-50 border-rose-200 text-rose-700'
                          : 'bg-zinc-100 border-zinc-200 text-zinc-500'
                      }`}
                      title={
                        selectedTextLayer.lockWidthResize !== false
                          ? 'Terkunci: kiri & kanan ikut melebar/menyempit simetris'
                          : 'Bebas: sisi kiri & kanan bisa di-resize masing-masing'
                      }
                    >
                      {selectedTextLayer.lockWidthResize !== false ? 'Simetris' : 'Bebas'}
                    </button>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={canvasW}
                    placeholder="Auto"
                    value={selectedTextLayer.maxWidth ?? ''}
                    onChange={(e) =>
                      onUpdateTextLayer(selectedTextLayer.id, {
                        maxWidth: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <div className="h-5 flex items-center">
                    <label className="text-[10px] font-medium text-zinc-500">Tinggi Box (px)</label>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={canvasH}
                    placeholder="Auto"
                    value={selectedTextLayer.boxHeight ?? ''}
                    onChange={(e) =>
                      onUpdateTextLayer(selectedTextLayer.id, {
                        boxHeight: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[10px] font-medium text-zinc-500">Line Height</label>
                  <input
                    type="number"
                    min={0.6}
                    max={4}
                    step={0.1}
                    value={selectedTextLayer.lineHeight ?? 1.2}
                    onChange={(e) =>
                      onUpdateTextLayer(selectedTextLayer.id, {
                        lineHeight: Number(e.target.value) || 1.2,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-medium text-zinc-500">Wrap Teks</label>
                  <div className="grid grid-cols-2 gap-1">
                    {[
                      { id: true, label: 'Wrap' },
                      { id: false, label: '1 Baris' },
                    ].map((opt) => {
                      const active = (selectedTextLayer.wrap !== false) === opt.id;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => onUpdateTextLayer(selectedTextLayer.id, { wrap: opt.id })}
                          className={`py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                            active
                              ? 'bg-rose-600 border-rose-500 text-white'
                              : 'bg-zinc-100 border-zinc-200 text-zinc-700 hover:bg-zinc-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-medium text-zinc-500">Style / Arah Teks</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { id: 'normal', label: 'Normal' },
                    { id: 'top-bottom', label: 'Top → Bottom' },
                    { id: 'bottom-top', label: 'Bottom → Top' },
                    { id: 'circle', label: 'Circle' },
                  ].map((opt) => {
                    const active = (selectedTextLayer.textStyle || 'normal') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateTextLayer(selectedTextLayer.id, { textStyle: opt.id })}
                        className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                          active
                            ? 'bg-rose-600 border-rose-500 text-white'
                            : 'bg-zinc-100 border-zinc-200 text-zinc-700 hover:bg-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[10px] font-medium text-zinc-500">Vertical Align</label>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { id: 'top', label: 'Atas' },
                      { id: 'middle', label: 'Tengah' },
                      { id: 'bottom', label: 'Bawah' },
                    ].map((opt) => {
                      const active = (selectedTextLayer.verticalAlign || 'middle') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateTextLayer(selectedTextLayer.id, { verticalAlign: opt.id })}
                          className={`py-1.5 rounded-lg border text-[10px] font-semibold cursor-pointer transition-colors ${
                            active
                              ? 'bg-rose-600 border-rose-500 text-white'
                              : 'bg-zinc-100 border-zinc-200 text-zinc-700 hover:bg-zinc-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-medium text-zinc-500">Arah Huruf</label>
                  <div className="grid grid-cols-2 gap-1">
                    {[
                      { id: 'mixed', label: 'Miring' },
                      { id: 'upright', label: 'Tegak' },
                    ].map((opt) => {
                      const active = (selectedTextLayer.textOrientation || 'mixed') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateTextLayer(selectedTextLayer.id, { textOrientation: opt.id })}
                          className={`py-1.5 rounded-lg border text-[10px] font-semibold cursor-pointer transition-colors ${
                            active
                              ? 'bg-rose-600 border-rose-500 text-white'
                              : 'bg-zinc-100 border-zinc-200 text-zinc-700 hover:bg-zinc-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-zinc-500">Rotasi (°)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={selectedTextLayer.rotation || 0}
                    onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { rotation: Number(e.target.value) })}
                    className="flex-1 accent-rose-500 cursor-pointer"
                  />
                  <input
                    type="number"
                    min={-180}
                    max={180}
                    value={selectedTextLayer.rotation || 0}
                    onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { rotation: Number(e.target.value) || 0 })}
                    className="w-16 px-2 py-1 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs text-center"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-medium text-zinc-500">Warna Teks</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={selectedTextLayer.color || '#1E293B'}
                  onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { color: e.target.value })}
                  className="w-9 h-8 rounded border border-zinc-200 bg-zinc-100 cursor-pointer"
                />
                <input
                  type="text"
                  value={selectedTextLayer.color || '#1E293B'}
                  onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { color: e.target.value })}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-medium text-zinc-500">Perataan (Alignment)</label>
              <div className="grid grid-cols-3 gap-1">
                {[
                  { value: 'left', icon: AlignLeft },
                  { value: 'center', icon: AlignCenter },
                  { value: 'right', icon: AlignRight },
                ].map(({ value, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => onUpdateTextLayer(selectedTextLayer.id, { align: value })}
                    className={`py-1.5 rounded-lg border flex items-center justify-center cursor-pointer ${
                      (selectedTextLayer.align || 'center') === value
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-zinc-100 border-zinc-200 text-zinc-500 hover:bg-zinc-200'
                    }`}
                  >
                    <Icon size={14} />
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-zinc-200 pt-3">
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-zinc-500">Posisi X</label>
                <input
                  type="number"
                  value={Math.round(selectedTextLayer.x ?? canvasW / 2)}
                  onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { x: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-zinc-500">Posisi Y</label>
                <input
                  type="number"
                  value={Math.round(selectedTextLayer.y ?? 100)}
                  onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { y: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 border-t border-zinc-200 pt-3">
              <button
                type="button"
                onClick={() => onDuplicateTextLayer(selectedTextLayer.id)}
                className="py-1.5 px-2 rounded-lg bg-zinc-100 hover:bg-zinc-200 border border-zinc-200 text-zinc-800 flex items-center justify-center gap-1 cursor-pointer"
              >
                <Copy size={12} />
                <span>Duplikat</span>
              </button>
              <button
                type="button"
                onClick={() => onRemoveTextLayer(selectedTextLayer.id)}
                className="py-1.5 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 flex items-center justify-center gap-1 cursor-pointer"
              >
                <Trash2 size={12} />
                <span>Hapus</span>
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
