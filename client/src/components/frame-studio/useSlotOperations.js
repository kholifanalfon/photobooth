import { useState } from 'react';

export function useSlotOperations({
  activeSlots,
  canvasW,
  canvasH,
  commitSlots,
}) {
  const [selectedSlotIndex, setSelectedSlotIndex] = useState(null);
  const [clipboardSlot, setClipboardSlot] = useState(null);
  const [toastMessage, setToastMessage] = useState('');

  const safeSelectedIdx =
    selectedSlotIndex !== null && selectedSlotIndex >= 0 && selectedSlotIndex < activeSlots.length
      ? selectedSlotIndex
      : -1;
  const selectedSlot = safeSelectedIdx >= 0 ? activeSlots[safeSelectedIdx] : undefined;

  const updateSelectedSlot = (field, val) => {
    if (!selectedSlot) return;
    const num = Number(val);
    const updated = activeSlots.map((s, i) => {
      if (i === safeSelectedIdx) {
        return {
          ...s,
          [field]: val === '' || isNaN(num) ? val : num,
        };
      }
      return s;
    });
    commitSlots(updated);
  };

  const addSlot = () => {
    const slotW = Math.round(Math.min(canvasW * 0.45, 400));
    const slotH = Math.round(Math.min(canvasH * 0.3, 300));
    const newX = Math.round(Math.max(0, (canvasW - slotW) / 2));
    const newY = Math.round(Math.max(0, (canvasH - slotH) / 2));

    const newSlot = {
      id: Date.now(),
      x: newX,
      y: newY,
      width: slotW,
      height: slotH,
      radius: 0,
      borderWidth: 0,
      borderColor: '#FFFFFF',
      mirrorFromSlot: null,
    };
    const updated = [...activeSlots, newSlot];
    commitSlots(updated, true);
    setSelectedSlotIndex(updated.length - 1);
    setToastMessage(`Slot #${updated.length} ditambahkan`);
    setTimeout(() => setToastMessage(''), 2000);
  };

  const removeSlot = (idx) => {
    if (activeSlots.length <= 1) return;
    const updated = activeSlots.filter((_, i) => i !== idx);
    commitSlots(updated, true);
    setSelectedSlotIndex(Math.max(0, idx - 1));
    setToastMessage(`Slot #${idx + 1} dihapus`);
    setTimeout(() => setToastMessage(''), 2000);
  };

  const copySelectedSlot = () => {
    if (!selectedSlot) return;
    setClipboardSlot({ ...selectedSlot });
    setToastMessage(`Slot #${safeSelectedIdx + 1} disalin`);
    setTimeout(() => setToastMessage(''), 2000);
  };

  const pasteSlot = () => {
    if (!clipboardSlot) return;
    const newSlot = {
      ...clipboardSlot,
      id: Date.now(),
      x: Math.min(canvasW - clipboardSlot.width, clipboardSlot.x + 30),
      y: Math.min(canvasH - clipboardSlot.height, clipboardSlot.y + 30),
    };
    const updated = [...activeSlots, newSlot];
    commitSlots(updated, true);
    setSelectedSlotIndex(updated.length - 1);
    setToastMessage(`Slot #${updated.length} ditempelkan`);
    setTimeout(() => setToastMessage(''), 2000);
  };

  const addMirrorSlot = (sourceIdx) => {
    const source = activeSlots[sourceIdx];
    if (!source) return;
    const newSlot = {
      ...source,
      id: Date.now(),
      x: Math.min(canvasW - source.width, source.x + Math.round(canvasW / 2)),
      mirrorFromSlot: sourceIdx,
    };
    const updated = [...activeSlots, newSlot];
    commitSlots(updated, true);
    setSelectedSlotIndex(updated.length - 1);
    setToastMessage(`Slot mirror dari #${sourceIdx + 1} dibuat`);
    setTimeout(() => setToastMessage(''), 2000);
  };

  const setSlotMirrorSource = (slotIdx, sourceIdx) => {
    const updated = activeSlots.map((s, i) => {
      if (i === slotIdx) {
        return { ...s, mirrorFromSlot: sourceIdx };
      }
      return s;
    });
    commitSlots(updated);
  };

  const applySizeToAllSlots = () => {
    if (!selectedSlot) return;
    const updated = activeSlots.map((s) => ({
      ...s,
      width: selectedSlot.width,
      height: selectedSlot.height,
    }));
    commitSlots(updated, true);
    setToastMessage('Ukuran diterapkan ke semua slot');
    setTimeout(() => setToastMessage(''), 2000);
  };

  const applyStyleToAllSlots = () => {
    if (!selectedSlot) return;
    const updated = activeSlots.map((s) => ({
      ...s,
      radius: selectedSlot.radius,
      borderWidth: selectedSlot.borderWidth,
      borderColor: selectedSlot.borderColor,
    }));
    commitSlots(updated, true);
    setToastMessage('Garis & radius diterapkan ke semua slot');
    setTimeout(() => setToastMessage(''), 2000);
  };

  const reorderSlots = (fromIndex, toIndex) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= activeSlots.length ||
      toIndex >= activeSlots.length
    ) {
      return;
    }
    const updated = [...activeSlots];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    commitSlots(updated, true);
    setSelectedSlotIndex(toIndex);
  };

  return {
    selectedSlotIndex,
    setSelectedSlotIndex,
    clipboardSlot,
    setClipboardSlot,
    toastMessage,
    setToastMessage,
    safeSelectedIdx,
    selectedSlot,
    updateSelectedSlot,
    addSlot,
    removeSlot,
    copySelectedSlot,
    pasteSlot,
    addMirrorSlot,
    setSlotMirrorSource,
    applySizeToAllSlots,
    applyStyleToAllSlots,
    reorderSlots,
  };
}
