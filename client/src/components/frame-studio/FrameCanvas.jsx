import React from 'react';
import {
  SAMPLE_PLACEHOLDER_PHOTOS,
  resolvePhotoboothDynamicText,
} from '../../constants/framePresets.js';
import { resolveApiUrl } from '../../utils/apiConfig.js';

export function FrameCanvas({
  canvasViewportRef,
  canvasBoxRef,
  customFrame,
  canvasW,
  canvasH,
  displayWidthPx,
  displayHeightPx,
  showGrid,
  gridSize,
  showPlaceholders,
  frameOpacity,
  activeSlots,
  localTextLayers,
  slotPhotoIndices,
  previewData,
  activeSelectionType,
  safeSelectedIdx,
  selectedTextLayerId,
  onSelectFrame,
  onSelectSlot,
  onSelectTextLayer,
  onSlotDragStart,
  onResizeStart,
  onTextDragStart,
}) {
  const frameImageUrl = customFrame?.imageUrl ? resolveApiUrl(customFrame.imageUrl) : '';
  const isOverlay = customFrame?.layerMode !== 'background';
  const scale = displayWidthPx / Math.max(1, canvasW);

  const gridStyle = (() => {
    if (!showGrid) return null;
    if (gridSize === 'thirds') {
      return {
        backgroundImage:
          'linear-gradient(to right, rgba(99,102,241,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(99,102,241,0.4) 1px, transparent 1px)',
        backgroundSize: '33.333% 33.333%',
      };
    }
    const step = (gridSize === 'dense' ? 20 : 50) * scale;
    return {
      backgroundImage:
        'linear-gradient(to right, rgba(148,163,184,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.22) 1px, transparent 1px)',
      backgroundSize: `${step}px ${step}px`,
    };
  })();

  const renderFrameArtwork = () => {
    if (!frameImageUrl) return null;
    return (
      <img
        src={frameImageUrl}
        alt="Frame Artwork"
        draggable={false}
        className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
        style={{
          opacity: frameOpacity / 100,
          zIndex: isOverlay ? 20 : 1,
        }}
      />
    );
  };

  const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const handlePos = {
    nw: '-top-1.5 -left-1.5 cursor-nwse-resize',
    n: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize',
    ne: '-top-1.5 -right-1.5 cursor-nesw-resize',
    e: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize',
    se: '-bottom-1.5 -right-1.5 cursor-nwse-resize',
    s: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize',
    sw: '-bottom-1.5 -left-1.5 cursor-nesw-resize',
    w: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize',
  };

  return (
    <div
      ref={canvasViewportRef}
      onClick={(e) => {
        if (e.target === canvasViewportRef.current) {
          onSelectFrame();
        }
      }}
      className="flex-1 bg-zinc-100 overflow-auto flex items-center justify-center p-6 sm:p-10 relative"
    >
      <div
        ref={canvasBoxRef}
        onClick={(e) => {
          if (e.target === canvasBoxRef.current) {
            onSelectFrame();
          }
        }}
        className="relative bg-white shadow-2xl shrink-0 overflow-hidden select-none"
        style={{
          width: `${displayWidthPx}px`,
          height: `${displayHeightPx}px`,
        }}
      >
        {/* Background mode artwork */}
        {!isOverlay && renderFrameArtwork()}

        {/* Photo Slots */}
        {activeSlots.map((slot, idx) => {
          const isSelected = activeSelectionType === 'slot' && safeSelectedIdx === idx;
          const poseIdx = slotPhotoIndices[idx] ?? idx;
          const placeholderSrc = SAMPLE_PLACEHOLDER_PHOTOS[poseIdx % SAMPLE_PLACEHOLDER_PHOTOS.length];
          const isMirror = slot.mirrorFromSlot !== null && slot.mirrorFromSlot !== undefined;

          return (
            <div
              key={slot.id || idx}
              onMouseDown={(e) => {
                e.stopPropagation();
                onSelectSlot(idx);
                onSlotDragStart(e.clientX, e.clientY, idx);
              }}
              onTouchStart={(e) => {
                if (e.touches && e.touches[0]) {
                  e.stopPropagation();
                  onSelectSlot(idx);
                  onSlotDragStart(e.touches[0].clientX, e.touches[0].clientY, idx);
                }
              }}
              className={`absolute overflow-visible cursor-move transition-shadow ${
                isSelected ? 'ring-2 ring-rose-500 shadow-lg' : 'hover:ring-2 hover:ring-rose-400/60'
              }`}
              style={{
                left: `${slot.x * scale}px`,
                top: `${slot.y * scale}px`,
                width: `${slot.width * scale}px`,
                height: `${slot.height * scale}px`,
                borderRadius: `${(slot.radius || 0) * scale}px`,
                zIndex: isSelected ? 35 : 10,
              }}
            >
              <div
                className="w-full h-full overflow-hidden relative bg-zinc-200 flex items-center justify-center"
                style={{
                  borderRadius: `${(slot.radius || 0) * scale}px`,
                  border:
                    slot.borderWidth > 0
                      ? `${Math.max(1, slot.borderWidth * scale)}px solid ${slot.borderColor || '#FFFFFF'}`
                      : 'none',
                }}
              >
                {showPlaceholders && (
                  <img
                    src={placeholderSrc}
                    alt={`Pose ${poseIdx + 1}`}
                    draggable={false}
                    className="w-full h-full object-cover pointer-events-none"
                  />
                )}
                <div className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[10px] font-bold font-mono shadow ${
                  isMirror
                    ? 'bg-amber-500/90 text-zinc-950'
                    : 'bg-white/80 text-zinc-900'
                }`}>
                  #{idx + 1}{isMirror ? 'M' : ''}
                </div>
              </div>

              {/* Resize Handles */}
              {isSelected &&
                handles.map((h) => (
                  <div
                    key={h}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      onResizeStart(e.clientX, e.clientY, idx, h);
                    }}
                    onTouchStart={(e) => {
                      if (e.touches && e.touches[0]) {
                        e.stopPropagation();
                        onResizeStart(e.touches[0].clientX, e.touches[0].clientY, idx, h);
                      }
                    }}
                    className={`absolute w-3 h-3 rounded-full bg-white border-2 border-rose-600 shadow-sm z-40 ${handlePos[h]}`}
                  />
                ))}
            </div>
          );
        })}

        {/* Overlay mode artwork */}
        {isOverlay && renderFrameArtwork()}

        {/* Dynamic Text Layers */}
        {localTextLayers.map((layer) => {
          const isSelected = activeSelectionType === 'text' && selectedTextLayerId === layer.id;
          const resolved = resolvePhotoboothDynamicText(layer, previewData);
          const xPx = (layer.x != null ? layer.x : canvasW / 2) * scale;
          const yPx = (layer.y ?? 100) * scale;
          const align = layer.align || 'center';
          const translateX = align === 'center' ? '-50%' : align === 'right' ? '-100%' : '0%';

          return (
            <div
              key={layer.id}
              onMouseDown={(e) => {
                e.stopPropagation();
                onSelectTextLayer(layer.id);
                onTextDragStart(e.clientX, e.clientY, layer.id);
              }}
              onTouchStart={(e) => {
                if (e.touches && e.touches[0]) {
                  e.stopPropagation();
                  onSelectTextLayer(layer.id);
                  onTextDragStart(e.touches[0].clientX, e.touches[0].clientY, layer.id);
                }
              }}
              className={`absolute cursor-move whitespace-pre-wrap px-1 ${
                isSelected ? 'ring-2 ring-amber-400 bg-amber-400/10 rounded' : 'hover:ring-1 hover:ring-amber-400/60 rounded'
              }`}
              style={{
                left: `${xPx}px`,
                top: `${yPx}px`,
                transform: `translate(${translateX}, -50%)`,
                fontFamily: layer.fontFamily || "'Plus Jakarta Sans', sans-serif",
                fontSize: `${Math.max(8, (layer.fontSize || 36) * scale)}px`,
                fontWeight: layer.fontWeight || 600,
                fontStyle: layer.fontStyle || 'normal',
                color: layer.color || '#1E293B',
                letterSpacing: `${(layer.letterSpacing || 0) * scale}px`,
                textTransform: layer.textTransform || 'none',
                textAlign: align,
                lineHeight: layer.lineHeight || 1.2,
                maxWidth: layer.maxWidth ? `${layer.maxWidth * scale}px` : undefined,
                zIndex: isSelected ? 45 : 30,
              }}
            >
              {resolved || layer.label || 'Text Layer'}
            </div>
          );
        })}

        {/* Grid overlay */}
        {gridStyle && (
          <div className="absolute inset-0 pointer-events-none z-25" style={gridStyle} />
        )}
      </div>
    </div>
  );
}
