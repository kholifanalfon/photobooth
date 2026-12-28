import { useState, useRef } from 'react';
import { resolveApiUrl } from '../../utils/apiConfig.js';

export function useFrameUpload({
  customFrame,
  canvasW,
  canvasH,
  activeSlots,
  commitSlots,
  onUpdateFrame,
  setToastMessage,
}) {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const fileInputRef = useRef(null);

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setUploadError('File harus berupa gambar (PNG, JPG, atau WebP)');
      return;
    }

    try {
      setIsUploading(true);
      setUploadError(null);

      const formData = new FormData();
      formData.append('video', file);
      formData.append('category', 'frames');

      const endpoint = resolveApiUrl('/api/photos/upload-video?category=frames');
      const res = await fetch(endpoint, {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      const uploadedUrl = data.videoUrl || data.mediaUrl || data.url || data.data?.url;
      if (!res.ok || !data.success || !uploadedUrl) {
        throw new Error(data.error?.message || data.message || 'Gagal mengunggah file frame');
      }

      let naturalW = 0;
      let naturalH = 0;
      if (typeof window !== 'undefined' && typeof window.Image !== 'undefined') {
        try {
          const probeImg = new window.Image();
          await new Promise((resolve) => {
            probeImg.onload = () => {
              naturalW = probeImg.naturalWidth;
              naturalH = probeImg.naturalHeight;
              resolve();
            };
            probeImg.onerror = () => resolve();
            probeImg.src = resolveApiUrl(uploadedUrl);
          });
        } catch {
          // ignore probe errors
        }
      }

      const shouldMatchImage = customFrame?.paperSize === 'image';
      const isNarrowRatio = !shouldMatchImage && naturalW > 0 && naturalH > 0 && naturalW / naturalH < 0.55;
      const nextCanvasW = shouldMatchImage && naturalW > 0 ? naturalW : canvasW;
      const nextCanvasH = shouldMatchImage && naturalH > 0 ? naturalH : canvasH;

      let updatedSlots = activeSlots;
      if (
        shouldMatchImage &&
        naturalW > 0 &&
        naturalH > 0 &&
        (naturalW !== canvasW || naturalH !== canvasH)
      ) {
        const scaleX = naturalW / canvasW;
        const scaleY = naturalH / canvasH;
        updatedSlots = activeSlots.map((s) => ({
          ...s,
          x: Math.round(s.x * scaleX),
          y: Math.round(s.y * scaleY),
          width: Math.max(10, Math.round(s.width * scaleX)),
          height: Math.max(10, Math.round(s.height * scaleY)),
          radius: Math.max(0, Math.round((s.radius || 0) * Math.min(scaleX, scaleY))),
          borderWidth: Math.max(0, Math.round((s.borderWidth || 0) * Math.min(scaleX, scaleY))),
        }));
        commitSlots(updatedSlots, true);
      }

      const targetW = isNarrowRatio ? Math.round(nextCanvasW / 2) : nextCanvasW;

      onUpdateFrame({
        imageUrl: uploadedUrl,
        frameUrl: uploadedUrl,
        stripFrameUrl: uploadedUrl,
        frameNaturalWidth: naturalW,
        frameNaturalHeight: naturalH,
        width: nextCanvasW,
        height: nextCanvasH,
        orientation: shouldMatchImage
          ? naturalW >= naturalH
            ? 'landscape'
            : 'portrait'
          : customFrame?.orientation || 'portrait',
        slots: updatedSlots,
        layerMode: file.type.includes('png') ? 'overlay' : 'background',
        imageX: 0,
        imageY: 0,
        imageWidth: targetW,
        imageHeight: nextCanvasH,
        imageMirror: isNarrowRatio,
        mirrorImageX: targetW,
        mirrorImageY: 0,
        mirrorImageWidth: targetW,
        mirrorImageHeight: nextCanvasH,
        mirrorImageFlip: false,
      });

      setToastMessage('Frame berhasil diunggah');
      setTimeout(() => setToastMessage(''), 2500);
    } catch (err) {
      setUploadError(err.message || 'Terjadi kesalahan saat mengunggah frame');
    } finally {
      setIsUploading(false);
    }
  };

  return {
    isUploading,
    uploadError,
    fileInputRef,
    handleFileUpload,
  };
}
