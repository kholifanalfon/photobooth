import { useState, useRef, useCallback, useEffect } from 'react';

export function useFrameHistory(
  initialSlots,
  initialTextLayers,
  onUpdateFrame
) {
  const [localSlots, setLocalSlots] = useState(() =>
    Array.isArray(initialSlots) ? initialSlots : []
  );
  const latestSlotsRef = useRef(localSlots);
  latestSlotsRef.current = localSlots;

  const [localTextLayers, setLocalTextLayers] = useState(() =>
    Array.isArray(initialTextLayers) ? initialTextLayers : []
  );
  const latestTextLayersRef = useRef(localTextLayers);
  latestTextLayersRef.current = localTextLayers;

  const dragInfoRef = useRef(null);
  const resizeInfoRef = useRef(null);

  useEffect(() => {
    if (!dragInfoRef.current && !resizeInfoRef.current) {
      const incoming = Array.isArray(initialSlots) ? initialSlots : [];
      if (JSON.stringify(incoming) !== JSON.stringify(latestSlotsRef.current)) {
        setLocalSlots(incoming);
        latestSlotsRef.current = incoming;
      }
    }
  }, [initialSlots]);

  useEffect(() => {
    if (!dragInfoRef.current && !resizeInfoRef.current) {
      const incomingText = Array.isArray(initialTextLayers) ? initialTextLayers : [];
      if (JSON.stringify(incomingText) !== JSON.stringify(latestTextLayersRef.current)) {
        setLocalTextLayers(incomingText);
        latestTextLayersRef.current = incomingText;
      }
    }
  }, [initialTextLayers]);

  const historyRef = useRef([
    {
      slots: JSON.parse(JSON.stringify(Array.isArray(initialSlots) ? initialSlots : [])),
      textLayers: JSON.parse(JSON.stringify(Array.isArray(initialTextLayers) ? initialTextLayers : [])),
    },
  ]);
  const historyIndexRef = useRef(0);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });

  const updateHistoryState = useCallback(() => {
    setHistoryState({
      canUndo: historyIndexRef.current > 0,
      canRedo: historyIndexRef.current < historyRef.current.length - 1,
    });
  }, []);

  const pushHistory = useCallback(
    (slotsSnapshot, textLayersSnapshot) => {
      const next = historyRef.current.slice(0, historyIndexRef.current + 1);
      next.push({
        slots: JSON.parse(JSON.stringify(slotsSnapshot || latestSlotsRef.current)),
        textLayers: JSON.parse(JSON.stringify(textLayersSnapshot || latestTextLayersRef.current)),
      });
      if (next.length > 50) {
        next.shift();
      } else {
        historyIndexRef.current += 1;
      }
      historyRef.current = next;
      updateHistoryState();
    },
    [updateHistoryState]
  );

  const handleUndo = useCallback(() => {
    if (historyIndexRef.current > 0) {
      historyIndexRef.current -= 1;
      const prev = JSON.parse(JSON.stringify(historyRef.current[historyIndexRef.current]));
      setLocalSlots(prev.slots);
      latestSlotsRef.current = prev.slots;
      setLocalTextLayers(prev.textLayers);
      latestTextLayersRef.current = prev.textLayers;
      onUpdateFrame({ slots: prev.slots, textLayers: prev.textLayers });
      updateHistoryState();
    }
  }, [onUpdateFrame, updateHistoryState]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      historyIndexRef.current += 1;
      const next = JSON.parse(JSON.stringify(historyRef.current[historyIndexRef.current]));
      setLocalSlots(next.slots);
      latestSlotsRef.current = next.slots;
      setLocalTextLayers(next.textLayers);
      latestTextLayersRef.current = next.textLayers;
      onUpdateFrame({ slots: next.slots, textLayers: next.textLayers });
      updateHistoryState();
    }
  }, [onUpdateFrame, updateHistoryState]);

  const commitSlots = useCallback(
    (updated, recordHistory = true) => {
      setLocalSlots(updated);
      latestSlotsRef.current = updated;
      onUpdateFrame({ slots: updated });
      if (recordHistory) {
        pushHistory(updated, latestTextLayersRef.current);
      }
    },
    [onUpdateFrame, pushHistory]
  );

  const commitTextLayers = useCallback(
    (updated, recordHistory = true) => {
      setLocalTextLayers(updated);
      latestTextLayersRef.current = updated;
      onUpdateFrame({ textLayers: updated });
      if (recordHistory) {
        pushHistory(latestSlotsRef.current, updated);
      }
    },
    [onUpdateFrame, pushHistory]
  );

  return {
    localSlots,
    setLocalSlots,
    latestSlotsRef,
    localTextLayers,
    setLocalTextLayers,
    latestTextLayersRef,
    dragInfoRef,
    resizeInfoRef,
    historyState,
    pushHistory,
    handleUndo,
    handleRedo,
    commitSlots,
    commitTextLayers,
  };
}
