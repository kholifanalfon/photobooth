import React from 'react';
import {
  Maximize2,
  Sparkles,
  Undo2,
  Redo2,
  ZoomOut,
  ZoomIn,
  Check,
  X,
} from 'lucide-react';

export function EditorHeaderBar({
  frameName,
  paperPreset,
  isLandscape,
  canvasW,
  canvasH,
  isMirrorModeActive,
  uniquePhotoCount,
  handleUndo,
  handleRedo,
  historyState,
  zoomLevel,
  setZoomLevel,
  MIN_ZOOM,
  MAX_ZOOM,
  handleSaveAndClose,
  onClose,
}) {
  return (
    <div className="h-12 bg-white border-b border-zinc-200 px-3 flex items-center justify-between shrink-0 text-zinc-900 gap-2 z-50">
      <div className="hidden lg:flex items-center gap-2.5 min-w-0 shrink">
        <div className="w-7 h-7 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-700 shrink-0">
          <Maximize2 size={14} />
        </div>
        <div className="min-w-0 flex flex-col justify-center">
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <h2 className="text-xs font-bold text-zinc-900 tracking-tight truncate">
              Frame Studio — Editor Presisi
            </h2>
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0 whitespace-nowrap font-mono tabular-nums">
              {paperPreset.label} {paperPreset.hasOrientation ? (isLandscape ? 'Landscape' : 'Portrait') : 'Kotak'} ({canvasW} × {canvasH} px)
            </span>
            {isMirrorModeActive && (
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-rose-500/15 text-rose-700 border border-rose-500/30 shrink-0 flex items-center gap-1 font-mono tabular-nums">
                <Sparkles size={10} className="text-rose-600" />
                <span>Mirror ({uniquePhotoCount} Pose)</span>
              </span>
            )}
          </div>
          {frameName && (
            <p className="text-[10px] font-normal text-zinc-500 truncate max-w-[280px] sm:max-w-[420px] md:max-w-[600px] mt-0.5 leading-none" title={frameName}>
              {frameName}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between lg:justify-end gap-1.5 w-full lg:w-auto">
        <div className="flex items-center h-7 bg-zinc-100 rounded-md p-0.5 border border-zinc-200">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!historyState.canUndo}
            className="h-full px-1.5 flex items-center justify-center hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed rounded text-zinc-700 hover:text-zinc-900 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
            title="Undo (Ctrl + Z)"
            aria-label="Batalkan aksi (Undo)"
          >
            <Undo2 size={13} />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!historyState.canRedo}
            className="h-full px-1.5 flex items-center justify-center hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed rounded text-zinc-700 hover:text-zinc-900 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
            title="Redo (Ctrl + Shift + Z)"
            aria-label="Ulangi aksi (Redo)"
          >
            <Redo2 size={13} />
          </button>
        </div>

        <div className="flex items-center h-7 bg-zinc-100 rounded-md p-0.5 border border-zinc-200">
          <button
            type="button"
            onClick={() => setZoomLevel((z) => Math.max(MIN_ZOOM, z - 25))}
            disabled={zoomLevel <= MIN_ZOOM}
            className="h-full px-1.5 flex items-center justify-center hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed rounded text-zinc-700 cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
            title="Perkecil Zoom"
            aria-label="Perkecil Zoom"
          >
            <ZoomOut size={13} />
          </button>
          <button
            type="button"
            onClick={() => setZoomLevel(100)}
            className={`h-full px-1.5 min-w-[40px] flex items-center justify-center select-none font-mono tabular-nums text-[11px] font-semibold rounded transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none ${
              zoomLevel === 100
                ? 'text-zinc-800 hover:bg-zinc-200'
                : 'text-rose-700 hover:bg-rose-500/20 bg-rose-500/10'
            }`}
            title="Klik untuk reset zoom ke 100%"
          >
            {zoomLevel}%
          </button>
          <button
            type="button"
            onClick={() => setZoomLevel((z) => Math.min(MAX_ZOOM, z + 25))}
            disabled={zoomLevel >= MAX_ZOOM}
            className="h-full px-1.5 flex items-center justify-center hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed rounded text-zinc-700 cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
            title="Perbesar Zoom"
            aria-label="Perbesar Zoom"
          >
            <ZoomIn size={13} />
          </button>
        </div>

        <button
          type="button"
          onClick={handleSaveAndClose}
          className="h-7 px-2.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold text-[11px] flex items-center gap-1 cursor-pointer transition-all shadow-xs active:scale-95 focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
        >
          <Check size={13} className="shrink-0" />
          <span className="hidden sm:inline">Simpan Perubahan</span>
          <span className="sm:hidden">Simpan</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="h-7 w-7 flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-md transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
          title="Tutup Modal"
          aria-label="Tutup Modal"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
