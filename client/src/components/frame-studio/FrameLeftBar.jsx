import React from 'react';
import {
  Image as ImageIcon,
  Plus,
  Type,
  Layers,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  Sparkles,
} from 'lucide-react';
import { resolvePhotoboothDynamicText } from '../../constants/framePresets.js';

export function FrameLeftBar({
  customFrame,
  activeSlots,
  localTextLayers,
  activeSelectionType,
  safeSelectedIdx,
  selectedTextLayerId,
  slotPhotoIndices,
  previewData,
  onSelectFrame,
  onSelectSlot,
  onSelectTextLayer,
  onAddSlot,
  onRemoveSlot,
  onAddMirrorSlot,
  onReorderSlots,
  onAddTextLayer,
  onRemoveTextLayer,
  onDuplicateTextLayer,
  onReorderTextLayers,
  className = '',
}) {
  return (
    <aside className={`bg-white lg:border-r border-zinc-200 flex flex-col shrink-0 text-zinc-900 overflow-hidden ${className || 'w-full lg:w-64'}`}>
      <div className="px-3 py-2.5 border-b border-zinc-200 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-bold text-zinc-800">
          <Layers size={14} className="text-rose-600" />
          <span>Layer & Komponen</span>
        </div>
        <span className="text-[10px] font-mono text-zinc-500">
          {activeSlots.length} slot · {localTextLayers.length} teks
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        {/* Frame Base Layer */}
        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 px-1">
            Kanvas & Artwork
          </p>
          <button
            type="button"
            onClick={onSelectFrame}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
              activeSelectionType === 'frame'
                ? 'bg-rose-500/15 border-rose-400 text-zinc-900'
                : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <ImageIcon size={14} className="text-rose-600 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">Artwork Frame</div>
              <div className="text-[10px] text-zinc-500 truncate">
                {customFrame?.imageUrl
                  ? customFrame.layerMode === 'background'
                    ? 'Mode: Background'
                    : 'Mode: Overlay'
                  : 'Belum ada gambar'}
              </div>
            </div>
          </button>
        </div>

        {/* Dynamic Text Layers */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Text Layer ({localTextLayers.length})
            </p>
            <button
              type="button"
              onClick={onAddTextLayer}
              className="px-1.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-700 text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
              title="Tambah Text Layer"
            >
              <Plus size={11} />
              <span>Teks</span>
            </button>
          </div>

          {localTextLayers.length === 0 ? (
            <div className="px-2.5 py-3 rounded-lg border border-dashed border-zinc-200 text-center text-[11px] text-zinc-500">
              Belum ada text layer. Klik <strong className="text-rose-600">+ Teks</strong> untuk mengambil data dari konfigurasi.
            </div>
          ) : (
            <div className="space-y-1">
              {localTextLayers.map((layer, idx) => {
                const isSelected = activeSelectionType === 'text' && selectedTextLayerId === layer.id;
                const resolved = resolvePhotoboothDynamicText(layer, previewData);
                return (
                  <div
                    key={layer.id}
                    onClick={() => onSelectTextLayer(layer.id)}
                    className={`group flex items-center gap-2 px-2 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-amber-500/15 border-amber-400 text-zinc-900'
                        : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    <Type size={13} className={isSelected ? 'text-amber-600 shrink-0' : 'text-zinc-500 shrink-0'} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold truncate">
                        {resolved || layer.label || 'Text Layer'}
                      </div>
                      <div className="text-[9px] text-zinc-500 truncate font-mono">
                        {layer.field} · {layer.fontSize}px
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onReorderTextLayers(idx, idx - 1);
                          }}
                          className="p-0.5 hover:bg-zinc-200 rounded text-zinc-500 hover:text-zinc-900 cursor-pointer"
                          title="Naikkan"
                        >
                          <ArrowUp size={11} />
                        </button>
                      )}
                      {idx < localTextLayers.length - 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onReorderTextLayers(idx, idx + 1);
                          }}
                          className="p-0.5 hover:bg-zinc-200 rounded text-zinc-500 hover:text-zinc-900 cursor-pointer"
                          title="Turunkan"
                        >
                          <ArrowDown size={11} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDuplicateTextLayer(layer.id);
                        }}
                        className="p-0.5 hover:bg-zinc-200 rounded text-zinc-500 hover:text-zinc-900 cursor-pointer"
                        title="Duplikat"
                      >
                        <Copy size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveTextLayer(layer.id);
                        }}
                        className="p-0.5 hover:bg-rose-500/20 rounded text-zinc-500 hover:text-rose-600 cursor-pointer"
                        title="Hapus"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Photo Slot Layers */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Slot Foto ({activeSlots.length})
            </p>
            <button
              type="button"
              onClick={onAddSlot}
              className="px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-700 text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
              title="Tambah Slot Foto"
            >
              <Plus size={11} />
              <span>Slot</span>
            </button>
          </div>

          <div className="space-y-1">
            {activeSlots.map((slot, idx) => {
              const isSelected = activeSelectionType === 'slot' && safeSelectedIdx === idx;
              const isMirror = slot.mirrorFromSlot !== null && slot.mirrorFromSlot !== undefined;
              const poseNum = (slotPhotoIndices[idx] ?? idx) + 1;
              return (
                <div
                  key={slot.id || idx}
                  onClick={() => onSelectSlot(idx)}
                  className={`group flex items-center gap-2 px-2 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-rose-500/15 border-rose-400 text-zinc-900'
                      : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  <div className={`w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center shrink-0 font-mono ${
                    isMirror
                      ? 'bg-amber-500/20 text-amber-700 border border-amber-500/30'
                      : 'bg-rose-500/20 text-rose-700 border border-rose-500/30'
                  }`}>
                    {idx + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold truncate flex items-center gap-1">
                      <span>Slot #{idx + 1}</span>
                      {isMirror && <Sparkles size={10} className="text-amber-600" />}
                    </div>
                    <div className="text-[9px] text-zinc-500 font-mono truncate">
                      Pose {poseNum} · {slot.width}×{slot.height}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onReorderSlots(idx, idx - 1);
                        }}
                        className="p-0.5 hover:bg-zinc-200 rounded text-zinc-500 hover:text-zinc-900 cursor-pointer"
                        title="Naikkan"
                      >
                        <ArrowUp size={11} />
                      </button>
                    )}
                    {idx < activeSlots.length - 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onReorderSlots(idx, idx + 1);
                        }}
                        className="p-0.5 hover:bg-zinc-200 rounded text-zinc-500 hover:text-zinc-900 cursor-pointer"
                        title="Turunkan"
                      >
                        <ArrowDown size={11} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddMirrorSlot(idx);
                      }}
                      className="p-0.5 hover:bg-zinc-200 rounded text-zinc-500 hover:text-amber-700 cursor-pointer"
                      title="Buat Mirror Slot"
                    >
                      <Copy size={11} />
                    </button>
                    {activeSlots.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveSlot(idx);
                        }}
                        className="p-0.5 hover:bg-rose-500/20 rounded text-zinc-500 hover:text-rose-600 cursor-pointer"
                        title="Hapus Slot"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
