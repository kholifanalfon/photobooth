import React from 'react';
import { RotateCw } from 'lucide-react';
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
  snapGuides = [],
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
  onTextResizeStart,
  onTextRotateStart,
  onSlotRotateStart,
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
        'linear-gradient(to right, rgba(100,116,139,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(100,116,139,0.14) 1px, transparent 1px)',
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
                transform: slot.rotation ? `rotate(${slot.rotation}deg)` : undefined,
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
              {isSelected && onSlotRotateStart && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    onSlotRotateStart(e.clientX, e.clientY, idx, e.currentTarget.parentElement);
                  }}
                  onTouchStart={(e) => {
                    if (e.touches && e.touches[0]) {
                      e.stopPropagation();
                      onSlotRotateStart(e.touches[0].clientX, e.touches[0].clientY, idx, e.currentTarget.parentElement);
                    }
                  }}
                  className="absolute -top-6 -right-6 w-5 h-5 rounded-full bg-white border-2 border-rose-500 text-rose-600 flex items-center justify-center shadow-sm cursor-grab active:cursor-grabbing z-50"
                  title="Tarik untuk memutar slot (tahan Shift untuk kelipatan 15°)"
                >
                  <RotateCw size={10} />
                </button>
              )}
            </div>
          );
        })}

        {/* Overlay mode artwork */}
        {isOverlay && renderFrameArtwork()}

        {/* Dynamic Text Layers */}
        {localTextLayers.map((layer) => {
          const isSelected = activeSelectionType === 'text' && selectedTextLayerId === layer.id;
          const rawResolved = resolvePhotoboothDynamicText(layer, previewData);
          const resolved =
            layer.textOrientation === 'upright' && (layer.textStyle || 'normal') === 'normal' && rawResolved
              ? rawResolved.split('').join('\n')
              : rawResolved;
          const xPx = (layer.x != null ? layer.x : canvasW / 2) * scale;
          const yPx = (layer.y ?? 100) * scale;
          const align = layer.align || 'center';
          const translateX = align === 'center' ? '-50%' : align === 'right' ? '-100%' : '0%';

          return (
            <div
              key={layer.id}
              data-text-layer-id={layer.id}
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
              className={`absolute cursor-move px-1 ${
                layer.wrap === false ? 'whitespace-nowrap' : 'whitespace-pre-wrap break-words'
              } ${
                isSelected ? 'ring-2 ring-amber-400 bg-amber-400/10 rounded' : 'hover:ring-1 hover:ring-amber-400/60 rounded'
              }`}
              style={{
                left: `${xPx}px`,
                top: `${yPx}px`,
                transform: `translate(${translateX}, -50%)${layer.textStyle === 'bottom-top' ? ' rotate(180deg)' : ''}${layer.rotation ? ` rotate(${layer.rotation}deg)` : ''}`,
                writingMode:
                  layer.textStyle === 'top-bottom' || layer.textStyle === 'bottom-top'
                    ? 'vertical-rl'
                    : undefined,
                textOrientation: layer.textOrientation || 'mixed',
                display: layer.boxHeight ? 'flex' : undefined,
                flexDirection: layer.boxHeight ? 'column' : undefined,
                justifyContent: layer.boxHeight
                  ? layer.verticalAlign === 'top'
                    ? 'flex-start'
                    : layer.verticalAlign === 'bottom'
                    ? 'flex-end'
                    : 'center'
                  : undefined,
                fontFamily: layer.fontFamily || "'Plus Jakarta Sans', sans-serif",
                fontSize: `${Math.max(8, (layer.fontSize || 36) * scale)}px`,
                fontWeight: layer.fontWeight || 600,
                fontStyle: layer.fontStyle || 'normal',
                color: layer.color || '#1E293B',
                letterSpacing: `${(layer.letterSpacing || 0) * scale}px`,
                textTransform: layer.textTransform || 'none',
                textAlign: align,
                lineHeight: layer.lineHeight || 1.2,
                width: layer.maxWidth ? `${layer.maxWidth * scale}px` : 'max-content',
                height: layer.boxHeight ? `${layer.boxHeight * scale}px` : undefined,
                maxWidth: layer.maxWidth ? `${layer.maxWidth * scale}px` : undefined,
                zIndex: isSelected ? 45 : 30,
              }}
            >
              {layer.textStyle === 'circle' ? (() => {
                const displayTxt = rawResolved || layer.label || 'Text Layer';
                const radius = Math.max(24, ((layer.maxWidth || 260) / 2) * scale);
                const pad = Math.max(12, (layer.fontSize || 36) * scale * 1.2);
                const size = (radius + pad) * 2;
                const cx = size / 2;
                const cy = size / 2;
                const pathId = `circle-text-${layer.id}`;
                return (
                  <svg
                    width={size}
                    height={size}
                    viewBox={`0 0 ${size} ${size}`}
                    className="overflow-visible pointer-events-none"
                  >
                    <defs>
                      <path
                        id={pathId}
                        d={`M ${cx}, ${cy} m -${radius}, 0 a ${radius},${radius} 0 1,1 ${radius * 2},0 a ${radius},${radius} 0 1,1 -${radius * 2},0`}
                      />
                    </defs>
                    <text
                      fill={layer.color || '#1E293B'}
                      fontFamily={layer.fontFamily || "'Plus Jakarta Sans', sans-serif"}
                      fontSize={Math.max(8, (layer.fontSize || 36) * scale)}
                      fontWeight={layer.fontWeight || 600}
                      fontStyle={layer.fontStyle || 'normal'}
                      letterSpacing={(layer.letterSpacing || 0) * scale}
                    >
                      <textPath href={`#${pathId}`} startOffset="50%" textAnchor="middle">
                        {displayTxt}
                      </textPath>
                    </text>
                  </svg>
                );
              })() : (
                resolved || layer.label || 'Text Layer'
              )}
              {isSelected && onTextResizeStart && (
                <>
                  {[
                    { h: 'e', cls: 'top-1/2 -right-1.5 -translate-y-1/2 w-2 h-5 cursor-ew-resize rounded-sm' },
                    { h: 'w', cls: 'top-1/2 -left-1.5 -translate-y-1/2 w-2 h-5 cursor-ew-resize rounded-sm' },
                    { h: 'n', cls: 'left-1/2 -top-1.5 -translate-x-1/2 w-5 h-2 cursor-ns-resize rounded-sm' },
                    { h: 's', cls: 'left-1/2 -bottom-1.5 -translate-x-1/2 w-5 h-2 cursor-ns-resize rounded-sm' },
                  ].map(({ h, cls }) => (
                    <div
                      key={h}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onTextResizeStart(e.clientX, e.clientY, layer.id, h);
                      }}
                      onTouchStart={(e) => {
                        if (e.touches && e.touches[0]) {
                          e.stopPropagation();
                          onTextResizeStart(e.touches[0].clientX, e.touches[0].clientY, layer.id, h);
                        }
                      }}
                      className={`absolute bg-white border-2 border-amber-500 shadow-xs z-50 ${cls}`}
                    />
                  ))}
                  {onTextRotateStart && (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onTextRotateStart(e.clientX, e.clientY, layer.id);
                      }}
                      onTouchStart={(e) => {
                        if (e.touches && e.touches[0]) {
                          e.stopPropagation();
                          onTextRotateStart(e.touches[0].clientX, e.touches[0].clientY, layer.id);
                        }
                      }}
                      className="absolute -top-6 -right-6 w-5 h-5 rounded-full bg-white border-2 border-amber-500 text-amber-600 flex items-center justify-center shadow-sm cursor-grab active:cursor-grabbing z-50"
                      title="Tarik untuk memutar teks (tahan Shift untuk kelipatan 15°)"
                    >
                      <RotateCw size={10} />
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}

        {/* Grid overlay */}
        {gridStyle && (
          <div className="absolute inset-0 pointer-events-none z-[25]" style={gridStyle} />
        )}

        {/* Smart Snap / Autocorrect Guides */}
        {snapGuides.map((g, i) => {
          if (g.type === 'v') {
            return (
              <div
                key={`v-${i}`}
                className={`absolute top-0 bottom-0 w-px pointer-events-none z-[50] ${
                  g.kind === 'center' ? 'border-l border-dashed border-rose-500' : 'border-l border-dashed border-sky-500'
                }`}
                style={{ left: `${g.pos * scale}px` }}
              />
            );
          }
          if (g.type === 'h') {
            return (
              <div
                key={`h-${i}`}
                className={`absolute left-0 right-0 h-px pointer-events-none z-[50] ${
                  g.kind === 'center' ? 'border-t border-dashed border-rose-500' : 'border-t border-dashed border-sky-500'
                }`}
                style={{ top: `${g.pos * scale}px` }}
              />
            );
          }
          if (g.type === 'pad-left') {
            return (
              <div
                key={`pl-${i}`}
                className="absolute top-1/2 -translate-y-1/2 left-0 h-px border-t border-dashed border-emerald-500 pointer-events-none z-[50]"
                style={{ width: `${g.size * scale}px` }}
              />
            );
          }
          if (g.type === 'pad-right') {
            return (
              <div
                key={`pr-${i}`}
                className="absolute top-1/2 -translate-y-1/2 right-0 h-px border-t border-dashed border-emerald-500 pointer-events-none z-[50]"
                style={{ width: `${g.size * scale}px` }}
              />
            );
          }
          if (g.type === 'pad-top') {
            return (
              <div
                key={`pt-${i}`}
                className="absolute left-1/2 -translate-x-1/2 top-0 w-px border-l border-dashed border-emerald-500 pointer-events-none z-[50]"
                style={{ height: `${g.size * scale}px` }}
              />
            );
          }
          if (g.type === 'pad-bottom') {
            return (
              <div
                key={`pb-${i}`}
                className="absolute left-1/2 -translate-x-1/2 bottom-0 w-px border-l border-dashed border-emerald-500 pointer-events-none z-[50]"
                style={{ height: `${g.size * scale}px` }}
              />
            );
          }
          return null;
        })}
      </div>
    </div>
  );
}
