import React from 'react';
import { Grid, Eye, EyeOff, Layers } from 'lucide-react';

export function EditorToolbar({
  showGrid,
  setShowGrid,
  gridSize,
  setGridSize,
  frameImageUrl,
  showPlaceholders,
  setShowPlaceholders,
  frameOpacity,
  setFrameOpacity,
}) {
  return (
    <div className="h-12 bg-white border-b border-zinc-200 px-3 sm:px-6 flex items-center justify-between text-zinc-900 shrink-0 gap-3 z-40 text-xs">
      <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
        <div className="flex items-center bg-zinc-100 rounded-lg px-2.5 py-1 gap-1.5 focus-within:ring-2 focus-within:ring-rose-400 min-h-[30px]">
          <Grid size={13} className={showGrid ? 'text-rose-600 shrink-0' : 'text-zinc-500 shrink-0'} />
          <select
            value={showGrid ? gridSize : 'off'}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'off') {
                setShowGrid(false);
              } else {
                setShowGrid(true);
                setGridSize(val);
              }
            }}
            className="bg-transparent text-xs font-medium text-zinc-800 cursor-pointer focus:outline-none py-0.5 border-none"
            aria-label="Pilih Ukuran Grid Canvas"
          >
            <option value="off" className="bg-zinc-100 text-zinc-700">Grid: Off</option>
            <option value="standard" className="bg-zinc-100 text-zinc-800">Grid: 50px</option>
            <option value="dense" className="bg-zinc-100 text-zinc-800">Grid: 20px</option>
            <option value="thirds" className="bg-zinc-100 text-zinc-800">Grid: 3×3</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowPlaceholders(!showPlaceholders)}
          className={`px-2.5 py-1 min-h-[30px] rounded-lg border cursor-pointer transition-colors flex items-center gap-1.5 text-xs font-medium focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none ${
            showPlaceholders
              ? 'bg-rose-500/15 border-rose-500/30 text-rose-700 shadow-2xs'
              : 'bg-zinc-100 border-zinc-200 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200'
          }`}
          title="Toggle Contoh Foto Tamu"
          aria-pressed={showPlaceholders}
        >
          {showPlaceholders ? <Eye size={13} /> : <EyeOff size={13} />}
          <span>Contoh Foto</span>
        </button>
      </div>

      {frameImageUrl && (
        <div className="hidden sm:flex items-center gap-2 bg-zinc-50 border border-zinc-200 px-2.5 py-1 rounded-lg text-xs text-zinc-700 min-h-[30px]">
          <Layers size={13} className="text-rose-600 shrink-0" />
          <span className="text-[11px] font-medium text-zinc-500">Opasitas Frame:</span>
          <input
            type="range"
            min={10}
            max={100}
            value={frameOpacity}
            onChange={(e) => setFrameOpacity(Number(e.target.value))}
            className="w-20 accent-rose-500 cursor-pointer"
            aria-label="Atur Opasitas Frame Artwork"
          />
          <span className="font-mono tabular-nums text-zinc-800 min-w-[32px] text-right font-semibold text-[11px]">
            {frameOpacity}%
          </span>
        </div>
      )}
    </div>
  );
}
