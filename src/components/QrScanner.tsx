import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { t } from '../lib/i18n';

/** Live camera QR reader. `onResult` is called once with the decoded text. */
export function QrScanner({ onResult }: { onResult: (text: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const scan = () => {
      const video = videoRef.current;
      if (!active || !video || !ctx) return;
      if (video.videoWidth > 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(data, canvas.width, canvas.height);
        if (code?.data) {
          active = false;
          onResultRef.current(code.data);
          return;
        }
      }
      timer = window.setTimeout(scan, 200);
    };

    const startCamera = async () => {
      try {
        const opened = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 640 } },
          audio: false,
        });
        if (!active || !videoRef.current) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        videoRef.current.srcObject = opened;
        await videoRef.current.play();
        scan();
      } catch {
        if (active) setError(t('Kamera ochilmadi. Kontur raqamini qo‘lda kiriting.'));
      }
    };
    void startCamera();

    return () => {
      active = false;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  if (error) return <div className="text-xs text-amber-300">{error}</div>;
  return (
    <div className="space-y-1.5">
      <video ref={videoRef} playsInline muted className="w-full max-h-72 rounded-lg bg-black object-cover" />
      <div className="text-xs text-slate-400 text-center">{t('QR-kodni kameraga tuting')}</div>
    </div>
  );
}
