import { useState, useEffect } from 'react';

export function useSlotInteractions({
  isOpen,
  canvasW,
  canvasH,
  displayWidthPx,
  latestSlotsRef,
  dragInfoRef,
  resizeInfoRef,
  safeSelectedIdx,
  activeSlotsCount,
  setSelectedSlotIndex,
  setLocalSlots,
  commitSlots,
  pushHistory,
  handleUndo,
  handleRedo,
  copySelectedSlot,
  pasteSlot,
  removeSlot,
  onUpdateFrame,
  sidebarTab,
  selectedTextLayerId,
  setSelectedTextLayerId,
  onSelectFrame,
  latestTextLayersRef,
  commitTextLayers,
  removeTextLayer,
  duplicateTextLayer,
  copySelectedTextLayer,
  pasteTextLayer,
  setZoomLevel,
  MIN_ZOOM = 50,
  MAX_ZOOM = 800,
}) {
  const [isDragging, setIsDragging] = useState(false);
  const [snapGuides, setSnapGuides] = useState([]);

  const handleSlotDragStart = (clientX, clientY, slotIndex) => {
    setSelectedSlotIndex(slotIndex);
    const targetSlot = latestSlotsRef.current[slotIndex];
    if (!targetSlot) return;

    setIsDragging(true);
    dragInfoRef.current = {
      slotIndex,
      startX: clientX,
      startY: clientY,
      initialX: targetSlot.x,
      initialY: targetSlot.y,
    };

    const sc = canvasW / Math.max(1, displayWidthPx);

    const applyMove = (moveX, moveY) => {
      if (!dragInfoRef.current) return;
      const { slotIndex: idx, startX, startY, initialX, initialY } = dragInfoRef.current;
      const target = latestSlotsRef.current[idx];
      if (!target) return;

      const deltaX = (moveX - startX) * sc;
      const deltaY = (moveY - startY) * sc;
      let newX = Math.round(initialX + deltaX);
      let newY = Math.round(initialY + deltaY);

      const snapDist = 10;
      if (Math.abs(newX % snapDist) < 4) newX = Math.round(newX / snapDist) * snapDist;
      if (Math.abs(newY % snapDist) < 4) newY = Math.round(newY / snapDist) * snapDist;

      const activeGuides = [];
      const SNAP_THRESH = 10;

      // 1. Canvas center (vertical & horizontal)
      const centerX = Math.round((canvasW - target.width) / 2);
      if (Math.abs(newX - centerX) < 12) {
        newX = centerX;
        activeGuides.push({ type: 'v', pos: canvasW / 2, kind: 'center' });
      }
      const centerY = Math.round((canvasH - target.height) / 2);
      if (Math.abs(newY - centerY) < 12) {
        newY = centerY;
        activeGuides.push({ type: 'h', pos: canvasH / 2, kind: 'center' });
      }

      // 2. Other slots (edges & centers)
      latestSlotsRef.current.forEach((other, sIdx) => {
        if (sIdx === idx) return;
        const otherRight = other.x + other.width;
        const otherBottom = other.y + other.height;
        const otherCx = other.x + other.width / 2;
        const otherCy = other.y + other.height / 2;

        // Vertical alignments
        if (Math.abs(newX - other.x) < SNAP_THRESH) {
          newX = other.x;
          activeGuides.push({ type: 'v', pos: other.x, kind: 'object' });
        } else if (Math.abs(newX + target.width - otherRight) < SNAP_THRESH) {
          newX = otherRight - target.width;
          activeGuides.push({ type: 'v', pos: otherRight, kind: 'object' });
        } else if (Math.abs(newX + target.width / 2 - otherCx) < SNAP_THRESH) {
          newX = Math.round(otherCx - target.width / 2);
          activeGuides.push({ type: 'v', pos: otherCx, kind: 'object' });
        }

        // Horizontal alignments
        if (Math.abs(newY - other.y) < SNAP_THRESH) {
          newY = other.y;
          activeGuides.push({ type: 'h', pos: other.y, kind: 'object' });
        } else if (Math.abs(newY + target.height - otherBottom) < SNAP_THRESH) {
          newY = otherBottom - target.height;
          activeGuides.push({ type: 'h', pos: otherBottom, kind: 'object' });
        } else if (Math.abs(newY + target.height / 2 - otherCy) < SNAP_THRESH) {
          newY = Math.round(otherCy - target.height / 2);
          activeGuides.push({ type: 'h', pos: otherCy, kind: 'object' });
        }
      });

      // 3. Equal canvas padding (top/bottom/left/right)
      const padLeft = newX;
      const padRight = canvasW - (newX + target.width);
      const padTop = newY;
      const padBottom = canvasH - (newY + target.height);

      if (Math.abs(padLeft - padTop) < SNAP_THRESH && padTop > 0) {
        activeGuides.push({ type: 'pad-left', size: padLeft });
        activeGuides.push({ type: 'pad-top', size: padTop });
      }
      if (Math.abs(padRight - padTop) < SNAP_THRESH && padTop > 0) {
        activeGuides.push({ type: 'pad-right', size: padRight });
      }
      if (Math.abs(padLeft - padBottom) < SNAP_THRESH && padBottom > 0) {
        activeGuides.push({ type: 'pad-bottom', size: padBottom });
      }

      setSnapGuides(activeGuides);

      newX = Math.max(0, Math.min(canvasW - target.width, newX));
      newY = Math.max(0, Math.min(canvasH - target.height, newY));

      const updated = latestSlotsRef.current.map((s, i) =>
        i === idx ? { ...s, x: newX, y: newY } : s
      );
      setLocalSlots(updated);
      latestSlotsRef.current = updated;
      onUpdateFrame({ slots: updated });
    };

    const onMouseMove = (e) => applyMove(e.clientX, e.clientY);
    const onTouchMove = (e) => {
      if (e.touches && e.touches[0]) {
        applyMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onPointerUp, true);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onPointerUp, true);
      window.removeEventListener('blur', cleanup);
      setIsDragging(false);
      setSnapGuides([]);
    };

    const onPointerUp = () => {
      if (dragInfoRef.current) {
        pushHistory(latestSlotsRef.current);
        dragInfoRef.current = null;
      }
      cleanup();
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onPointerUp, true);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onPointerUp, true);
    window.addEventListener('blur', cleanup);
  };

  const handleResizeStart = (clientX, clientY, slotIndex, handle) => {
    const targetSlot = latestSlotsRef.current[slotIndex];
    if (!targetSlot) return;

    setIsDragging(true);
    resizeInfoRef.current = {
      slotIndex,
      handle,
      startX: clientX,
      startY: clientY,
      initialX: targetSlot.x,
      initialY: targetSlot.y,
      initialW: targetSlot.width,
      initialH: targetSlot.height,
    };

    const sc = canvasW / Math.max(1, displayWidthPx);

    const applyResize = (moveX, moveY) => {
      if (!resizeInfoRef.current) return;
      const { handle: h, startX, startY, initialX, initialY, initialW, initialH } = resizeInfoRef.current;
      const deltaX = (moveX - startX) * sc;
      const deltaY = (moveY - startY) * sc;

      let newX = initialX;
      let newY = initialY;
      let newW = initialW;
      let newH = initialH;

      const isCorner = h.length === 2;
      if (isCorner && initialH > 0) {
        const ratio = initialW / initialH;
        const dw = h.includes('e') ? deltaX : -deltaX;
        const dh = h.includes('s') ? deltaY : -deltaY;
        if (Math.abs(dw) >= Math.abs(dh * ratio)) {
          newW = Math.max(50, initialW + dw);
          newH = Math.max(50, newW / ratio);
        } else {
          newH = Math.max(50, initialH + dh);
          newW = Math.max(50, newH * ratio);
        }
        if (h.includes('w')) newX = initialX + (initialW - newW);
        if (h.includes('n')) newY = initialY + (initialH - newH);
      } else {
        if (h.includes('e')) newW = Math.max(50, initialW + deltaX);
        if (h.includes('w')) {
          const potentialW = initialW - deltaX;
          if (potentialW >= 50) {
            newW = potentialW;
            newX = initialX + deltaX;
          }
        }
        if (h.includes('s')) newH = Math.max(50, initialH + deltaY);
        if (h.includes('n')) {
          const potentialH = initialH - deltaY;
          if (potentialH >= 50) {
            newH = potentialH;
            newY = initialY + deltaY;
          }
        }
      }

      newX = Math.max(0, Math.min(canvasW - 50, Math.round(newX)));
      newY = Math.max(0, Math.min(canvasH - 50, Math.round(newY)));
      newW = Math.round(Math.min(canvasW - newX, Math.max(50, newW)));
      newH = Math.round(Math.min(canvasH - newY, Math.max(50, newH)));

      const updated = latestSlotsRef.current.map((s, i) =>
        i === slotIndex ? { ...s, x: newX, y: newY, width: newW, height: newH } : s
      );
      setLocalSlots(updated);
      latestSlotsRef.current = updated;
      onUpdateFrame({ slots: updated });
    };

    const onMouseMove = (e) => applyResize(e.clientX, e.clientY);
    const onTouchMove = (e) => {
      if (e.touches && e.touches[0]) {
        applyResize(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onPointerUp, true);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onPointerUp, true);
      window.removeEventListener('blur', cleanup);
      setIsDragging(false);
      setSnapGuides([]);
    };

    const onPointerUp = () => {
      if (resizeInfoRef.current) {
        pushHistory(latestSlotsRef.current);
        resizeInfoRef.current = null;
      }
      cleanup();
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onPointerUp, true);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onPointerUp, true);
    window.addEventListener('blur', cleanup);
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        if (dragInfoRef.current) dragInfoRef.current = null;
        if (resizeInfoRef.current) resizeInfoRef.current = null;
        setIsDragging(false);
        setSelectedSlotIndex(null);
        setSelectedTextLayerId?.(null);
        onSelectFrame?.();
        return;
      }

      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.target?.isContentEditable
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setZoomLevel?.((prev) => Math.min(MAX_ZOOM, prev + 15));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        setZoomLevel?.((prev) => Math.max(MIN_ZOOM, prev - 15));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        setZoomLevel?.(100);
        return;
      }

      const isTextActive = sidebarTab === 'text' && Boolean(selectedTextLayerId);

      if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault();
        if (isTextActive && selectedTextLayerId && duplicateTextLayer) {
          duplicateTextLayer(selectedTextLayerId);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        if (isTextActive && copySelectedTextLayer) {
          copySelectedTextLayer();
        } else if (!isTextActive) {
          copySelectedSlot();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === 'v' || e.key === 'V')) {
        e.preventDefault();
        if (isTextActive && pasteTextLayer) {
          pasteTextLayer();
        } else if (!isTextActive) {
          pasteSlot();
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (isTextActive && selectedTextLayerId && removeTextLayer) {
          e.preventDefault();
          removeTextLayer(selectedTextLayerId);
          return;
        }
        if (!isTextActive && activeSlotsCount > 1) {
          e.preventDefault();
          removeSlot(safeSelectedIdx);
          return;
        }
      }

      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;

        if (isTextActive && selectedTextLayerId && latestTextLayersRef?.current && commitTextLayers) {
          const curLayers = latestTextLayersRef.current;
          const currentText = curLayers.find((l) => l.id === selectedTextLayerId);
          if (!currentText) return;

          const curX = currentText.x != null ? currentText.x : Math.round(canvasW / 2);
          const curY = currentText.y;
          let newX = curX;
          let newY = curY;

          if (e.key === 'ArrowLeft') newX = Math.max(0, curX - step);
          if (e.key === 'ArrowRight') newX = Math.min(canvasW, curX + step);
          if (e.key === 'ArrowUp') newY = Math.max(0, curY - step);
          if (e.key === 'ArrowDown') newY = Math.min(canvasH, curY + step);

          const updated = curLayers.map((l) =>
            l.id === selectedTextLayerId ? { ...l, x: newX, y: newY } : l
          );
          commitTextLayers(updated, true);
          return;
        }

        const current = latestSlotsRef.current[safeSelectedIdx];
        if (!current) return;

        let newX = current.x;
        let newY = current.y;

        if (e.key === 'ArrowLeft') newX = Math.max(0, current.x - step);
        if (e.key === 'ArrowRight') newX = Math.min(canvasW - current.width, current.x + step);
        if (e.key === 'ArrowUp') newY = Math.max(0, current.y - step);
        if (e.key === 'ArrowDown') newY = Math.min(canvasH - current.height, current.y + step);

        const updated = latestSlotsRef.current.map((s, i) =>
          i === safeSelectedIdx ? { ...s, x: newX, y: newY } : s
        );
        commitSlots(updated, true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    safeSelectedIdx,
    canvasW,
    canvasH,
    activeSlotsCount,
    handleUndo,
    handleRedo,
    copySelectedSlot,
    pasteSlot,
    removeSlot,
    commitSlots,
    latestSlotsRef,
    sidebarTab,
    selectedTextLayerId,
    latestTextLayersRef,
    commitTextLayers,
    removeTextLayer,
    duplicateTextLayer,
    copySelectedTextLayer,
    pasteTextLayer,
    setZoomLevel,
    MIN_ZOOM,
    MAX_ZOOM,
    setSelectedSlotIndex,
    setSelectedTextLayerId,
    onSelectFrame,
    dragInfoRef,
    resizeInfoRef,
  ]);

  return {
    isDragging,
    snapGuides,
    handleSlotDragStart,
    handleResizeStart,
  };
}
