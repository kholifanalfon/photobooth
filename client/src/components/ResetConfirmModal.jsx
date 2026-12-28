import React from 'react';
import { RotateCcw } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog.jsx';

export default function ResetConfirmModal({ isOpen, onCancel, onConfirm }) {
  return (
    <ConfirmDialog
      isOpen={isOpen}
      title="Mulai Sesi Baru?"
      description="Foto pada sesi ini sudah tersimpan di sistem. Pastikan Anda sudah mengunduh atau mencetak foto sebelum memulai sesi baru."
      confirmLabel="Mulai Sesi Baru"
      cancelLabel="Kembali"
      variant="neutral"
      icon={RotateCcw}
      titleId="reset-modal-title"
      descId="reset-modal-desc"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}

export { ResetConfirmModal };
