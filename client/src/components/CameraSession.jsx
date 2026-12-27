import React, { useRef, useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Camera, Loader2, RotateCcw, Check, RefreshCw, X, FlipHorizontal, Timer, Zap, ZapOff, Maximize, Minimize, Image as ImageIcon } from 'lucide-react';
import FrameMiniPreviewModal from './FrameMiniPreviewModal.jsx';
import { audioFx } from '../utils/audioEffects.js';
import { FRAME_CONFIGS, calculateCenterCrop, loadImage } from '../utils/canvasCompositor.js';
import { resolveSlotsPhotoMapping } from '../constants/framePresets.js';
import { resolveApiUrl } from '../utils/apiConfig.js';
import {
  clampCropValue,
  getPointerDistance,
  computePinchZoom,
  computePanOffsets
} from '../utils/cropGestureMath.js';

export default function CameraSession({
  layoutConfig,
  countdownDuration = 3,
  eventId = 'default',
  onComplete,
  onCancel
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const intervalRef = useRef(null);
  const timeoutRef = useRef(null);
  const capturedPhotosRef = useRef([]);
  const tetherShotMapRef = useRef(new Map());

  const [currentPose, setCurrentPose] = useState(0);
  const [capturedPhotos, setCapturedPhotos] = useState([]);
  const [countdown, setCountdown] = useState(null);
  const [isFlashing, setIsFlashing] = useState(false);
  const lastFlashAtRef = useRef(0);
  const [previewSource, setPreviewSource] = useState('webcam'); // 'webcam' | 'wireless'
  const previewSourceRef = useRef('webcam');
  useEffect(() => {
    previewSourceRef.current = previewSource;
  }, [previewSource]);
  const localAgentUrl = (() => {
    try {
      return (window.localStorage.getItem('photobooth:localAgentUrl') || '').replace(/\/+$/, '');
    } catch {
      return '';
    }
  })();
  const [cameraError, setCameraError] = useState(null);
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [poseReviewPhoto, setPoseReviewPhoto] = useState(null);
  const [facingMode, setFacingMode] = useState('user');
  const [isMirrored, setIsMirrored] = useState(false);
  const [selectedTimer, setSelectedTimer] = useState(3);
  const [videoDevices, setVideoDevices] = useState([]);
  const CAMERA_STORAGE_KEY = 'photobooth:selectedCameraDeviceId';
  const [selectedDeviceId, setSelectedDeviceId] = useState(() => {
    try {
      return typeof window !== 'undefined' ? (window.localStorage.getItem(CAMERA_STORAGE_KEY) || '') : '';
    } catch {
      return '';
    }
  });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isFlashSupported, setIsFlashSupported] = useState(false);
  const [isFlashEnabled, setIsFlashEnabled] = useState(false);
  const [reviewCrop, setReviewCrop] = useState({ offsetX: 0, offsetY: 0, zoom: 1 });
  const [isMiniPreviewOpen, setIsMiniPreviewOpen] = useState(false);
  const [isCameraPickerOpen, setIsCameraPickerOpen] = useState(false);
  const [pendingHdCount, setPendingHdCount] = useState(0);
  const [isWaitingHd, setIsWaitingHd] = useState(false);
  const cropMetadataRef = useRef([]);
  const reviewDragRef = useRef(null);
  const reviewPointersRef = useRef(new Map());
  const reviewPinchRef = useRef(null);

  const customFrameSlots = layoutConfig?.customFrame?.slots;
  const totalPhotos =
    (Array.isArray(customFrameSlots) && customFrameSlots.length > 0
      ? resolveSlotsPhotoMapping(customFrameSlots).uniquePhotoCount
      : null) ||
    layoutConfig?.photoCount ||
    (layoutConfig?.layoutType && FRAME_CONFIGS[layoutConfig.layoutType]?.photoCount) ||
    3;

  const totalCountdownSeconds = selectedTimer;
  const TIMER_OPTIONS = [3, 5, 10, 0];
  const cycleTimer = () => {
    if (countdown !== null || Boolean(poseReviewPhoto)) return;
    setSelectedTimer((prev) => {
      const idx = TIMER_OPTIONS.indexOf(prev);
      const nextIdx = (idx + 1) % TIMER_OPTIONS.length;
      return TIMER_OPTIONS[nextIdx];
    });
  };

  useEffect(() => {
    let mounted = true;
    async function getDevices() {
      if (!navigator?.mediaDevices?.enumerateDevices) return;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (mounted) {
          const vDevs = devices.filter((d) => d.kind === 'videoinput');
          setVideoDevices(vDevs);
          setSelectedDeviceId((prev) => {
            if (prev && vDevs.some((d) => d.deviceId === prev)) return prev;
            return vDevs[0]?.deviceId || '';
          });
        }
      } catch (e) {}
    }
    getDevices();
    if (navigator?.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', getDevices);
      return () => {
        mounted = false;
        navigator.mediaDevices.removeEventListener('devicechange', getDevices);
      };
    }
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;

    async function startCamera() {
      try {
        if (!navigator?.mediaDevices?.getUserMedia) {
          throw new Error('WebRTC getUserMedia is not supported');
        }

        // Stop existing tracks if switching camera
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }

        // Tiered constraints: try HD first, fallback to standard if rejected
        let stream = null;
        const videoConstraints = selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { facingMode: facingMode, width: { ideal: 1920 }, height: { ideal: 1080 } };
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: false
          });
        } catch (initialErr) {
          // Fallback to basic video constraints with facingMode
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: facingMode },
              audio: false
            });
          } catch (secondaryErr) {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false
            });
          }
        }

        if (!mounted) {
          if (stream) {
            stream.getTracks().forEach((track) => track.stop());
          }
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;

        const videoTrack = stream.getVideoTracks()?.[0];
        let supportsFlash = false;
        if (videoTrack && typeof videoTrack.getCapabilities === "function") {
          try {
            const caps = videoTrack.getCapabilities() || {};
            supportsFlash = Boolean(caps.torch || (Array.isArray(caps.fillLightMode) && caps.fillLightMode.includes("flash")));
          } catch {
            supportsFlash = false;
          }
        }
        if (mounted) {
          setIsFlashSupported(supportsFlash);
          if (!supportsFlash) {
            setIsFlashEnabled(false);
          }
        }

        if (video) {
          video.srcObject = stream;

          const markReady = () => {
            if (mounted) {
              setIsVideoReady(true);
            }
          };

          // Robust playback initialization: wait for metadata / canplay event
          video.onloadedmetadata = () => {
            markReady();
            if (typeof video.play === 'function') {
              video.play().catch(() => {
                // Ignore autoplay gesture restrictions safely
              });
            }
          };

          if (typeof video.play === 'function') {
            video.play()
              .then(markReady)
              .catch(() => {
                // In mock test environments or restricted autoplay, mark ready so UI doesn't hang
                markReady();
              });
          } else {
            markReady();
          }
        } else {
          setIsVideoReady(true);
        }
      } catch (err) {
        if (mounted) {
          setCameraError('Gagal mengakses kamera. Pastikan izin kamera telah diberikan dan tidak sedang digunakan aplikasi lain.');
        }
      }
    }

    startCamera();

    return () => {
      mounted = false;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [facingMode, selectedDeviceId]);

  const toggleCamera = () => {
    if (countdown !== null || poseReviewPhoto) return;
    setIsVideoReady(false);
    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
  };

  const clearTimers = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  const handleCancel = () => {
    if (
      (capturedPhotosRef.current.length > 0 || poseReviewPhoto) &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function'
    ) {
      const confirmed = window.confirm('Apakah Anda yakin ingin membatalkan sesi foto?');
      if (!confirmed) return;
    }

    clearTimers();
    capturedPhotosRef.current = [];
    setCapturedPhotos([]);
    setPoseReviewPhoto(null);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (typeof onCancel === 'function') {
      onCancel();
    }
  };

  // Calculate active target slot from mapping frame configuration
  const activeSlot = (() => {
    if (
      layoutConfig?.customFrame &&
      Array.isArray(layoutConfig.customFrame.slots) &&
      layoutConfig.customFrame.slots.length > 0
    ) {
      const slots = layoutConfig.customFrame.slots;
      const matchingSlot = slots.find((s, idx) => {
        const pIdx = (s.photoIndex !== undefined && s.photoIndex !== null) ? Number(s.photoIndex) : idx;
        return pIdx === currentPose;
      });
      return matchingSlot || slots[currentPose] || slots[0];
    }
    const standardSlots =
      layoutConfig?.layoutType && FRAME_CONFIGS[layoutConfig.layoutType]?.slots;
    if (Array.isArray(standardSlots) && standardSlots.length > 0) {
      return standardSlots[currentPose] || standardSlots[0];
    }
    return { width: 1200, height: 900 }; // fallback default
  })();

  const slotWidth = Number(activeSlot?.width) > 0 ? Number(activeSlot.width) : 1200;
  const slotHeight = Number(activeSlot?.height) > 0 ? Number(activeSlot.height) : 900;
  const targetSlotRatio = slotWidth / slotHeight;

  const executeShutter = () => {
    lastFlashAtRef.current = Date.now();
    setIsFlashing(true);
    audioFx.playShutterSound();

    // In wireless mode, wait for the real/simulated camera photo via SSE 'photo-ready'
    // instead of snapshotting the local webcam <video>.
    if (previewSource === 'wireless' && localAgentUrl) {
      setTimeout(() => setIsFlashing(false), 200);
      fetch(`${localAgentUrl}/trigger-camera`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }).catch(() => {});
      return;
    }

    const video = videoRef.current;
    let photoData = '';

    if (typeof document !== 'undefined') {
      const vW = (video && Number(video.videoWidth) > 0) ? video.videoWidth : 1280;
      const vH = (video && Number(video.videoHeight) > 0) ? video.videoHeight : 720;

      // Crop video frame precisely to target slot aspect ratio (matching viewfinder visible area)
      const videoRatio = vW / vH;
      let cropW = vW;
      let cropH = vH;
      let cropX = 0;
      let cropY = 0;

      if (videoRatio > targetSlotRatio) {
        // Video feed is wider than slot: crop left & right
        cropH = vH;
        cropW = Math.round(vH * targetSlotRatio);
        cropX = Math.round((vW - cropW) / 2);
        cropY = 0;
      } else {
        // Video feed is taller than slot: crop top & bottom
        cropW = vW;
        cropH = Math.round(vW / targetSlotRatio);
        cropX = 0;
        cropY = Math.round((vH - cropH) / 2);
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, cropW);
      canvas.height = Math.max(1, cropH);
      const ctx = canvas.getContext('2d');

      if (ctx) {
        if (isMirrored) {
          // Mirror horizontally when mirror is toggled ON
          ctx.translate(canvas.width, 0);
          ctx.scale(-1, 1);
        }
        if (video) {
          try {
            ctx.drawImage(
              video,
              cropX,
              cropY,
              cropW,
              cropH,
              0,
              0,
              canvas.width,
              canvas.height
            );
          } catch {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          }
        }
      }

      photoData = canvas.toDataURL ? canvas.toDataURL('image/jpeg', 0.95) : 'data:image/jpeg;base64,mock';
    } else {
      photoData = 'data:image/jpeg;base64,mock';
    }

    setTimeout(() => setIsFlashing(false), 200);
    setCountdown(null);
    setPoseReviewPhoto(photoData);
  };

  const toggleFlash = async () => {
    if (!isFlashSupported || !streamRef.current) return;
    const track = streamRef.current.getVideoTracks()?.[0];
    if (!track) return;

    const nextState = !isFlashEnabled;
    try {
      if (typeof track.applyConstraints === "function") {
        await track.applyConstraints({
          advanced: [{ torch: nextState }]
        });
      }
      setIsFlashEnabled(nextState);
    } catch (err) {
      console.warn("Torch constraint failed:", err);
    }
  };

  const toggleFullscreen = () => {
    if (typeof document === 'undefined') return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleRetake = () => {
    setPoseReviewPhoto(null);
    setReviewCrop({ offsetX: 0, offsetY: 0, zoom: 1 });
  };

  const bakeReviewCrop = async (dataUrl, crop) => {
    const isDefault =
      Math.abs(crop?.offsetX || 0) < 0.001 &&
      Math.abs(crop?.offsetY || 0) < 0.001 &&
      Math.abs((crop?.zoom || 1) - 1) < 0.001;
    if (isDefault || typeof document === 'undefined') return dataUrl;

    try {
      const img = await loadImage(dataUrl);
      const ratio = slotWidth > 0 && slotHeight > 0 ? slotWidth / slotHeight : 1;
      const outW = Math.max(900, Number(slotWidth) || 900);
      const outH = Math.max(300, Math.round(outW / ratio));
      const { cropX, cropY, cropW, cropH } = calculateCenterCrop(img.width, img.height, outW, outH, crop);
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return dataUrl;
      ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
      return canvas.toDataURL('image/jpeg', 0.95);
    } catch {
      return dataUrl;
    }
  };

  const handleAcceptPhoto = async () => {
    if (!poseReviewPhoto) return;
    const slotIdx = capturedPhotosRef.current.length;
    cropMetadataRef.current[slotIdx] = { ...reviewCrop };
    const finalPhoto = await bakeReviewCrop(poseReviewPhoto, reviewCrop);
    const nextPhotos = [...capturedPhotosRef.current, finalPhoto];
    capturedPhotosRef.current = nextPhotos;
    setCapturedPhotos(nextPhotos);
    setPoseReviewPhoto(null);
    setReviewCrop({ offsetX: 0, offsetY: 0, zoom: 1 });

    if (nextPhotos.length >= totalPhotos) {
      if (tetherShotMapRef.current.size > 0) {
        setIsWaitingHd(true);
        return;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (typeof onComplete === 'function') {
        onComplete(nextPhotos);
      }
    } else {
      setCurrentPose(nextPhotos.length);
    }
  };

  const handleRetakeLastPose = () => {
    if (capturedPhotosRef.current.length === 0) return;
    const nextPhotos = capturedPhotosRef.current.slice(0, -1);
    capturedPhotosRef.current = nextPhotos;
    setCapturedPhotos(nextPhotos);
    setPoseReviewPhoto(null);
    setReviewCrop({ offsetX: 0, offsetY: 0, zoom: 1 });
    setCurrentPose(nextPhotos.length);
  };

  const handleResetAllPhotos = () => {
    capturedPhotosRef.current = [];
    tetherShotMapRef.current.clear();
    setPendingHdCount(0);
    setCapturedPhotos([]);
    setPoseReviewPhoto(null);
    setReviewCrop({ offsetX: 0, offsetY: 0, zoom: 1 });
    setCurrentPose(0);
  };

  // Dual-Path Capture SSE Listener (Direct LAN agent when configured, else server /api/camera/stream)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    let localAgent = '';
    try {
      localAgent = (window.localStorage.getItem('photobooth:localAgentUrl') || '').trim().replace(/\/+$/, '');
    } catch {}
    const streamUrl = localAgent
      ? `${localAgent}/events`
      : resolveApiUrl(`/api/camera/stream?eventId=${encodeURIComponent(eventId || 'default')}`);
    console.log('[CameraSession] Connecting SSE:', streamUrl);
    const es = new EventSource(streamUrl);
    es.onopen = () => console.log('[CameraSession] SSE connected:', streamUrl);
    es.onerror = (err) => console.warn('[CameraSession] SSE error:', streamUrl, err);

    es.addEventListener('timer-started', (evt) => {
      try {
        const data = JSON.parse(evt.data);
        const seconds = Number(data?.seconds) || 0;
        if (seconds <= 0) return;
        let remaining = seconds;
        setCountdown(remaining);
        audioFx.playCountdownBeep?.(false);
        const timerId = setInterval(() => {
          remaining -= 1;
          if (remaining <= 0) {
            clearInterval(timerId);
            setCountdown(null);
          } else {
            setCountdown(remaining);
            audioFx.playCountdownBeep?.(false);
          }
        }, 1000);
      } catch {
        // Ignore malformed SSE payload
      }
    });

    es.addEventListener('shutter-triggered', (evt) => {
      try {
        const data = JSON.parse(evt.data);
        const shotId = data?.shotId;
        if (!shotId) return;

        // Instant visual + audio shutter feedback (skip if executeShutter just flashed)
        if (Date.now() - lastFlashAtRef.current > 2000) {
          lastFlashAtRef.current = Date.now();
          audioFx.playShutter?.();
          setIsFlashing(true);
          setTimeout(() => setIsFlashing(false), 180);
        }

        // Capture optimistic snapshot from live <video> (skip when using wireless preview source)
        const video = videoRef.current;
        let snapshotDataUrl = null;
        if (previewSourceRef.current !== 'wireless' && video && video.videoWidth > 0 && video.videoHeight > 0) {
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            if (isMirrored) {
              ctx.translate(canvas.width, 0);
              ctx.scale(-1, 1);
            }
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            snapshotDataUrl = canvas.toDataURL('image/jpeg', 0.85);
          }
        }

        if (snapshotDataUrl && capturedPhotosRef.current.length < totalPhotos) {
          // Track pending HD shot so handleAcceptPhoto waits with loading overlay if needed
          tetherShotMapRef.current.set(shotId, capturedPhotosRef.current.length);
          setPendingHdCount(tetherShotMapRef.current.size);
          // Route to the normal pose review / crop flow just like clicking the shutter button
          setPoseReviewPhoto(snapshotDataUrl);
          setReviewCrop({ offsetX: 0, offsetY: 0, zoom: 1 });
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });

    es.addEventListener('photo-ready', (evt) => {
      try {
        const data = JSON.parse(evt.data);
        const shotId = data?.shotId;
        const hdUrl = data?.filename && localAgent
          ? `${localAgent}/photos/${encodeURIComponent(data.filename)}`
          : (data?.url ? resolveApiUrl(data.url) : null);
        if (!hdUrl) return;

        if (shotId && tetherShotMapRef.current.has(shotId)) {
          const slotIdx = tetherShotMapRef.current.get(shotId);
          tetherShotMapRef.current.delete(shotId);
          setPendingHdCount(tetherShotMapRef.current.size);

          const nextPhotos = [...capturedPhotosRef.current];
          if (slotIdx >= 0 && slotIdx < nextPhotos.length) {
            nextPhotos[slotIdx] = hdUrl;
            capturedPhotosRef.current = nextPhotos;
            setCapturedPhotos(nextPhotos);
          } else {
            // Shot is still on the Pose Review screen — upgrade it in place immediately
            setPoseReviewPhoto(hdUrl);
          }
          if (nextPhotos.length >= totalPhotos && tetherShotMapRef.current.size === 0) {
            if (typeof onComplete === 'function') {
              onComplete(nextPhotos);
            }
          }
        } else {
          // Smooth in-place HD upgrade: replace the image immediately without resetting crop/zoom
          setPoseReviewPhoto(hdUrl);
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });

    return () => {
      es.close();
    };
  }, [eventId, totalPhotos, isMirrored, onComplete]);

  const triggerCaptureSequence = () => {
    if (countdown !== null || poseReviewPhoto) return;

    let localAgent = '';
    try {
      localAgent = (window.localStorage.getItem('photobooth:localAgentUrl') || '').replace(/\/+$/, '');
    } catch {}

    let timer = totalCountdownSeconds;
    if (timer <= 0) {
      if (localAgent) {
        fetch(`${localAgent}/trigger-camera`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }).catch(() => {});
      }
      setCountdown(0);
      audioFx.playCountdownBeep(true);
      executeShutter();
      return;
    }

    if (localAgent) {
      fetch(`${localAgent}/sim/countdown`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seconds: timer }),
      }).catch(() => {});
    }

    setCountdown(timer);
    audioFx.playCountdownBeep(false);

    intervalRef.current = setInterval(() => {
      timer -= 1;
      if (timer > 0) {
        setCountdown(timer);
        audioFx.playCountdownBeep(false);
      } else {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
        setCountdown(0);
        audioFx.playCountdownBeep(true);
        executeShutter();
      }
    }, 1000);
  };

  if (cameraError) {
    return (
      <div className="flex flex-col items-center justify-center h-full h-[100dvh] bg-slate-50 text-slate-800 p-6 overflow-hidden">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm">
          <p className="text-rose-600 font-bold text-base sm:text-lg mb-4">{cameraError}</p>
          <button
            onClick={handleCancel}
            className="px-5 py-2.5 bg-slate-900 text-white rounded-xl font-bold hover:bg-slate-800 transition-colors cursor-pointer text-sm"
          >
            Kembali ke Menu
          </button>
        </div>
      </div>
    );
  }


  return (
    <div className="fixed inset-0 z-40 bg-black flex items-center justify-center overflow-hidden select-none">
      {/* Fullscreen Viewfinder */}
      <div
        data-testid="camera-viewfinder"
        className="relative w-full h-[100dvh] bg-black overflow-hidden flex flex-col justify-between"
      >
        {/* Waiting for HD photo overlay before entering PreviewResult */}
        {isWaitingHd && (
          <div className="absolute inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center gap-3 text-white p-6 text-center">
            <Loader2 className="w-10 h-10 animate-spin text-rose-500" />
            <h3 className="text-base font-bold">Menunggu foto HD dari kamera...</h3>
            <p className="text-xs text-white/70 max-w-xs">
              Menyinkronkan foto resolusi tinggi dengan posisi crop Anda sebelum membuka preview filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setIsWaitingHd(false);
                if (typeof onComplete === 'function') onComplete(capturedPhotosRef.current);
              }}
              className="mt-2 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold cursor-pointer"
            >
              Lanjut Pakai Preview Sementara
            </button>
          </div>
        )}

        {/* Screen Flash Overlay */}
        {isFlashing && <div className="absolute inset-0 bg-white z-50 pointer-events-none" />}

        {/* Full-bleed Video Background / Loading */}
        {!isVideoReady && !poseReviewPhoto && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-white/70 gap-2 bg-stone-950 z-10 pointer-events-none">
            <Loader2 className="w-8 h-8 animate-spin text-white/80" />
            <span className="text-xs font-mono uppercase tracking-widest mt-1">Menyiapkan kamera...</span>
          </div>
        )}

        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover ${
            isMirrored ? 'scale-x-[-1]' : ''
          } transition-opacity duration-300 ${
            previewSource === 'webcam' && isVideoReady && !poseReviewPhoto ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />

        {previewSource === 'wireless' && localAgentUrl && (
          <img
            src={`${localAgentUrl}/liveview`}
            alt="Wireless Live Preview"
            className={`absolute inset-0 w-full h-full object-cover ${
              isMirrored ? 'scale-x-[-1]' : ''
            } transition-opacity duration-300 ${!poseReviewPhoto ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
          />
        )}

        {/* Floating Top Bar */}
        <div className="relative z-20 px-4 sm:px-6 pt-4 sm:pt-5 pb-10 flex items-center justify-between gap-3 bg-gradient-to-b from-black/80 via-black/45 to-transparent">
          {/* Close / Cancel */}
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Batalkan Sesi"
            title="Batalkan Sesi"
            className="h-11 px-3 sm:px-4 rounded-full bg-black/75 hover:bg-black/90 text-white backdrop-blur-md shadow-lg flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer shrink-0 font-semibold text-xs sm:text-sm"
          >
            <X size={20} strokeWidth={2.5} />
            <span className="hidden sm:inline">Kembali</span>
          </button>
          {localAgentUrl && (
            <button
              type="button"
              onClick={() => setPreviewSource((prev) => (prev === 'webcam' ? 'wireless' : 'webcam'))}
              className="h-11 px-3 sm:px-4 rounded-full bg-black/75 hover:bg-black/90 text-white backdrop-blur-md shadow-lg flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer shrink-0 font-semibold text-xs sm:text-sm border border-white/15"
              title="Ganti sumber live preview"
            >
              {previewSource === 'wireless' ? 'Wireless' : 'Webcam'}
            </button>
          )}

          {/* Center Pill: Camera picker button & Timer */}
          <div className="flex items-center gap-1.5 bg-black/75 backdrop-blur-md p-1.5 rounded-full text-xs text-white shadow-lg min-w-0 max-w-[260px] sm:max-w-[340px]">
            <button
              type="button"
              onClick={() => setIsCameraPickerOpen(true)}
              disabled={countdown !== null || Boolean(poseReviewPhoto)}
              aria-label="Pilih Kamera"
              className="flex items-center gap-1.5 px-2.5 py-1 bg-transparent hover:bg-white/10 rounded-full text-white text-xs sm:text-sm font-semibold focus:outline-none truncate max-w-[160px] sm:max-w-[220px] cursor-pointer disabled:opacity-60 transition"
            >
              <Camera size={14} className="shrink-0 text-white/80" />
              <span className="truncate">
                {videoDevices.find((d) => d.deviceId === selectedDeviceId)?.label ||
                  videoDevices[0]?.label ||
                  'Pilih Kamera'}
              </span>
            </button>
            <span className="h-4 w-px bg-white/30 shrink-0" />
            <button
              type="button"
              onClick={cycleTimer}
              disabled={countdown !== null || Boolean(poseReviewPhoto)}
              aria-label="Timer Badge"
              title={`Timer: ${selectedTimer}s (Klik untuk ubah durasi)`}
              className="px-3 py-1.5 rounded-full bg-white hover:bg-stone-100 text-stone-900 text-xs font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-60 active:scale-95 shrink-0 shadow-sm"
            >
              <Timer size={14} strokeWidth={2.5} />
              <span>{selectedTimer}s</span>
            </button>
          </div>

          {/* Right: Mirror + Fullscreen */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsMirrored((prev) => !prev)}
              aria-label="Toggle Mirror"
              title={`Mirror: ${isMirrored ? 'On' : 'Off'}`}
              className={`h-11 px-3 sm:px-4 rounded-full backdrop-blur-md shadow-lg flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer font-semibold text-xs sm:text-sm ${
                isMirrored
                  ? 'bg-white text-stone-900'
                  : 'bg-black/75 hover:bg-black/90 text-white'
              }`}
            >
              <FlipHorizontal size={18} strokeWidth={2.5} />
              <span className="hidden sm:inline">Mirror: {isMirrored ? 'On' : 'Off'}</span>
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Keluar Fullscreen' : 'Layar Penuh'}
              title={isFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh'}
              className="hidden sm:flex w-11 h-11 rounded-full bg-black/75 hover:bg-black/90 text-white backdrop-blur-md shadow-lg items-center justify-center transition active:scale-95 cursor-pointer"
            >
              {isFullscreen ? <Minimize size={18} strokeWidth={2.5} /> : <Maximize size={18} strokeWidth={2.5} />}
            </button>
          </div>
        </div>

        {/* Pose Review Overlay Snapshot (matches exact frame slot aspect ratio) — interactive pan & pinch crop */}
        {poseReviewPhoto && (
          <div className="absolute inset-0 z-20 bg-black/95 flex flex-col items-center justify-center p-4 pt-16 pb-32 gap-2.5">
            <div className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10px] font-mono font-semibold text-white/85 select-none">
              Crop Slot #{currentPose + 1}: {slotWidth}×{slotHeight}px
            </div>
            <div
              tabIndex={0}
              aria-label="Geser dan pinch untuk crop foto"
              style={{
                aspectRatio: `${slotWidth} / ${slotHeight}`,
                width: `min(92vw, calc((100dvh - 180px) * ${slotWidth} / ${slotHeight}))`,
                maxHeight: 'calc(100dvh - 180px)',
                borderRadius: activeSlot?.radius ? `${Math.min(28, Number(activeSlot.radius))}px` : undefined
              }}
              className="relative rounded-2xl overflow-hidden border-2 border-white/40 shadow-2xl touch-none cursor-grab active:cursor-grabbing focus:outline-none focus:border-emerald-400 shrink-0"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture?.(e.pointerId);
              reviewPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

              if (reviewPointersRef.current.size === 2) {
                const pts = Array.from(reviewPointersRef.current.values());
                reviewPinchRef.current = {
                  initialDist: getPointerDistance(pts[0], pts[1]),
                  initialZoom: reviewCrop.zoom || 1
                };
                reviewDragRef.current = null;
              } else if (reviewPointersRef.current.size === 1) {
                reviewDragRef.current = {
                  x: e.clientX,
                  y: e.clientY,
                  offsetX: reviewCrop.offsetX || 0,
                  offsetY: reviewCrop.offsetY || 0
                };
              }
            }}
            onPointerMove={(e) => {
              if (reviewPointersRef.current.has(e.pointerId)) {
                reviewPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              }

              if (reviewPointersRef.current.size >= 2 && reviewPinchRef.current) {
                const pts = Array.from(reviewPointersRef.current.values());
                const currDist = getPointerDistance(pts[0], pts[1]);
                const nextZoom = computePinchZoom(
                  reviewPinchRef.current.initialZoom,
                  reviewPinchRef.current.initialDist,
                  currDist,
                  1,
                  2.5
                );
                setReviewCrop((prev) => ({ ...prev, zoom: nextZoom }));
                return;
              }

              if (reviewPointersRef.current.size === 1 && reviewDragRef.current) {
                const rawDx = e.clientX - reviewDragRef.current.x;
                const rawDy = e.clientY - reviewDragRef.current.y;
                const { offsetX, offsetY } = computePanOffsets(
                  reviewDragRef.current.offsetX,
                  reviewDragRef.current.offsetY,
                  rawDx,
                  rawDy,
                  120
                );
                setReviewCrop((prev) => ({
                  ...prev,
                  zoom: (prev.zoom || 1) <= 1 && (Math.abs(rawDx) > 4 || Math.abs(rawDy) > 4) ? 1.2 : prev.zoom,
                  offsetX,
                  offsetY
                }));
              }
            }}
            onPointerUp={(e) => {
              reviewPointersRef.current.delete(e.pointerId);
              if (reviewPointersRef.current.size < 2) reviewPinchRef.current = null;
              if (reviewPointersRef.current.size === 1) {
                const remaining = Array.from(reviewPointersRef.current.values())[0];
                reviewDragRef.current = {
                  x: remaining.x,
                  y: remaining.y,
                  offsetX: reviewCrop.offsetX || 0,
                  offsetY: reviewCrop.offsetY || 0
                };
              } else if (reviewPointersRef.current.size === 0) {
                reviewDragRef.current = null;
              }
            }}
            onPointerCancel={(e) => {
              reviewPointersRef.current.delete(e.pointerId);
              if (reviewPointersRef.current.size < 2) reviewPinchRef.current = null;
              if (reviewPointersRef.current.size === 0) reviewDragRef.current = null;
            }}
            onWheel={(e) => {
              e.preventDefault();
              const step = e.ctrlKey ? -e.deltaY * 0.01 : -e.deltaY * 0.002;
              setReviewCrop((prev) => ({
                ...prev,
                zoom: clampCropValue(Number(((prev.zoom || 1) + step).toFixed(3)), 1, 2.5)
              }));
            }}
            onKeyDown={(e) => {
              const nudge = e.shiftKey ? 0.02 : 0.08;
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setReviewCrop((prev) => ({ ...prev, offsetX: clampCropValue(prev.offsetX - nudge, -1, 1) }));
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                setReviewCrop((prev) => ({ ...prev, offsetX: clampCropValue(prev.offsetX + nudge, -1, 1) }));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setReviewCrop((prev) => ({ ...prev, offsetY: clampCropValue(prev.offsetY - nudge, -1, 1) }));
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setReviewCrop((prev) => ({ ...prev, offsetY: clampCropValue(prev.offsetY + nudge, -1, 1) }));
              } else if (e.key === '+' || e.key === '=') {
                e.preventDefault();
                setReviewCrop((prev) => ({ ...prev, zoom: clampCropValue(Number((prev.zoom + 0.1).toFixed(2)), 1, 2.5) }));
              } else if (e.key === '-' || e.key === '_') {
                e.preventDefault();
                setReviewCrop((prev) => ({ ...prev, zoom: clampCropValue(Number((prev.zoom - 0.1).toFixed(2)), 1, 2.5) }));
              } else if (e.key === '0') {
                e.preventDefault();
                setReviewCrop({ offsetX: 0, offsetY: 0, zoom: 1 });
              }
            }}
          >
            <img
              src={poseReviewPhoto}
              alt="Review Pose"
              draggable={false}
              className="w-full h-full object-cover pointer-events-none select-none"
              style={{
                transformOrigin: 'center center',
                transform: `scale(${reviewCrop.zoom || 1}) translate(${-(reviewCrop.offsetX || 0) * (((reviewCrop.zoom || 1) - 1) / (2 * (reviewCrop.zoom || 1))) * 100}%, ${-(reviewCrop.offsetY || 0) * (((reviewCrop.zoom || 1) - 1) / (2 * (reviewCrop.zoom || 1))) * 100}%)`
              }}
            />
            </div>
          </div>
        )}

        {/* Big Countdown Overlay */}
        <AnimatePresence>
          {countdown !== null && countdown > 0 && (
            <motion.div
              key={countdown}
              initial={{ scale: 0.3, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 1.5, opacity: 0 }}
              className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 backdrop-blur-[2px] pointer-events-none z-30"
            >
              <span className="text-8xl sm:text-9xl font-black text-white drop-shadow-2xl">
                {countdown}
              </span>
              <p className="text-xs font-mono uppercase tracking-widest mt-3 text-white/85">
                Gaya Pose #{currentPose + 1}!
              </p>
            </motion.div>
          )}
        </AnimatePresence>

      {/* Floating Bottom Controls */}
      <div className="relative z-20 px-4 pt-6 pb-5 sm:pb-6 flex flex-col items-center gap-2.5 bg-gradient-to-t from-black/90 via-black/50 to-transparent w-full">
        {poseReviewPhoto ? (
          <div className="flex flex-col items-center gap-2 w-full max-w-sm">
            <div className="w-full flex items-center gap-2 bg-black/60 backdrop-blur-md border border-white/15 rounded-full px-3 py-1.5 text-[11px] text-white">
              <span className="font-semibold text-white/80 shrink-0">Zoom</span>
              <input
                type="range"
                min="1"
                max="2.5"
                step="0.05"
                value={reviewCrop.zoom || 1}
                onChange={(e) => setReviewCrop((prev) => ({ ...prev, zoom: Number(e.target.value) }))}
                className="flex-1 accent-emerald-400 cursor-pointer"
              />
              <span className="font-mono text-white/80 w-8 text-right">{(reviewCrop.zoom || 1).toFixed(1)}x</span>
              <button
                type="button"
                onClick={() => setReviewCrop({ offsetX: 0, offsetY: 0, zoom: 1 })}
                className="text-amber-300 hover:text-amber-200 font-bold pl-1 cursor-pointer"
              >
                Reset
              </button>
            </div>
            <div className="flex items-center gap-2 w-full">
              <button
                type="button"
                onClick={handleRetake}
                className="flex-1 py-2.5 px-3 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 bg-white/15 hover:bg-white/25 text-white border border-white/20 backdrop-blur-md transition-all cursor-pointer active:scale-95"
              >
                <RotateCcw size={15} />
                Foto Ulang
              </button>
              <button
                type="button"
                onClick={handleAcceptPhoto}
                className="flex-1 py-2.5 px-3 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg transition-all cursor-pointer active:scale-95"
              >
                <Check size={15} />
                Gunakan Foto
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Pose Dots Indicator */}
            {totalPhotos > 1 && (
              <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-black/45 backdrop-blur-md border border-white/10 text-xs text-white shadow-md">
                <span className="font-mono text-[11px] font-medium text-white/85">
                  Pose {Math.min(capturedPhotos.length + 1, totalPhotos)}/{totalPhotos}
                </span>
                <div className="flex items-center gap-1">
                  {Array.from({ length: totalPhotos }, (_, idx) => (
                    <div
                      key={idx}
                      className={`h-1.5 rounded-full transition-all duration-300 ${
                        capturedPhotos[idx]
                          ? 'w-5 bg-emerald-400'
                          : idx === capturedPhotos.length && countdown !== null
                            ? 'w-5 bg-amber-400 animate-pulse'
                            : 'w-2 bg-white/30'
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Main Controls Row: Left (Flash/Retake), Center (Shutter), Right (Mini Preview) */}
            <div className="w-full relative flex items-center justify-center min-h-[76px]">
              {/* Left: Flash toggle & Quick Retake Last Pose */}
              <div className="absolute left-3 sm:left-5 flex items-center gap-2">
                {capturedPhotos.length > 0 && countdown === null && (
                  <button
                    type="button"
                    onClick={handleRetakeLastPose}
                    title="Ulangi Pose Terakhir"
                    aria-label="Ulangi Pose Terakhir"
                    className="h-11 px-3 sm:px-4 rounded-full bg-black/75 hover:bg-black/90 text-white backdrop-blur-md flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer shadow-lg font-semibold text-xs sm:text-sm"
                  >
                    <RotateCcw size={18} strokeWidth={2.5} />
                    <span className="hidden sm:inline">Ulangi Pose</span>
                  </button>
                )}
                {isFlashSupported && (
                  <button
                    type="button"
                    onClick={toggleFlash}
                    aria-label="Toggle Flash"
                    title={isFlashEnabled ? 'Flash Aktif' : 'Flash Nonaktif'}
                    className={`w-11 h-11 rounded-full backdrop-blur-md flex items-center justify-center transition active:scale-95 cursor-pointer shadow-lg ${
                      isFlashEnabled
                        ? 'bg-amber-400 text-stone-900'
                        : 'bg-black/75 hover:bg-black/90 text-white'
                    }`}
                  >
                    {isFlashEnabled ? <Zap size={18} strokeWidth={2.5} /> : <ZapOff size={18} strokeWidth={2.5} />}
                  </button>
                )}
              </div>

              {/* Center: Floating Circular Shutter Button */}
              <button
                type="button"
                disabled={countdown !== null}
                onClick={triggerCaptureSequence}
                aria-label="Mulai Pengambilan Foto"
                className="group relative flex items-center justify-center p-1 rounded-full border-4 border-white/70 hover:border-white active:scale-90 transition duration-150 cursor-pointer disabled:opacity-40 shadow-2xl"
                title={
                  totalPhotos > 1
                    ? `Ambil Pose ${Math.min(capturedPhotos.length + 1, totalPhotos)}/${totalPhotos}`
                    : 'Ambil Foto'
                }
              >
                <div className="w-16 h-16 rounded-full bg-white flex items-center justify-center text-stone-900 shadow-lg group-hover:bg-stone-100 transition">
                  {countdown !== null ? (
                    <span className="text-xl font-black">{countdown}</span>
                  ) : (
                    <Camera size={26} className="text-stone-900" />
                  )}
                </div>
              </button>

              {/* Right: Compact Mini Preview Frame + Foto */}
              <div className="absolute right-3 sm:right-4 flex items-center">
                <button
                  type="button"
                  disabled={countdown !== null}
                  onClick={() => setIsMiniPreviewOpen(true)}
                  aria-label="Buka Preview Frame"
                  title={
                    capturedPhotos.length > 0
                      ? `Preview pose (${capturedPhotos.length}/${totalPhotos})`
                      : 'Preview frame template'
                  }
                  className="relative w-14 h-20 sm:w-16 sm:h-[88px] rounded-xl overflow-hidden shadow-xl hover:scale-105 active:scale-95 transition-transform duration-150 cursor-pointer bg-stone-900 flex items-center justify-center disabled:opacity-50"
                >
                  {capturedPhotos.length > 0 ? (
                    <img
                      src={capturedPhotos[capturedPhotos.length - 1]}
                      alt="Mini Preview"
                      className="w-full h-full object-cover"
                    />
                  ) : layoutConfig?.customFrame?.imageUrl || layoutConfig?.frameUrl || layoutConfig?.frameImageUrl ? (
                    <div className="w-full h-full relative bg-stone-900 flex items-center justify-center p-0.5">
                      <img
                        src={layoutConfig?.customFrame?.imageUrl || layoutConfig?.frameUrl || layoutConfig?.frameImageUrl}
                        alt="Frame Template"
                        className="w-full h-full object-contain"
                      />
                      <div className="absolute inset-x-0 bottom-0 py-0.5 bg-black/70 text-[8px] font-semibold text-white/90 text-center tracking-wider uppercase">
                        Frame
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-0.5 text-white/60">
                      <ImageIcon size={18} />
                      <span className="text-[8px] font-semibold uppercase tracking-wider">Frame</span>
                    </div>
                  )}
                  {capturedPhotos.length > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 border-2 border-white text-white font-mono text-[9px] font-bold flex items-center justify-center shadow">
                      {capturedPhotos.length}
                    </span>
                  )}
                  {pendingHdCount > 0 && (
                    <span
                      title={`Mengunduh ${pendingHdCount} foto HD...`}
                      className="absolute bottom-1 left-1 overflow-hidden flex items-center gap-1 pl-1.5 pr-2 py-0.5 rounded-full bg-black/65 border border-white/25 text-white text-[9px] font-semibold tracking-wide shadow-[0_4px_12px_rgba(0,0,0,0.35)] backdrop-blur-md select-none"
                    >
                      <Loader2 size={10} strokeWidth={2.5} className="animate-spin text-white shrink-0" />
                      HD
                      <span className="absolute inset-x-0 bottom-0 h-[1.5px] bg-gradient-to-r from-white/0 via-white/80 to-white/0 animate-pulse" />
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Helper text */}
            <p className="text-center text-[11px] font-medium text-white/80 drop-shadow">
              {countdown !== null
                ? 'Sedang menghitung mundur...'
                : totalPhotos > 1
                  ? capturedPhotos.length >= totalPhotos
                    ? 'Semua pose selesai! Klik preview untuk melihat hasil.'
                    : `Ambil Pose ${capturedPhotos.length + 1} dari ${totalPhotos}`
                  : 'Ketuk tombol kamera untuk mengambil foto'}
            </p>
          </>
        )}
      </div>

      {/* 3-State Mini Preview Modal */}
      <FrameMiniPreviewModal
        isOpen={isMiniPreviewOpen}
        onClose={() => setIsMiniPreviewOpen(false)}
        capturedPhotos={capturedPhotos}
        totalPhotos={totalPhotos}
        layoutConfig={layoutConfig}
        pendingSlotIndices={Array.from(tetherShotMapRef.current.values())}
        onRetakeLastPose={handleRetakeLastPose}
        onResetAll={handleResetAllPhotos}
      />

      {/* Translucent Camera Picker Modal */}
      <AnimatePresence>
        {isCameraPickerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            onClick={() => setIsCameraPickerOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-black/75 backdrop-blur-xl border border-white/25 text-white shadow-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/15">
                <div className="flex items-center gap-2">
                  <Camera size={16} className="text-white/85" />
                  <h3 className="text-sm font-bold">Pilih Kamera</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCameraPickerOpen(false)}
                  aria-label="Tutup"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="p-3 space-y-1.5 max-h-[60vh] overflow-y-auto">
                {videoDevices.length > 0 ? (
                  videoDevices.map((dev, idx) => {
                    const isSelected = dev.deviceId === selectedDeviceId;
                    return (
                      <button
                        key={dev.deviceId || idx}
                        type="button"
                        onClick={() => {
                          setSelectedDeviceId(dev.deviceId);
                          try {
                            window.localStorage.setItem(CAMERA_STORAGE_KEY, dev.deviceId);
                          } catch {}
                          setIsCameraPickerOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl text-left text-xs sm:text-sm font-medium transition cursor-pointer ${
                          isSelected
                            ? 'bg-white text-stone-900 font-bold shadow-md'
                            : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
                        }`}
                      >
                        <span className="truncate">{dev.label || `Camera ${idx + 1}`}</span>
                        {isSelected && <Check size={16} className="shrink-0 text-emerald-600" strokeWidth={3} />}
                      </button>
                    );
                  })
                ) : (
                  <p className="text-center text-xs text-white/60 py-4">Tidak ada kamera lain terdeteksi.</p>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </div>
  );
}
