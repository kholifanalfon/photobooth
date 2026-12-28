import React from 'react';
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
              <select
                value={customFrame?.paperSize || '4R'}
                onChange={(e) => onPaperSizeChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-900 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
              >
                {Object.values(PAPER_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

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
                className="w-full py-2.5 px-3 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-700 font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
              >
                <Upload size={14} />
                <span>{isUploading ? 'Mengunggah...' : customFrame?.imageUrl ? 'Ganti Gambar Frame' : 'Upload Gambar Frame'}</span>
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
              <div className="text-[10px] text-amber-800 bg-amber-500/10 border border-amber-500/20 rounded-md px-2 py-1 truncate">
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
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-700'
                        : 'bg-zinc-100 border-zinc-200 text-zinc-500'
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
