import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  SlidersHorizontal,
  Search,
  RefreshCw,
  Printer,
  Download,
  QrCode,
  Trash2,
  Eye,
  Calendar,
  Layers,
  Copy,
  Check,
  ExternalLink,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Sparkles,
  Camera,
  FolderArchive,
  Image as ImageIcon,
  CheckCircle2,
  Clock,
  HardDrive,
  ArrowLeft,
  AlertCircle,
  Loader2
} from 'lucide-react';
import { resolveApiUrl } from '../utils/apiConfig.js';
import { bluetoothPrinter } from '../utils/bluetoothPrinter.js';
import { printWithBrowserDialog } from '../utils/browserPrint.js';
import { PHOTO_FILTER_PRESETS, composePhotosToFrame } from '../utils/canvasCompositor.js';
import PrintProgressModal from './PrintProgressModal.jsx';

function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

function formatDateIndo(dateStr) {
  if (!dateStr) return '-';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(d);
  } catch (_) {
    return dateStr;
  }
}

export default function SessionManagerModal({
  isOpen,
  onClose,
  printerConfig = {},
  events = [],
  activeEventId = null
}) {
  const [sessions, setSessions] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterPeriod, setFilterPeriod] = useState('all'); // 'all' | 'today' | 'week'
  const [selectedEventFilter, setSelectedEventFilter] = useState('');

  useEffect(() => {
    if (isOpen && !selectedEventFilter && activeEventId) {
      setSelectedEventFilter('');
    }
  }, [isOpen, activeEventId]);
  
  // Sub-modal states
  const [previewPhoto, setPreviewPhoto] = useState(null); // active session being previewed
  const [previewActiveIndex, setPreviewActiveIndex] = useState(0);
  const [qrModalData, setQrModalData] = useState(null); // { url, qrCodeDataUri, filename, sessionId }
  const [deleteConfirmSession, setDeleteConfirmSession] = useState(null); // session object to confirm delete
  const [isDeleting, setIsDeleting] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);
  const [printStatusMap, setPrintStatusMap] = useState({}); // sessionId -> 'printing' | 'success' | 'error'
  const [copiedLink, setCopiedLink] = useState(false);

  // Print Choice states (1:1 with PreviewResult)
  const [printChoiceSession, setPrintChoiceSession] = useState(null);
  const [isPrintChoiceOpen, setIsPrintChoiceOpen] = useState(false);
  const [printMode, setPrintMode] = useState('frame'); // 'frame' | 'raw'
  const [selectedPoseIndices, setSelectedPoseIndices] = useState([]);
  const [fullFrameCopies, setFullFrameCopies] = useState(1);
  const [itemCopies, setItemCopies] = useState({});
  const [printStatus, setPrintStatus] = useState(null);
  const [isPrinting, setIsPrinting] = useState(false);

  const isPrintingRef = useRef(false);
  const printCancelRef = useRef(false);
  const printProgressInfoRef = useRef({ currentSheet: 1, totalSheets: 1 });

  const handleCancelPrint = () => {
    printCancelRef.current = true;
    setPrintStatus('Pencetakan dibatalkan.');
    isPrintingRef.current = false;
    setIsPrinting(false);
    setTimeout(() => {
      setPrintStatus(null);
    }, 2000);
  };

  // Helper to resolve composite frame URL from session
  const getCompositeUrl = (session) => {
    if (!session) return null;
    if (session.compositeUrl) return session.compositeUrl;
    if (Array.isArray(session.photos)) {
      const comp = session.photos.find(
        (p) =>
          p &&
          (p.isComposite ||
            (p.filename && p.filename.includes("_composite_")) ||
            (p.url && p.url.includes("_composite_")))
      );
      if (comp?.url) return comp.url;
    }
    return null;
  };

  // Helper to filter out composite frame images from raw pose photos
  const getRawPoses = (session) => {
    if (!session || !Array.isArray(session.photos)) return [];
    const compUrl = getCompositeUrl(session);
    return session.photos.filter((p) => {
      if (!p) return false;
      const isComp =
        p.isComposite ||
        (p.filename && p.filename.includes("_composite_")) ||
        (p.url && p.url.includes("_composite_")) ||
        (compUrl && p.url === compUrl);
      return !isComp;
    });
  };

  // Choice items for print selection: Full Frame composite + all raw pose photos
  const getSessionChoiceItems = (session) => {
    if (!session) return [];
    const items = [];
    const compUrl = getCompositeUrl(session);
    if (compUrl) {
      items.push({
        id: 'composite',
        type: 'composite',
        label: 'Full Frame',
        url: compUrl,
        filename: `composite_${session.id ? String(session.id).slice(0, 8) : 'session'}.jpg`,
        isComposite: true
      });
    }
    const rawPoses = getRawPoses(session);
    rawPoses.forEach((p, idx) => {
      const pUrl = p?.url || (typeof p === 'string' ? p : null);
      if (pUrl) {
        items.push({
          id: `pose_${idx}`,
          poseIndex: idx,
          type: 'pose',
          label: `Foto #${idx + 1}`,
          url: pUrl,
          filename: p.filename || `pose_${idx + 1}.jpg`,
          size: p.size,
          isComposite: false,
          photoObj: p
        });
      }
    });
    return items;
  };

  const handleOpenPreview = (session, initialIndex = 0) => {
    setPreviewPhoto(session);
    setPreviewActiveIndex(initialIndex);
    setPrintStatus(null);
    setPrintMode("frame");
    setFullFrameCopies(1);
    setItemCopies({});
    const choices = getSessionChoiceItems(session);
    setSelectedPoseIndices(choices.length > 0 ? choices.map((_, i) => i) : [0]);
  };

  const previewItems = useMemo(() => {
    if (!previewPhoto) return [];
    const items = [];
    const compUrl = getCompositeUrl(previewPhoto);
    const meta = previewPhoto?.templateConfig?.renderMetadata || previewPhoto?.renderMetadata;
    const hasLiveFrame = Boolean(meta?.frameUrl && Array.isArray(meta?.slots) && meta.slots.length > 0);
    if (compUrl || hasLiveFrame) {
      items.push({
        type: 'composite',
        label: 'Full Frame',
        url: compUrl || meta?.frameUrl,
        filename: `composite_${previewPhoto.id ? String(previewPhoto.id).slice(0, 8) : 'session'}.jpg`,
        isComposite: true
      });
    }
    if (Array.isArray(previewPhoto.photos)) {
      const rawPoses = getRawPoses(previewPhoto);
      rawPoses.forEach((p, idx) => {
        const pUrl = p?.url || (typeof p === 'string' ? p : null);
        if (pUrl) {
          items.push({
            type: 'pose',
            label: `Pose ${idx + 1}`,
            url: pUrl,
            filename: p.filename || `pose_${idx + 1}.jpg`,
            size: p.size,
            isPose: true,
            photoObj: p
          });
        }
      });
    }
    return items;
  }, [previewPhoto]);

  const activePreviewItem = previewItems[previewActiveIndex] || previewItems[0];
  const activeImageUrl = activePreviewItem?.url ? resolveApiUrl(activePreviewItem.url) : '';

  const showToast = (msg, duration = 3000) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, duration);
  };

  const fetchSessions = async (targetEventId = selectedEventFilter) => {
    try {
      setIsLoading(true);
      setErrorMessage(null);
      let queryUrl = '/api/sessions';
      const safeEventId = typeof targetEventId === 'string' ? targetEventId.trim() : '';
      if (safeEventId !== '') {
        queryUrl += `?eventId=${encodeURIComponent(safeEventId)}`;
      }
      const url = resolveApiUrl(queryUrl);
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Gagal memuat sesi (HTTP ${res.status})`);
      }
      const data = await res.json();
      if (data && Array.isArray(data.sessions)) {
        setSessions(data.sessions);
      } else {
        setSessions([]);
      }
    } catch (err) {
      console.error('Error fetching sessions:', err);
      setErrorMessage(err.message || 'Gagal memuat riwayat sesi foto');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchSessions(selectedEventFilter);
    }
  }, [isOpen, selectedEventFilter]);

  // Handle ESC key to close modals
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (isPrintChoiceOpen) {
          setIsPrintChoiceOpen(false);
        } else if (previewPhoto) {
          setPreviewPhoto(null);
        } else if (qrModalData) {
          setQrModalData(null);
        } else if (deleteConfirmSession) {
          setDeleteConfirmSession(null);
        } else if (isOpen) {
          onClose?.();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, previewPhoto, qrModalData, deleteConfirmSession, isPrintChoiceOpen, onClose]);

  // Filtered sessions
  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      const matchSearch =
        !searchQuery ||
        s.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (s.photos && s.photos.some((p) => p.filename && p.filename.toLowerCase().includes(searchQuery.toLowerCase())));

      if (!matchSearch) return false;

      if (filterPeriod === 'today') {
        const d = new Date(s.createdAt);
        const today = new Date();
        return (
          d.getDate() === today.getDate() &&
          d.getMonth() === today.getMonth() &&
          d.getFullYear() === today.getFullYear()
        );
      }
      if (filterPeriod === 'week') {
        const d = new Date(s.createdAt);
        const now = new Date();
        const diffDays = (now - d) / (1000 * 60 * 60 * 24);
        return diffDays <= 7;
      }
      return true;
    });
  }, [sessions, searchQuery, filterPeriod]);

  // Core Print Execution Handler (Full Frame vs Foto Saja)
  const handleExecutePrint = async (session, mode = 'frame', overrideIndices = null, forcedPhotoUrl = null) => {
    // Concurrency guard: ignore duplicate calls while active print job is running
    if (isPrintingRef.current) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('Proses cetak sedang berlangsung, panggilan ganda diabaikan.');
      }
      return;
    }

    const targetSession = session || previewPhoto || printChoiceSession;
    if (!targetSession) return;
    const sessId = targetSession.id;
    const activeIndices = overrideIndices !== null ? overrideIndices : selectedPoseIndices;

    const printJobs = [];
    if (forcedPhotoUrl) {
      printJobs.push({ url: resolveApiUrl(forcedPhotoUrl), copies: 1 });
    } else if (mode === 'frame') {
      const composite = getCompositeUrl(targetSession) || targetSession.photos?.[0]?.url;
      if (composite) {
        printJobs.push({ url: resolveApiUrl(composite), copies: fullFrameCopies });
      }
    } else {
      const choiceItems = getSessionChoiceItems(targetSession);
      const targetIndices = activeIndices.length > 0 ? activeIndices : choiceItems.map((_, i) => i);
      targetIndices.forEach((idx) => {
        const item = choiceItems[idx];
        const pUrl = item?.url;
        if (pUrl) {
          printJobs.push({ url: resolveApiUrl(pUrl), copies: itemCopies[idx] || 1 });
        }
      });
    }

    if (printJobs.length === 0) {
      showToast('⚠️ URL foto tidak tersedia untuk dicetak');
      return;
    }

    const totalSheetsToPrint = printJobs.reduce((sum, job) => sum + job.copies, 0);

    isPrintingRef.current = true;
    printCancelRef.current = false;
    printProgressInfoRef.current = { currentSheet: 1, totalSheets: 1 };
    setIsPrinting(true);
    setPrintStatus('Menyiapkan lembar cetak...');
    setPrintStatusMap((prev) => ({ ...prev, [sessId]: 'printing' }));

    // 1. Live server fetch to ensure latest printer configuration is always applied
    let freshServerConfig = null;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1200);
      const res = await fetch(`/api/config/landing?t=${Date.now()}`, {
        signal: controller.signal,
        headers: { 'Cache-Control': 'no-cache' }
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        freshServerConfig = data?.config || data;
        if (freshServerConfig && typeof window !== 'undefined' && window.localStorage) {
          try {
            window.localStorage.setItem('photobooth_landing_config', JSON.stringify(freshServerConfig));
          } catch (_) {}
        }
      }
    } catch (_) {}

    // 2. Read local storage cache
    let storedConfig = {};
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        storedConfig = JSON.parse(window.localStorage.getItem('photobooth_landing_config') || '{}');
      } catch (e) {}
    }

    // Priority: freshServerConfig > storedConfig > printerConfig (props)
    const effectiveConfig = {
      ...(printerConfig || {}),
      ...storedConfig,
      ...(freshServerConfig || {})
    };
    const printMethod = effectiveConfig.printMethod || (bluetoothPrinter.isConnected ? 'bluetooth' : 'kiosk');
    // Safety clamp: copies can only be between 1 and 3 to prevent runaway printing
    const copies = Math.min(Math.max(1, Number(effectiveConfig.printCopies) || 1), 3);
    const printerName = effectiveConfig.printerName || 'Niimbot 4R Photo Printer';

    try {
      // 1. Bluetooth printer
      if (printMethod === 'bluetooth') {
        if (!bluetoothPrinter.isConnected && typeof navigator !== 'undefined' && navigator.bluetooth) {
          setPrintStatus('Menyambungkan printer Bluetooth...');
          await bluetoothPrinter.connect();
        }

        const btDensity = Number(effectiveConfig.bluetoothDensity ?? 1);
        const btBrightness = Number(effectiveConfig.bluetoothBrightness ?? 0);
        const btContrast = Number(effectiveConfig.bluetoothContrast ?? 1.10);
        const btGamma = Number(effectiveConfig.bluetoothGamma ?? 1.15);
        const btDither = effectiveConfig.bluetoothDither || 'atkinson';
        const btSharpen = effectiveConfig.bluetoothSharpen !== false;
        const btLabelSize = effectiveConfig.bluetoothLabelSize || '50x50';
        const btLabelWidthMm = Number(effectiveConfig.bluetoothLabelWidthMm ?? 50);
        const btLabelHeightMm = btLabelSize === 'continuous' ? 0 : Number(effectiveConfig.bluetoothLabelHeightMm ?? 50);
        const btLabelType = Number(effectiveConfig.bluetoothLabelType ?? (btLabelHeightMm <= 0 ? 3 : 1));
        const btMarginMm = Number(effectiveConfig.bluetoothMarginMm ?? 0);
        const btFitMode = effectiveConfig.bluetoothFitMode || 'fit';
        const btAutoRotate = effectiveConfig.bluetoothAutoRotate !== false;
        const btOrientation = effectiveConfig.printOrientation || 'portrait';

        console.log('🖨️ [Print Execution: SessionManager] Output Params:', {
          source: freshServerConfig ? 'Server Live Fetch' : (storedConfig.bluetoothBrightness !== undefined ? 'LocalStorage' : 'Prop/Default'),
          preset: effectiveConfig.bluetoothBrightnessPreset,
          density: btDensity,
          brightness: btBrightness,
          contrast: btContrast,
          gamma: btGamma,
          dither: btDither,
          sharpen: btSharpen,
          labelSize: `${btLabelWidthMm}x${btLabelHeightMm}mm`,
          orientation: btOrientation
        });

        printProgressInfoRef.current = { currentSheet: 1, totalSheets: totalSheetsToPrint };
        setPrintStatus(`Mencetak via Bluetooth (${totalSheetsToPrint} lembar)...`);
        let sheetCounter = 0;
        for (let i = 0; i < printJobs.length; i++) {
          const job = printJobs[i];
          for (let c = 0; c < job.copies; c++) {
            if (printCancelRef.current) {
              throw new Error('Pencetakan dibatalkan oleh pengguna.');
            }
            sheetCounter++;
            printProgressInfoRef.current = { currentSheet: sheetCounter, totalSheets: totalSheetsToPrint };
            setPrintStatus(`Mencetak lembar ${sheetCounter} dari ${totalSheetsToPrint}...`);
            await bluetoothPrinter.printImage(job.url, {
              printerModelPreset: effectiveConfig.printerModelPreset || undefined,
              labelType: btLabelType,
              density: btDensity,
              brightness: btBrightness,
              contrast: btContrast,
              gamma: btGamma,
              ditherMethod: btDither,
              sharpen: btSharpen,
              labelWidthMm: btLabelWidthMm,
              labelHeightMm: btLabelHeightMm,
              marginMm: btMarginMm,
              fitMode: btFitMode,
              autoRotate: btAutoRotate,
              orientation: btOrientation,
              onProgress: (statusMsg) => {
                if (!printCancelRef.current) {
                  setPrintStatus(`Lembar ${sheetCounter}/${totalSheetsToPrint}: ${statusMsg}`);
                }
              }
            });
            if (printCancelRef.current) {
              throw new Error('Pencetakan dibatalkan oleh pengguna.');
            }
            if (sheetCounter < totalSheetsToPrint) {
              await new Promise((r) => setTimeout(r, 600));
            }
          }
        }
        setPrintStatus('Berhasil dicetak via Bluetooth! ✅');
        setPrintStatusMap((prev) => ({ ...prev, [sessId]: 'success' }));
        showToast('✅ Berhasil dicetak via Bluetooth!');
        setTimeout(() => {
          setPrintStatus(null);
          setPrintStatusMap((prev) => ({ ...prev, [sessId]: null }));
        }, 3000);
        return;
      }

      // 2. Browser print method
      if (printMethod === 'browser') {
        printProgressInfoRef.current = { currentSheet: 1, totalSheets: totalSheetsToPrint };
        setPrintStatus(`Menyiapkan ${totalSheetsToPrint} lembar untuk dialog browser...`);

        const printed = await printWithBrowserDialog(printJobs, {
          isCancelled: () => printCancelRef.current,
          onBeforeOpenDialog: () => {
            setIsPrinting(false);
          }
        });

        if (printCancelRef.current) {
          throw new Error('Pencetakan dibatalkan oleh pengguna.');
        }

        if (printed) {
          setPrintStatus('Jendela cetak peramban dibuka ✅');
          setPrintStatusMap((prev) => ({ ...prev, [sessId]: 'success' }));
          showToast('✅ Jendela cetak peramban dibuka!');
        } else {
          setPrintStatus('Dialog cetak peramban tidak tersedia ❌');
          setPrintStatusMap((prev) => ({ ...prev, [sessId]: 'error' }));
          showToast('❌ Dialog cetak peramban tidak tersedia');
        }

        setTimeout(() => {
          setPrintStatus(null);
          setPrintStatusMap((prev) => ({ ...prev, [sessId]: null }));
        }, 3000);
        return;
      }

      // 3. Direct Local Photobooth Agent or Server Kiosk /api/print endpoint
      setPrintStatus(
        printJobs.length > 1 || totalSheetsToPrint > 1
          ? `Mengirim perintah cetak (${totalSheetsToPrint} lembar)...`
          : 'Mengirim perintah cetak...'
      );
      printProgressInfoRef.current = { currentSheet: 1, totalSheets: printJobs.length };
      let localAgentBase = '';
      try {
        localAgentBase = (window.localStorage.getItem('photobooth:localAgentUrl') || '').trim().replace(/\/+$/, '');
      } catch {}
      const useDirectLocalPrint = printMethod === 'agent' && Boolean(localAgentBase);
      const printEndpoint = useDirectLocalPrint
        ? `${localAgentBase}/api/print`
        : resolveApiUrl('/api/print');
      for (let i = 0; i < printJobs.length; i++) {
        const job = printJobs[i];
        if (printCancelRef.current) {
          throw new Error('Pencetakan dibatalkan oleh pengguna.');
        }
        printProgressInfoRef.current = { currentSheet: i + 1, totalSheets: printJobs.length };
        const res = await fetch(printEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: targetSession.id,
            printMethod,
            copies: job.copies,
            imageUrl: job.url,
            imageDataUrl: job.url,
            printerName,
            paperSize: printerConfig.paperSize || '4R',
            orientation: printerConfig.printOrientation || 'portrait'
          })
        });

        if (!res.ok) {
          throw new Error(`Gagal mengirim job cetak (HTTP ${res.status})`);
        }
      }

      setPrintStatus('Perintah cetak berhasil dikirim ke printer! ✅');
      setPrintStatusMap((prev) => ({ ...prev, [sessId]: 'success' }));
      showToast('✅ Perintah cetak berhasil dikirim ke printer!');
      setTimeout(() => {
        setPrintStatus(null);
        setPrintStatusMap((prev) => ({ ...prev, [sessId]: null }));
      }, 3000);
    } catch (err) {
      console.error('Error printing:', err);
      if (printCancelRef.current || err?.message?.includes('dibatalkan')) {
        setPrintStatus('Pencetakan dibatalkan.');
        showToast('ℹ️ Pencetakan dibatalkan');
        setPrintStatusMap((prev) => ({ ...prev, [sessId]: null }));
        setTimeout(() => {
          setPrintStatus(null);
        }, 2000);
      } else {
        setPrintStatus(`Gagal mencetak: ${err.message} ❌`);
        setPrintStatusMap((prev) => ({ ...prev, [sessId]: 'error' }));
        showToast(`❌ Gagal mencetak: ${err.message}`);
        setTimeout(() => {
          setPrintStatus(null);
          setPrintStatusMap((prev) => ({ ...prev, [sessId]: null }));
        }, 4000);
      }
    } finally {
      isPrintingRef.current = false;
      setIsPrinting(false);
    }
  };

  // Action: Print Ulang (triggers 1:1 Print Choice Modal)
  const handleReprint = async (session, specificPhotoUrl = null) => {
    if (specificPhotoUrl) {
      return handleExecutePrint(session, 'raw', [0], specificPhotoUrl);
    }
    const choices = getSessionChoiceItems(session);
    setPrintChoiceSession(session);
    setPrintMode('frame');
    setFullFrameCopies(1);
    setItemCopies({});
    setSelectedPoseIndices(choices.length > 0 ? choices.map((_, i) => i) : [0]);
    setIsPrintChoiceOpen(true);
  };

  // Action: Download Ulang
  const handleDownload = (session, specificPhoto = null) => {
    const target = specificPhoto || session.photos?.[0];
    const fileUrl = target?.apiDownloadUrl || target?.url || session.compositeUrl;
    if (!fileUrl) {
      showToast('⚠️ URL file tidak ditemukan');
      return;
    }

    const downloadUrl = resolveApiUrl(fileUrl);
    const filename = target?.filename || `photobooth_${session.id}.jpg`;

    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = filename;
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    showToast(`📥 Mengunduh file ${filename}...`);
  };

  // Action: Kirim Link QR Ulang
  const generateCompositeForSession = async (session) => {
    const meta = session?.templateConfig?.renderMetadata || session?.renderMetadata;
    const slots = Array.isArray(meta?.slots) ? meta.slots : null;
    if (!meta?.frameUrl || !slots || slots.length === 0) return null;

    const rawPoses = getRawPoses(session);
    const orderedUrls = Array.isArray(meta?.photoOrder)
      ? meta.photoOrder.map((idx) => rawPoses[idx]?.url).filter(Boolean)
      : rawPoses.map((p) => p?.url).filter(Boolean);
    if (orderedUrls.length === 0) return null;

    const cw = meta.canvasWidth || 1200;
    const ch = meta.canvasHeight || 1800;
    const customFrame = {
      id: meta.frameId || 'session-frame',
      imageUrl: resolveApiUrl(meta.frameUrl),
      canvasWidth: cw,
      canvasHeight: ch,
      layerMode: meta.layerMode || 'overlay',
      slots: slots.map((s, idx) => ({
        id: idx + 1,
        x: (s.x / 100) * cw,
        y: (s.y / 100) * ch,
        width: (s.width / 100) * cw,
        height: (s.height / 100) * ch,
        radius: s.radius || 0
      }))
    };

    const res = await composePhotosToFrame(
      orderedUrls.map((u) => resolveApiUrl(u)),
      {
        customFrame,
        frameColor: meta.frameColor || '#FFFFFF',
        filterPreset: meta.filter || 'original',
        slotTransforms: meta.slotTransforms || {}
      }
    );
    if (!res?.dataUrl) return null;

    const uploadRes = await fetch(resolveApiUrl('/api/photos/upload'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: res.dataUrl,
        sessionId: session.id,
        eventId: session.eventId || null,
        frameTemplate: session.frameTemplate || 'custom',
        photoCount: orderedUrls.length,
        isComposite: true
      })
    });
    if (!uploadRes.ok) return null;
    return await uploadRes.json();
  };

  const normalizeDownloadUrl = (raw) => {
    if (!raw || typeof window === 'undefined') return raw;
    try {
      const parsed = new URL(raw, window.location.origin);
      if (
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        return `${window.location.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
      return raw;
    } catch {
      return raw;
    }
  };

  const handleOpenQr = async (session) => {
    const primaryPhoto = session.photos?.[0];
    const existingComposite = getCompositeUrl(session);
    const existingCompFilename = existingComposite ? existingComposite.split('/').pop() : null;
    const rawFallbackUrl = existingCompFilename
      ? resolveApiUrl(`/download/${existingCompFilename}`)
      : (primaryPhoto?.downloadUrl || resolveApiUrl(`/download/${primaryPhoto?.filename || session.id}`));
    const fallbackDownloadUrl = normalizeDownloadUrl(rawFallbackUrl);

    setQrModalData({
      sessionId: session.id,
      downloadUrl: fallbackDownloadUrl,
      filename: existingCompFilename || primaryPhoto?.filename,
      qrCodeDataUri: null,
      isLoadingQr: true
    });

    try {
      const qrEndpoint = resolveApiUrl('/api/photos/qr-generate');
      const res = await fetch(qrEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: fallbackDownloadUrl })
      });
      if (res.ok) {
        const json = await res.json();
        setQrModalData((prev) => prev ? { ...prev, qrCodeDataUri: json.qrCodeDataUri, isLoadingQr: false } : null);
      } else {
        setQrModalData((prev) => prev ? { ...prev, isLoadingQr: false } : null);
      }
    } catch (err) {
      console.warn('Gagal generate QR:', err);
      setQrModalData((prev) => prev ? { ...prev, isLoadingQr: false } : null);
    }
  };

  // Action: Hapus Sesi & Foto
  const handleDeleteSession = async () => {
    if (!deleteConfirmSession) return;
    const sessId = deleteConfirmSession.id;

    try {
      setIsDeleting(true);
      const delUrl = resolveApiUrl(`/api/sessions/${sessId}`);
      const res = await fetch(delUrl, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error(`Gagal menghapus sesi (HTTP ${res.status})`);
      }

      setSessions((prev) => prev.filter((s) => s.id !== sessId));
      setDeleteConfirmSession(null);
      if (previewPhoto?.id === sessId) setPreviewPhoto(null);
      if (printChoiceSession?.id === sessId) setPrintChoiceSession(null);
      if (qrModalData?.sessionId === sessId) setQrModalData(null);

      showToast(`🗑️ Sesi ${sessId.slice(0, 8)}... dan foto berhasil dihapus permanen`);
    } catch (err) {
      console.error('Error deleting session:', err);
      showToast(`❌ Gagal menghapus: ${err.message}`);
    } finally {
      setIsDeleting(false);
    }
  };

  const copyToClipboard = (text) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      });
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Kelola Sesi Foto"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-2 sm:p-4 select-none"
    >
      <motion.div
        initial={{ scale: 0.98, opacity: 0, y: 10 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.98, opacity: 0, y: 10 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        className="relative flex flex-col w-full max-w-5xl h-[94vh] bg-white border border-zinc-200 rounded-2xl shadow-2xl overflow-hidden text-zinc-900"
      >
        {/* HEADER BAR */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 sm:px-6 sm:py-4 border-b border-zinc-200 bg-zinc-50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-zinc-100 border border-zinc-200 flex items-center justify-center text-zinc-800 shrink-0">
              <FolderArchive size={17} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-semibold text-zinc-900 tracking-tight truncate">
                  Kelola Sesi
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-zinc-500 whitespace-nowrap shrink-0">
                  {sessions.length} sesi
                </span>
              </div>
              <p className="hidden sm:block text-xs text-zinc-500 mt-0.5">
                Riwayat foto, cetak ulang, download, dan QR sesi.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fetchSessions()}
              disabled={isLoading}
              title="Refresh Data Sesi"
              className="p-2 rounded-lg bg-white hover:bg-zinc-100 border border-zinc-200 text-zinc-600 hover:text-zinc-900 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Kelola Sesi"
              className="p-2 rounded-lg bg-white hover:bg-zinc-100 border border-zinc-200 text-zinc-600 hover:text-zinc-900 shadow-xs transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* TOOLBAR: SEARCH & FILTERS */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-2.5 px-4 py-2 sm:px-6 sm:py-2.5 border-b border-zinc-200 bg-white text-xs shrink-0">
          {/* Search Box */}
          <div className="relative w-full sm:flex-1 sm:min-w-[180px] sm:max-w-md">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari ID sesi atau nama file..."
              className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-zinc-50 border border-zinc-200 text-zinc-900 placeholder-zinc-500 text-xs focus:outline-none focus:border-rose-600 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-800"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
            {/* Event Filter Dropdown */}
            {Array.isArray(events) && events.length > 0 && (
              <div className="relative flex-1 sm:flex-initial min-w-0">
                <label htmlFor="session-event-filter" className="sr-only">Filter Event</label>
                <select
                  id="session-event-filter"
                  value={selectedEventFilter}
                  onChange={(e) => setSelectedEventFilter(e.target.value)}
                  className="w-full sm:w-auto appearance-none pl-7 pr-6 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-[11px] font-medium text-zinc-800 focus:outline-none focus:border-rose-600 cursor-pointer truncate"
                >
                  <option value="">Semua Event</option>
                  {events.map((evt) => (
                    <option key={evt.id} value={evt.id}>
                      {evt.name || evt.slug || evt.id}
                    </option>
                  ))}
                </select>
                <Calendar size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
              </div>
            )}

            {/* Filter Period Tabs */}
            <div className="flex items-center gap-0.5 p-0.5 bg-zinc-50 rounded-lg border border-zinc-200 shrink-0">
              {[
                { id: 'all', label: 'Semua' },
                { id: 'today', label: 'Hari Ini' },
                { id: 'week', label: '7 Hari' }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterPeriod(tab.id)}
                  className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    filterPeriod === tab.id
                      ? 'bg-rose-600 text-white'
                      : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* SESSIONS LIST CONTAINER */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 custom-scrollbar bg-zinc-50/70">
          {isLoading && sessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-zinc-500 gap-3">
              <RefreshCw size={28} className="animate-spin text-rose-500" />
              <span className="text-xs font-medium">Memuat riwayat sesi foto dari server...</span>
            </div>
          ) : errorMessage ? (
            <div className="flex flex-col items-center justify-center h-64 text-zinc-500 gap-3">
              <AlertTriangle size={32} className="text-amber-400" />
              <p className="text-sm font-semibold text-zinc-700">{errorMessage}</p>
              <button
                type="button"
                onClick={() => fetchSessions()}
                className="px-4 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 text-xs font-bold transition-all"
              >
                Coba Lagi
              </button>
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-zinc-500 gap-3">
              <Camera size={36} className="text-zinc-600" />
              <p className="text-sm font-semibold text-zinc-500">
                {searchQuery || filterPeriod !== 'all'
                  ? 'Tidak ada sesi yang cocok dengan filter pencarian.'
                  : 'Belum ada riwayat sesi foto tersimpan.'}
              </p>
              {(searchQuery || filterPeriod !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterPeriod('all');
                    setSelectedEventFilter('');
                  }}
                  className="text-xs text-rose-600 hover:text-rose-700 underline font-semibold"
                >
                  Reset Filter
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
              {filteredSessions.map((session) => {
                const primaryPhoto = session.photos?.[0];
                const compositeUrl = session.compositeUrl || primaryPhoto?.url;
                const photoCount = Array.isArray(session.photos) ? session.photos.length : 0;
                const printStatus = printStatusMap[session.id];

                return (
                  <motion.div
                    key={session.id}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex flex-col justify-between bg-white hover:bg-zinc-100 border border-zinc-200 hover:border-zinc-300 rounded-2xl p-3.5 transition-all shadow-md group"
                  >
                    <div>
                      {/* Thumbnail Container */}
                      <div
                        onClick={() => handleOpenPreview(session, 0)}
                        className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-white border border-zinc-200 mb-3 cursor-pointer group-hover:border-rose-500/50 transition-all flex items-center justify-center"
                      >
                        {compositeUrl || primaryPhoto?.url ? (
                          <img
                            src={resolveApiUrl(compositeUrl || primaryPhoto?.url)}
                            alt={`Sesi ${session.id}`}
                            className="w-full h-full object-contain group-hover:scale-102 transition-transform duration-200"
                            loading="lazy"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center text-zinc-500 gap-1.5">
                            <ImageIcon size={24} />
                            <span className="text-[10px] font-semibold">Tidak ada gambar</span>
                          </div>
                        )}

                        {/* Badges */}
                        <div className="absolute top-2 left-2 flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-xs text-[10px] font-bold text-white border border-white/10 flex items-center gap-1">
                            <Layers size={10} className="text-rose-600" />
                            <span>{photoCount} Pose</span>
                          </span>
                          {session.compositeUrl && (
                            <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/80 text-[9px] font-extrabold text-white">
                              Composite
                            </span>
                          )}
                          {session.eventId && (
                            <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/80 text-[9px] font-bold text-white flex items-center gap-1">
                              <Calendar size={9} />
                              <span>{events.find((e) => e.id === session.eventId)?.name || 'Event'}</span>
                            </span>
                          )}
                        </div>

                        {/* Hover Overlay */}
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                          <span className="px-3 py-1.5 rounded-xl bg-white/90 text-zinc-900 text-xs font-bold flex items-center gap-1 shadow-lg">
                            <Eye size={13} />
                            <span>Lihat Detail</span>
                          </span>
                        </div>
                      </div>

                      {/* Session Info */}
                      <div className="mb-3">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-mono text-xs font-bold text-zinc-900 truncate max-w-[170px]">
                            {session.id}
                          </span>
                          <span className="text-[10px] text-zinc-500 flex items-center gap-1">
                            <Clock size={11} />
                            <span>{formatDateIndo(session.createdAt)}</span>
                          </span>
                        </div>

                        {primaryPhoto?.filename && (
                          <div className="text-[10px] font-mono text-zinc-500 truncate mt-1">
                            {primaryPhoto.filename}
                          </div>
                        )}
                      </div>

                      {/* 5 ACTION BUTTONS */}
                      <div className="grid grid-cols-5 gap-1.5 pt-2 border-t border-zinc-200">
                        {/* 1. Preview Ulang */}
                        <button
                          type="button"
                          onClick={() => handleOpenPreview(session, 0)}
                          title="Preview Ulang Resolusi Penuh"
                          className="flex flex-col items-center justify-center p-2 rounded-xl bg-white hover:bg-zinc-100 border border-zinc-200 text-zinc-700 hover:text-zinc-900 shadow-xs transition-all cursor-pointer"
                        >
                          <Eye size={15} className="text-cyan-600 mb-0.5" />
                          <span className="text-[9px] font-semibold">Preview</span>
                        </button>

                        {/* 2. Print Ulang (triggers 1:1 Print Choice Modal) */}
                        <button
                          type="button"
                          onClick={() => handleReprint(session)}
                          disabled={printStatus === 'printing'}
                          title="Print Ulang Foto"
                          className={`flex flex-col items-center justify-center p-2 rounded-xl border shadow-xs transition-all cursor-pointer ${
                            printStatus === 'printing'
                              ? 'bg-rose-50 border-rose-200 text-rose-700 animate-pulse'
                              : printStatus === 'success'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-white hover:bg-zinc-100 border-zinc-200 text-zinc-700 hover:text-zinc-900'
                          }`}
                        >
                          {printStatus === 'printing' ? (
                            <RefreshCw size={15} className="text-rose-600 animate-spin mb-0.5" />
                          ) : (
                            <Printer size={15} className="text-emerald-600 mb-0.5" />
                          )}
                          <span className="text-[9px] font-semibold">
                            {printStatus === 'printing' ? 'Cetak...' : 'Print'}
                          </span>
                        </button>

                        {/* 3. Download Ulang */}
                        <button
                          type="button"
                          onClick={() => handleDownload(session)}
                          title="Unduh Foto ke Perangkat"
                          className="flex flex-col items-center justify-center p-2 rounded-xl bg-white hover:bg-zinc-100 border border-zinc-200 text-zinc-700 hover:text-zinc-900 shadow-xs transition-all cursor-pointer"
                        >
                          <Download size={15} className="text-amber-600 mb-0.5" />
                          <span className="text-[9px] font-semibold">Unduh</span>
                        </button>

                        {/* 4. Kirim Link QR Ulang */}
                        <button
                          type="button"
                          onClick={() => handleOpenQr(session)}
                          title="Kirim / Tampilkan QR Code & Link"
                          className="flex flex-col items-center justify-center p-2 rounded-xl bg-white hover:bg-zinc-100 border border-zinc-200 text-zinc-700 hover:text-zinc-900 shadow-xs transition-all cursor-pointer"
                        >
                          <QrCode size={15} className="text-purple-600 mb-0.5" />
                          <span className="text-[9px] font-semibold">QR Link</span>
                        </button>

                        {/* 5. Hapus Foto */}
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmSession(session)}
                          title="Hapus Sesi & Foto dari Server"
                          className="flex flex-col items-center justify-center p-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-600 hover:text-rose-700 shadow-xs transition-all cursor-pointer"
                        >
                          <Trash2 size={15} className="mb-0.5" />
                          <span className="text-[9px] font-semibold">Hapus</span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>

        {/* FOOTER BAR */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-zinc-200 bg-zinc-50 text-xs text-zinc-500 shrink-0">
          <div className="flex items-center gap-2">
            <HardDrive size={14} className="text-rose-600" />
            <span>Folder Penyimpanan: <code className="text-rose-700 font-mono">server/uploads/photos/</code></span>
          </div>

          <div className="flex items-center gap-3">
            <span>Total: <strong className="text-zinc-900">{filteredSessions.length}</strong> sesi</span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-xl bg-white hover:bg-zinc-100 border border-zinc-300 text-zinc-800 shadow-xs font-bold text-xs transition-all cursor-pointer"
            >
              Selesai
            </button>
          </div>
        </div>
      </motion.div>

      {/* ============================================================== */}
      {/* 1:1 PREVIEW MODAL (IDENTICAL TO PREVIEW RESULT POST-PHOTO)     */}
      {/* ============================================================== */}
      <AnimatePresence>
        {previewPhoto && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Preview Foto Resolusi Penuh"
            className="fixed inset-0 z-[9999] flex flex-col items-center justify-between h-full h-[100dvh] max-h-[100dvh] w-full bg-zinc-50 text-zinc-800 p-2.5 sm:p-4 md:p-6 select-none overflow-hidden animate-fade-in"
          >
            {/* 0: Top Header Matching PreviewResult */}
            <div className="w-full max-w-4xl flex items-center justify-between pt-0.5 pb-1 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-zinc-100 border border-zinc-200 text-zinc-700 text-xs font-bold transition-all shadow-2xs cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>Kembali</span>
              </button>

              <div className="text-center flex flex-col items-center">
                <h2 className="text-lg sm:text-xl font-extrabold text-zinc-900 mb-0.5">
                  Hasil Fotomu Siap! 🎉
                </h2>
                <p className="text-zinc-500 text-xs">
                  Cetak langsung atau scan QR code untuk menyimpan di ponsel.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="w-8 h-8 rounded-full bg-white hover:bg-rose-50 hover:text-rose-600 text-zinc-500 border border-zinc-200 flex items-center justify-center transition-colors cursor-pointer shadow-2xs"
                title="Tutup Preview"
              >
                <X size={16} />
              </button>
            </div>

            {/* 1: Frame Preview (Full frame composite) */}
            <div className="h-[66vh] sm:h-[72vh] md:h-[75vh] w-full flex flex-col items-center justify-center my-auto shrink overflow-hidden">
              <div className="flex-1 flex items-center justify-center w-full min-h-0 overflow-hidden">
                {activeImageUrl ? (
                  <img
                    src={activeImageUrl}
                    alt={activePreviewItem?.label || "Hasil Fotomu Siap!"}
                    className="h-full max-h-full w-auto max-w-[94vw] object-contain block rounded-2xl shadow-xl border border-zinc-200/80"
                  />
                ) : (
                  <div className="py-16 px-6 flex flex-col items-center justify-center text-center text-zinc-500 gap-3">
                    <div className="w-16 h-16 rounded-2xl bg-zinc-200/80 flex items-center justify-center text-zinc-500">
                      <ImageIcon size={32} />
                    </div>
                    <p className="text-sm font-bold text-zinc-700">Belum Ada File Foto</p>
                    <p className="text-xs text-zinc-500 max-w-xs">
                      Sesi ini belum memiliki file foto atau hasil komposit pada storage server.
                    </p>
                  </div>
                )}
              </div>

              {/* Pose switcher tabs if session has multiple items */}
              {previewItems.length > 1 && (
                <div className="flex items-center justify-center gap-1.5 mt-2 overflow-x-auto max-w-full px-2 py-1">
                  {previewItems.map((item, idx) => {
                    const isSelected = (previewActiveIndex === idx) || (!previewItems[previewActiveIndex] && idx === 0);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setPreviewActiveIndex(idx)}
                        className={`px-3 py-1 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-rose-500 text-white shadow-xs'
                            : 'bg-white hover:bg-zinc-100 text-zinc-600 border border-zinc-200'
                        }`}
                      >
                        {item.type === 'composite' ? <Layers size={13} /> : <ImageIcon size={13} />}
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2: printStatus Message (Matching PreviewResult) */}
            {printStatus && (
              <div className={`mt-1 flex items-center gap-1.5 font-semibold text-xs px-3 py-1 rounded-lg border animate-fade-in text-center shrink-0 ${
                printStatus.toLowerCase().includes('error') || printStatus.toLowerCase().includes('gagal')
                  ? 'text-rose-700 bg-rose-50 border-rose-200'
                  : printStatus.includes('...') || printStatus.toLowerCase().includes('proses') || printStatus.toLowerCase().includes('mengirim')
                  ? 'text-purple-700 bg-purple-50 border-purple-200'
                  : 'text-emerald-700 bg-emerald-50 border-emerald-200'
              }`}>
                {printStatus.toLowerCase().includes('error') || printStatus.toLowerCase().includes('gagal') ? (
                  <AlertCircle size={14} className="shrink-0 text-rose-600" />
                ) : printStatus.includes('...') || printStatus.toLowerCase().includes('proses') || printStatus.toLowerCase().includes('mengirim') ? (
                  <Loader2 size={14} className="shrink-0 animate-spin text-purple-600" />
                ) : (
                  <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
                )}
                <span>{printStatus}</span>
              </div>
            )}

            {/* 3: Action Buttons (1:1 with PreviewResult) */}
            <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 mt-1 sm:mt-2 w-full max-w-xl shrink-0">
              <button
                onClick={() => {
                  setPrintMode('frame');
                  const rawPoses = getRawPoses(previewPhoto);
                  setSelectedPoseIndices(rawPoses.length > 0 ? rawPoses.map((_, i) => i) : [0]);
                  setIsPrintChoiceOpen(true);
                }}
                disabled={isPrinting || (!previewPhoto.compositeUrl && (!previewPhoto.photos || previewPhoto.photos.length === 0))}
                type="button"
                className="flex-1 min-w-[140px] whitespace-nowrap py-2 sm:py-2.5 px-3 sm:px-4 bg-zinc-100 hover:bg-white disabled:opacity-40 text-zinc-900 font-bold rounded-xl shadow-xs flex items-center justify-center gap-1.5 text-xs sm:text-sm transition-colors cursor-pointer active:scale-98"
              >
                <Printer size={15} className="shrink-0" />
                <span>Print Foto</span>
              </button>

              <button
                onClick={() => handleOpenQr(previewPhoto)}
                type="button"
                className="flex-1 min-w-[145px] whitespace-nowrap py-2 sm:py-2.5 px-3 sm:px-4 bg-rose-500 hover:bg-rose-600 disabled:opacity-40 text-white font-bold rounded-xl shadow-xs flex items-center justify-center gap-1.5 text-xs sm:text-sm transition-colors cursor-pointer active:scale-98"
              >
                <QrCode size={15} className="shrink-0" />
                <span>Download (QR)</span>
              </button>

              <button
                onClick={() => setPreviewPhoto(null)}
                type="button"
                className="w-full sm:w-auto min-w-[130px] whitespace-nowrap py-2 sm:py-2.5 px-3 sm:px-4 bg-white hover:bg-zinc-50 text-zinc-700 font-semibold rounded-xl border border-zinc-200 shadow-xs flex items-center justify-center gap-1 text-xs sm:text-sm transition-colors cursor-pointer active:scale-98"
              >
                <ArrowLeft size={14} className="text-zinc-500 shrink-0" />
                <span>Kembali ke Daftar</span>
              </button>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* ============================================================== */}
      {/* PRINT CHOICE MODAL (FULL FRAME VS FOTO SAJA)                   */}
      {/* ============================================================== */}
      {isPrintChoiceOpen && (previewPhoto || printChoiceSession) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pilihan Cetak Foto"
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-zinc-50 backdrop-blur-xs p-3 sm:p-4 animate-fade-in select-none"
          onClick={() => setIsPrintChoiceOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-zinc-100 overflow-hidden flex flex-col max-h-[90vh] animate-scale-up text-zinc-800"
          >
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-zinc-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white text-white flex items-center justify-center shadow-xs">
                  <Printer size={18} />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-zinc-900 leading-tight">
                    Pilihan Cetak Foto
                  </h3>
                  <p className="text-[11px] sm:text-xs text-zinc-500 mt-0.5">
                    Pilih format lembar yang ingin dicetak:
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPrintChoiceOpen(false)}
                className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-500 hover:text-zinc-800 flex items-center justify-center text-sm font-bold transition-colors cursor-pointer"
                title="Tutup dialog"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 custom-scrollbar">
              {/* Opsi Kartu Mode Cetak */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* Mode: Full Frame */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setPrintMode('frame')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setPrintMode('frame');
                    }
                  }}
                  className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer relative flex flex-col justify-between ${
                    printMode === 'frame'
                      ? 'border-rose-500 bg-rose-50/70 shadow-sm ring-2 ring-rose-400/30'
                      : 'border-zinc-200 bg-zinc-50/60 hover:border-zinc-300 hover:bg-zinc-50'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                      printMode === 'frame' ? 'bg-rose-500 text-white' : 'bg-zinc-200 text-zinc-600'
                    }`}>
                      <Layers size={16} />
                    </div>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                      printMode === 'frame' ? 'border-rose-500 bg-rose-500 text-white' : 'border-zinc-300'
                    }`}>
                      {printMode === 'frame' && <Check size={11} strokeWidth={3} />}
                    </div>
                  </div>
                  <div>
                    <div className="font-extrabold text-xs sm:text-sm text-zinc-900">Full Frame</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                      Cetak lengkap desain frame, dekorasi & teks
                    </div>
                  </div>
                  <div
                    className="mt-2.5 pt-2 border-t border-zinc-200/80 flex items-center justify-between text-[10px]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="font-semibold text-zinc-500">Salinan (Copies):</span>
                    <div className="flex items-center gap-1 bg-white border border-zinc-200 rounded-lg p-0.5 shadow-2xs">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFullFrameCopies((prev) => Math.max(1, prev - 1));
                        }}
                        className="w-6 h-6 rounded flex items-center justify-center bg-zinc-100 hover:bg-zinc-200 text-zinc-700 font-bold text-xs cursor-pointer active:scale-95 transition-all"
                        title="Kurangi lembar"
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min="1"
                        max="10"
                        value={fullFrameCopies}
                        onChange={(e) => {
                          e.stopPropagation();
                          const val = Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 1));
                          setFullFrameCopies(val);
                        }}
                        className="w-7 text-center text-xs sm:text-sm font-extrabold text-zinc-800 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFullFrameCopies((prev) => Math.min(10, prev + 1));
                        }}
                        className="w-6 h-6 rounded flex items-center justify-center bg-zinc-100 hover:bg-zinc-200 text-zinc-700 font-bold text-xs cursor-pointer active:scale-95 transition-all"
                        title="Tambah lembar"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                {/* Mode: Custom (Pilih Lembar) */}
                <button
                  type="button"
                  onClick={() => {
                    setPrintMode('custom');
                    const currentSess = previewPhoto || printChoiceSession;
                    const choiceItems = getSessionChoiceItems(currentSess);
                    setSelectedPoseIndices(choiceItems.map((_, i) => i));
                  }}
                  className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer relative flex flex-col justify-between ${
                    printMode === 'custom' || printMode === 'raw'
                      ? 'border-rose-500 bg-rose-50/70 shadow-sm ring-2 ring-rose-400/30'
                      : 'border-zinc-200 bg-zinc-50/60 hover:border-zinc-300 hover:bg-zinc-50'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                      printMode === 'custom' || printMode === 'raw' ? 'bg-rose-500 text-white' : 'bg-zinc-200 text-zinc-600'
                    }`}>
                      <SlidersHorizontal size={16} />
                    </div>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                      printMode === 'custom' || printMode === 'raw' ? 'border-rose-500 bg-rose-500 text-white' : 'border-zinc-300'
                    }`}>
                      {(printMode === 'custom' || printMode === 'raw') && <Check size={11} strokeWidth={3} />}
                    </div>
                  </div>
                  <div>
                    <div className="font-extrabold text-xs sm:text-sm text-zinc-900">Custom (Pilih Lembar)</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                      Pilih bebas cetak foto dengan frame atau foto saja
                    </div>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-zinc-200/80 flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-zinc-500">Terpilih:</span>
                    <span className="font-extrabold text-rose-700 bg-rose-100/80 px-2 py-0.5 rounded-full">
                      {selectedPoseIndices.reduce((sum, idx) => sum + (itemCopies[idx] || 1), 0)} Lembar
                    </span>
                  </div>
                </button>
              </div>

              {/* Sub-section: Daftar Lembar untuk Pilihan Custom */}
              {(printMode === 'custom' || printMode === 'raw') && (
                (() => {
                  const currentSess = previewPhoto || printChoiceSession;
                  const choiceItems = getSessionChoiceItems(currentSess);
                  if (choiceItems.length === 0) return null;

                  return (
                    <div className="pt-2 border-t border-zinc-100 flex flex-col gap-2 animate-fade-in">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-zinc-700">
                          Pilih Lembar Cetak ({selectedPoseIndices.length} dari {choiceItems.length} terpilih):
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedPoseIndices.length === choiceItems.length) {
                              setSelectedPoseIndices([]);
                            } else {
                              setSelectedPoseIndices(choiceItems.map((_, i) => i));
                            }
                          }}
                          className="text-xs text-rose-600 hover:text-rose-700 font-bold hover:underline cursor-pointer"
                        >
                          {selectedPoseIndices.length === choiceItems.length ? 'Hapus Pilihan' : 'Pilih Semua'}
                        </button>
                      </div>

                      {/* Thumbnail grid */}
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-[32vh] overflow-y-auto p-1.5 bg-zinc-50 rounded-xl border border-zinc-200/80 custom-scrollbar">
                        {choiceItems.map((item, idx) => {
                          const isChecked = selectedPoseIndices.includes(idx);
                          const photoUrl = item?.url;
                          return (
                            <div
                              key={idx}
                              onClick={() => {
                                setSelectedPoseIndices((prev) =>
                                  prev.includes(idx)
                                    ? prev.filter((i) => i !== idx)
                                    : [...prev, idx].sort((a, b) => a - b)
                                );
                              }}
                              className={`group relative rounded-xl border-2 overflow-hidden cursor-pointer transition-all flex flex-col items-center bg-white shadow-2xs ${
                                isChecked
                                  ? 'border-rose-500 ring-2 ring-rose-400/40'
                                  : 'border-zinc-200 opacity-60 hover:opacity-100'
                              }`}
                            >
                              <div className="w-full aspect-[3/4] relative overflow-hidden bg-zinc-100">
                                <img
                                  src={resolveApiUrl(photoUrl)}
                                  alt={item.label}
                                  className="w-full h-full object-cover"
                                />
                                {/* Checkbox badge */}
                                <div className={`absolute top-1 right-1 w-5 h-5 rounded-md flex items-center justify-center transition-colors shadow-xs ${
                                  isChecked ? 'bg-rose-500 text-white' : 'bg-white/50 text-white/40 border border-white/60'
                                }`}>
                                  {isChecked ? <Check size={13} strokeWidth={3} /> : null}
                                </div>
                                {/* Frame badge if composite */}
                                {item.isComposite && (
                                  <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-bold text-white flex items-center gap-0.5">
                                    <Layers size={9} className="text-rose-600" />
                                    <span>Frame</span>
                                  </div>
                                )}
                              </div>
                              <div className="py-1.5 px-1.5 w-full text-center bg-white flex flex-col items-center">
                                <span className={`text-[11px] font-extrabold ${isChecked ? 'text-rose-600' : 'text-zinc-500'}`}>
                                  {item.label}
                                </span>
                                {/* Copies stepper per checked photo: borderless & larger touch targets */}
                                {isChecked && (
                                  <div
                                    className="mt-1 flex items-center justify-center gap-1.5"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setItemCopies((prev) => ({
                                          ...prev,
                                          [idx]: Math.max(1, (prev[idx] || 1) - 1)
                                        }));
                                      }}
                                      className="w-6 h-6 rounded-full flex items-center justify-center bg-zinc-100 hover:bg-rose-100 hover:text-rose-600 active:bg-rose-200 text-zinc-700 font-bold text-xs cursor-pointer active:scale-90 transition-all select-none"
                                      title="Kurangi lembar"
                                    >
                                      -
                                    </button>
                                    <span className="min-w-[18px] text-center text-xs font-black text-zinc-800 select-none">
                                      {itemCopies[idx] || 1}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setItemCopies((prev) => ({
                                          ...prev,
                                          [idx]: Math.min(10, (prev[idx] || 1) + 1)
                                        }));
                                      }}
                                      className="w-6 h-6 rounded-full flex items-center justify-center bg-zinc-100 hover:bg-rose-100 hover:text-rose-600 active:bg-rose-200 text-zinc-700 font-bold text-xs cursor-pointer active:scale-90 transition-all select-none"
                                      title="Tambah lembar"
                                >
                                      +
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {selectedPoseIndices.length === 0 && (
                        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 p-2 rounded-xl font-medium text-center">
                          ⚠️ Pilih minimal 1 foto di atas untuk melanjutkan cetak.
                        </p>
                      )}
                    </div>
                  );
                })()
              )}
            </div>

            {/* Footer Buttons */}
            <div className="p-4 sm:p-5 border-t border-zinc-100 bg-zinc-50/70 flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsPrintChoiceOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-700 font-bold text-xs transition-colors cursor-pointer"
              >
                Batal
              </button>

              <button
                type="button"
                disabled={isPrinting || (printMode === 'raw' && selectedPoseIndices.length === 0)}
                onClick={() => {
                  const targetSession = previewPhoto || printChoiceSession;
                  setIsPrintChoiceOpen(false);
                  handleExecutePrint(targetSession, printMode, selectedPoseIndices);
                }}
                className="flex-1 py-2.5 px-4 bg-white hover:bg-black disabled:opacity-40 text-white font-extrabold rounded-xl shadow-md flex items-center justify-center gap-2 text-xs sm:text-sm transition-all cursor-pointer active:scale-98"
              >
                {isPrinting ? <Loader2 size={15} className="animate-spin" /> : <Printer size={15} />}
                <span>
                  {isPrinting
                    ? 'Sedang Mencetak...'
                    : printMode === 'frame'
                    ? `Cetak Full Frame (${fullFrameCopies} Lembar)`
                    : selectedPoseIndices.length > 0
                    ? `Cetak Foto (${selectedPoseIndices.reduce((sum, idx) => sum + (itemCopies[idx] || 1), 0)} Lembar)`
                    : 'Pilih Foto'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* QR CODE & LINK MODAL                                           */}
      {/* ============================================================== */}
      <AnimatePresence>
        {qrModalData && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="QR Code Link Download"
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-white/50 backdrop-blur-sm p-4"
            onClick={() => setQrModalData(null)}
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="bg-white border border-zinc-200/90 rounded-2xl p-6 max-w-sm w-full text-center relative shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setQrModalData(null)}
                aria-label="Tutup"
                className="absolute top-3.5 right-3.5 p-1.5 rounded-full bg-zinc-100 hover:bg-rose-50 text-zinc-500 hover:text-rose-600 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>

              <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center mx-auto mb-3">
                <QrCode size={22} className="text-rose-500" />
              </div>

              <h3 className="text-base font-extrabold text-zinc-900 mb-1">
                Scan untuk Download
              </h3>
              <p className="text-xs text-zinc-500 mb-4 leading-relaxed">
                Arahkan kamera HP ke QR code di bawah untuk menyimpan foto sesi ini.
              </p>

              {/* QR Image Box */}
              <div className="p-3 bg-white border border-zinc-200 rounded-2xl inline-block mb-4 shadow-xs">
                {qrModalData.isLoadingQr ? (
                  <div className="w-48 h-48 flex flex-col items-center justify-center text-zinc-500 gap-2">
                    <RefreshCw className="animate-spin text-rose-500" size={26} />
                    <span className="text-xs font-semibold">Membuat QR...</span>
                  </div>
                ) : qrModalData.qrCodeDataUri ? (
                  <img
                    src={qrModalData.qrCodeDataUri}
                    alt="QR Code"
                    className="w-48 h-48 object-contain"
                  />
                ) : (
                  <div className="w-48 h-48 flex items-center justify-center text-zinc-500 text-xs">
                    QR tidak tersedia
                  </div>
                )}
              </div>

              {/* Link Input & Copy */}
              {(() => {
                const displayDownloadUrl = (() => {
                  const raw = qrModalData.downloadUrl || '';
                  if (!raw || typeof window === 'undefined') return raw;
                  try {
                    const parsed = new URL(raw, window.location.origin);
                    if (
                      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
                      window.location.hostname !== 'localhost' &&
                      window.location.hostname !== '127.0.0.1'
                    ) {
                      return `${window.location.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
                    }
                    return raw;
                  } catch {
                    return raw;
                  }
                })();
                return (
                  <>
                    <div className="flex items-center gap-1.5 p-1.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs mb-3.5">
                      <input
                        type="text"
                        readOnly
                        value={displayDownloadUrl}
                        className="bg-transparent text-zinc-600 font-mono text-[11px] px-2 flex-1 outline-none select-all truncate"
                      />
                      <button
                        type="button"
                        onClick={() => copyToClipboard(displayDownloadUrl)}
                        className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          copiedLink
                            ? 'bg-emerald-600 text-white'
                            : 'bg-rose-500 hover:bg-rose-600 text-white'
                        }`}
                      >
                        {copiedLink ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedLink ? 'Tersalin' : 'Salin'}</span>
                      </button>
                    </div>

                    {/* Open in new tab on regular browser, same tab in standalone PWA */}
                    <a
                      href={displayDownloadUrl}
                      target={
                        typeof window !== 'undefined' &&
                        (window.matchMedia?.('(display-mode: standalone)').matches ||
                          window.navigator?.standalone === true)
                          ? undefined
                          : '_blank'
                      }
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 text-xs text-zinc-600 hover:text-rose-600 font-semibold transition-colors"
                    >
                      <span>Buka Halaman Download</span>
                      <ExternalLink size={13} />
                    </a>
                  </>
                );
              })()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ============================================================== */}
      {/* DELETE CONFIRMATION DIALOG                                     */}
      {/* ============================================================== */}
      <AnimatePresence>
        {deleteConfirmSession && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-dialog-title"
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
            onClick={() => !isDeleting && setDeleteConfirmSession(null)}
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              className="bg-white border border-rose-500/40 rounded-3xl p-6 max-w-sm w-full text-center shadow-2xl relative"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-500/30 text-rose-600 flex items-center justify-center mx-auto mb-3">
                <Trash2 size={24} />
              </div>

              <h3 id="delete-dialog-title" className="text-lg font-bold text-white mb-1">
                Hapus Sesi &amp; File Foto?
              </h3>
              <p className="text-xs text-zinc-500 mb-2">
                Sesi <span className="font-mono text-rose-700 font-bold">{deleteConfirmSession.id.slice(0, 16)}...</span> beserta seluruh file foto komposit dan fotonya akan dihapus permanen dari server.
              </p>
              <p className="text-[11px] text-rose-600 font-semibold mb-5">
                Tindakan ini tidak dapat dibatalkan!
              </p>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmSession(null)}
                  disabled={isDeleting}
                  className="flex-1 py-2.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 font-bold text-xs transition-all cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSession}
                  disabled={isDeleting}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs transition-all shadow-lg shadow-rose-600/30 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {isDeleting ? (
                    <>
                      <RefreshCw size={13} className="animate-spin" />
                      <span>Menghapus...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 size={13} />
                      <span>Hapus Permanen</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* PRINT PROGRESS MODAL WITH ANIMATION & CANCEL */}
      <PrintProgressModal
        isOpen={isPrinting}
        status={printStatus || 'Sedang memproses perintah cetak...'}
        currentSheet={printProgressInfoRef.current?.currentSheet || 1}
        totalSheets={printProgressInfoRef.current?.totalSheets || 1}
        onCancel={handleCancelPrint}
        isFinished={printStatus?.includes('Berhasil')}
        isError={printStatus?.includes('Gagal')}
      />

      {/* TOAST FEEDBACK */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-80 px-4 py-2.5 rounded-2xl bg-zinc-100/95 border border-zinc-200 text-zinc-900 text-xs font-semibold shadow-2xl shadow-black flex items-center gap-2"
          >
            <span>{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
