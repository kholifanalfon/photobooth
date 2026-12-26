import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Camera, RotateCcw, Loader2, Trash2 } from 'lucide-react';
import { composePhotosToFrame } from '../utils/canvasCompositor.js';
import { resolveSlotsPhotoMapping } from '../constants/framePresets.js';

/**
 * 3-State Preview Modal (Kosong / Parsial / Selesai) accessible directly
 * from the CameraSession viewfinder mini preview button.
 */
export default function FrameMiniPreviewModal({
  isOpen,
  onClose,
  capturedPhotos = [],
  totalPhotos = 1,
  layoutConfig = null,
  pendingSlotIndices = [],
  onRetakeLastPose,
  onResetAll
}) {
  const [previewUrl, setPreviewUrl] = useState(null);
  const [isComposing, setIsComposing] = useState(false);

  const count = capturedPhotos.length;
  const isEmpty = count === 0;
  const isCompleted = count >= totalPhotos;
  const frameUrl =
    layoutConfig?.customFrame?.imageUrl ||
    layoutConfig?.frameUrl ||
    layoutConfig?.frameImageUrl ||
    null;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    if (isEmpty) {
      setPreviewUrl(frameUrl);
      setIsComposing(false);
      return;
    }

    const runCompose = async () => {
      setIsComposing(true);
      try {
        const result = await composePhotosToFrame(capturedPhotos, {
          layoutType: layoutConfig?.layoutType || 'STRIP_3',
          frameColor: layoutConfig?.palette?.hex || layoutConfig?.frameColor || '#FFFFFF',
          textColor: layoutConfig?.palette?.text || layoutConfig?.textColor || '#1e293b',
          customFrame: layoutConfig?.customFrame,
          preserveEmptySlots: true
        });
        const composedUrl = typeof result === 'string' ? result : result?.dataUrl;
        if (!cancelled) {
          setPreviewUrl(composedUrl || capturedPhotos[count - 1] || frameUrl);
        }
      } catch {
        if (!cancelled) {
          setPreviewUrl(capturedPhotos[count - 1] || frameUrl);
        }
      } finally {
        if (!cancelled) {
          setIsComposing(false);
        }
      }
    };

    runCompose();
    return () => {
      cancelled = true;
    };
  }, [isOpen, capturedPhotos, layoutConfig, frameUrl, isEmpty, count]);

  const title = isEmpty
    ? 'Preview Frame'
    : isCompleted
      ? `Hasil Pose (${count}/${totalPhotos})`
      : `Preview Pose (${count}/${totalPhotos})`;

  const statusText = isEmpty
    ? 'Template frame siap digunakan'
    : isCompleted
      ? 'Semua pose sudah lengkap'
      : `Pose tersimpan: ${count} dari ${totalPhotos}`;

  const statusBadge = isEmpty
    ? { label: 'Siap foto', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
    : isCompleted
      ? { label: 'Lengkap', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
      : { label: 'Belum lengkap', className: 'bg-amber-50 text-amber-700 border-amber-200' };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ duration: 0.18 }}
            className="w-full max-w-md max-h-[90vh] bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2">
                <Camera size={16} className="text-rose-500" />
                <h3 className="text-sm font-bold text-slate-800">{title}</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup Preview"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Preview Canvas / Image */}
            <div className="flex-1 min-h-0 bg-slate-50 p-4 flex items-center justify-center overflow-hidden relative">
              {previewUrl || frameUrl ? (
                <div className="relative flex items-center justify-center">
                  <img
                    src={previewUrl || frameUrl}
                    alt={title}
                    className="max-h-[65vh] max-w-full w-auto h-auto object-contain rounded-xl shadow-md border border-slate-200/80 bg-white"
                  />
                  {Array.isArray(layoutConfig?.customFrame?.slots) && pendingSlotIndices.length > 0 && (() => {
                    const slots = layoutConfig.customFrame.slots;
                    const { slotPhotoIndices } = resolveSlotsPhotoMapping(slots);
                    const fw = layoutConfig.customFrame.width || layoutConfig.customFrame.canvasWidth || 1;
                    const fh = layoutConfig.customFrame.height || layoutConfig.customFrame.canvasHeight || 1;
                    return slots.map((slot, slotIdx) => {
                      const poseIdx = slotPhotoIndices[slotIdx] ?? slotIdx;
                      if (!pendingSlotIndices.includes(poseIdx)) return null;
                      const isNorm = slot.x <= 1 && slot.y <= 1 && slot.width <= 1 && slot.height <= 1;
                      const rightPct = isNorm
                        ? (1 - (slot.x + slot.width)) * 100
                        : (1 - (slot.x + slot.width) / fw) * 100;
                      const bottomPct = isNorm
                        ? (1 - (slot.y + slot.height)) * 100
                        : (1 - (slot.y + slot.height) / fh) * 100;
                      return (
                        <div
                          key={slotIdx}
                          style={{ right: `calc(${rightPct}% + 5px)`, bottom: `calc(${bottomPct}% + 5px)` }}
                          className="absolute overflow-hidden flex items-center gap-1 pl-1.5 pr-2 py-0.5 rounded-full bg-black/65 border border-white/25 text-white text-[9px] font-semibold tracking-wider shadow-[0_4px_12px_rgba(0,0,0,0.35)] backdrop-blur-md pointer-events-none select-none"
                        >
                          <Loader2 size={9} strokeWidth={2.5} className="animate-spin text-white shrink-0" />
                          <span>HD</span>
                          <span className="absolute inset-x-0 bottom-0 h-[1.5px] bg-gradient-to-r from-white/0 via-white/80 to-white/0 animate-pulse" />
                        </div>
                      );
                    });
                  })()}
                </div>
              ) : isComposing ? (
                <div className="relative w-48 h-72 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center">
                  <div className="absolute bottom-2 right-2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/75 text-white text-[11px] font-medium shadow-md backdrop-blur-sm">
                    <Loader2 size={12} className="animate-spin text-rose-400" />
                    <span>Menyusun...</span>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 text-slate-400 py-12">
                  <Camera size={32} />
                  <p className="text-xs font-medium">Belum ada preview frame</p>
                </div>
              )}
            </div>

            {/* Footer / Actions */}
            <div className="px-5 py-4 border-t border-slate-100 bg-white shrink-0 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 font-medium">{statusText}</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusBadge.className}`}>
                  {statusBadge.label}
                </span>
              </div>

              {isEmpty ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer active:scale-98"
                >
                  <Camera size={15} />
                  <span>Mulai Ambil Foto (Pose 1/{totalPhotos})</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {!isCompleted && (
                    <button
                      type="button"
                      onClick={onClose}
                      className="flex-1 min-w-[140px] py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer active:scale-98"
                    >
                      <Camera size={15} />
                      <span>Lanjutkan ({count + 1}/{totalPhotos})</span>
                    </button>
                  )}

                  {typeof onRetakeLastPose === 'function' && (
                    <button
                      type="button"
                      onClick={() => {
                        onRetakeLastPose();
                        onClose();
                      }}
                      className="flex-1 min-w-[130px] py-2.5 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-98"
                      title="Hapus pose terakhir dan ambil ulang"
                    >
                      <RotateCcw size={14} />
                      <span>Ulangi Pose {count}</span>
                    </button>
                  )}

                  {typeof onResetAll === 'function' && (
                    <button
                      type="button"
                      onClick={() => {
                        onResetAll();
                        onClose();
                      }}
                      className="py-2.5 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-98"
                      title="Hapus semua foto dan mulai dari awal"
                    >
                      <Trash2 size={14} />
                      <span>Ulang Semua</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
