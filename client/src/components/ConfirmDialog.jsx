import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle } from 'lucide-react';

export default function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel = 'Konfirmasi',
  cancelLabel = 'Batal',
  variant = 'danger',
  icon: Icon = AlertTriangle,
  isLoading = false,
  onCancel,
  onConfirm,
  titleId = 'confirm-dialog-title',
  descId = 'confirm-dialog-desc',
}) {
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isLoading) {
        onCancel?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, onCancel]);

  const confirmClasses =
    variant === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : 'bg-zinc-900 hover:bg-zinc-800 text-white';

  const iconClasses =
    variant === 'danger'
      ? 'bg-rose-50 border border-rose-200 text-rose-600'
      : 'bg-zinc-100 border border-zinc-200 text-zinc-700';

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descId}
          onClick={() => !isLoading && onCancel?.()}
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 select-none"
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 8 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 8 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white border border-zinc-200 rounded-2xl p-6 shadow-2xl text-left"
          >
            <h3
              id={titleId}
              className="text-base font-semibold tracking-tight text-zinc-900 mb-1.5"
            >
              {title}
            </h3>
            <p
              id={descId}
              className="text-sm text-zinc-500 leading-relaxed mb-6"
            >
              {description}
            </p>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onCancel}
                disabled={isLoading}
                className="px-4 py-2.5 min-h-[42px] rounded-xl bg-white hover:bg-zinc-100 border border-zinc-300 text-zinc-700 hover:text-zinc-900 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={isLoading}
                className={`px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-semibold transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50 ${confirmClasses}`}
              >
                {isLoading ? 'Memproses...' : confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
