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
    <div className="h-14 sm:h-16 bg-white border-b border-zinc-200 px-2.5 sm:px-6 flex items-center justify-between shrink-0 text-zinc-900 gap-2 sm:gap-3 z-50">
      <div className="hidden lg:flex items-center gap-3 min-w-0 shrink">
        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-700 shrink-0 shadow-xs">
          <Maximize2 size={16} />
        </div>
        <div className="min-w-0 flex flex-col justify-center">
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <h2 className="text-xs sm:text-sm font-bold text-white tracking-tight truncate">
              Frame Studio — Editor Presisi
            </h2>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0 whitespace-nowrap font-mono tabular-nums">
              {paperPreset.label} {paperPreset.hasOrientation ? (isLandscape ? 'Landscape' : 'Portrait') : 'Kotak'} ({canvasW} × {canvasH} px)
            </span>
            {isMirrorModeActive && (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-rose-500/15 text-rose-700 border border-rose-500/30 shrink-0 flex items-center gap-1 font-mono tabular-nums">
                <Sparkles size={10} className="text-rose-600" />
                <span>Mirror ({uniquePhotoCount} Pose)</span>
              </span>
            )}
          </div>
          {frameName && (
            <p className="text-[11px] font-normal text-zinc-500 truncate max-w-[280px] sm:max-w-[420px] md:max-w-[600px] mt-0.5 leading-none" title={frameName}>
              {frameName}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between lg:justify-end gap-1.5 sm:gap-2.5 w-full lg:w-auto">
        <div className="flex items-center bg-zinc-100 rounded-lg p-0.5 border border-zinc-200">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!historyState.canUndo}
            className="p-1.5 sm:p-2 min-w-[32px] min-h-[32px] flex items-center justify-center hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed rounded-md text-zinc-700 hover:text-zinc-900 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
            title="Undo (Ctrl + Z)"
            aria-label="Batalkan aksi (Undo)"
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!historyState.canRedo}
            className="p-1.5 sm:p-2 min-w-[32px] min-h-[32px] flex items-center justify-center hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed rounded-md text-zinc-700 hover:text-zinc-900 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
            title="Redo (Ctrl + Shift + Z)"
            aria-label="Ulangi aksi (Redo)"
          >
            <Redo2 size={15} />
          </button>
        </div>

        <div className="flex items-center bg-zinc-100 rounded-lg p-0.5 border border-zinc-200">
          <button
            type="button"
            onClick={() => setZoomLevel((z) => Math.max(MIN_ZOOM, z - 25))}
            disabled={zoomLevel <= MIN_ZOOM}
            className="p-1.5 sm:p-2 min-w-[32px] min-h-[32px] flex items-center justify-center hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed rounded-md text-zinc-700 cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
            title="Perkecil Zoom"
            aria-label="Perkecil Zoom"
          >
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            onClick={() => setZoomLevel(100)}
            className={`px-2 py-1 min-w-[50px] text-center select-none font-mono tabular-nums text-xs font-semibold rounded transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none ${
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
            className="p-1.5 sm:p-2 min-w-[32px] min-h-[32px] flex items-center justify-center hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed rounded-md text-zinc-700 cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
            title="Perbesar Zoom"
            aria-label="Perbesar Zoom"
          >
            <ZoomIn size={15} />
          </button>
        </div>

        <button
          type="button"
          onClick={handleSaveAndClose}
          className="h-9 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer transition-all shadow-xs active:scale-95 focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
        >
          <Check size={15} className="shrink-0" />
          <span className="hidden sm:inline">Simpan Perubahan</span>
          <span className="sm:hidden">Simpan</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="h-9 w-9 flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
          title="Tutup Modal"
          aria-label="Tutup Modal"
        >
          <X size={17} />
        </button>
      </div>
    </div>
  );
}
