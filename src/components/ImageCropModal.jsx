import { useCallback, useState } from 'react';
import Cropper from 'react-easy-crop';
import { Check, ZoomIn } from 'lucide-react';
import { Modal } from './UI';

const ASPECT_OPTIONS = [
  { key: 'free', label: '自由', value: null },
  { key: '3:4', label: '3:4', value: 3 / 4 },
  { key: '1:1', label: '1:1', value: 1 },
  { key: '4:3', label: '4:3', value: 4 / 3 },
];

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败，无法裁剪'));
    img.src = src;
  });
}

async function getCroppedPngDataUrl(imageSrc, pixelCrop) {
  const img = await loadImage(imageSrc);
  const naturalWidth = img.naturalWidth || img.width || 1;
  const naturalHeight = img.naturalHeight || img.height || 1;
  const x = Math.max(0, Math.round(pixelCrop?.x ?? 0));
  const y = Math.max(0, Math.round(pixelCrop?.y ?? 0));
  const width = Math.max(1, Math.min(naturalWidth - x, Math.round(pixelCrop?.width ?? naturalWidth)));
  const height = Math.max(
    1,
    Math.min(naturalHeight - y, Math.round(pixelCrop?.height ?? naturalHeight))
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持画布裁剪');
  ctx.drawImage(img, x, y, width, height, 0, 0, width, height);
  return canvas.toDataURL('image/png');
}

export function ImageCropModal({ image, title = '裁剪图片', onCancel, onConfirm }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [aspectKey, setAspectKey] = useState('free');
  const [naturalAspect, setNaturalAspect] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedOption =
    ASPECT_OPTIONS.find((item) => item.key === aspectKey) || ASPECT_OPTIONS[0];
  const activeAspect = selectedOption.value ?? naturalAspect;

  const handleCropComplete = useCallback((_croppedArea, pixels) => {
    setCroppedAreaPixels(pixels);
  }, []);

  const handleMediaLoaded = useCallback((mediaSize) => {
    if (mediaSize?.naturalWidth && mediaSize?.naturalHeight) {
      setNaturalAspect(mediaSize.naturalWidth / mediaSize.naturalHeight);
    }
  }, []);

  async function handleConfirm() {
    if (!image || saving) return;
    setSaving(true);
    setError('');
    try {
      const croppedDataUrl = await getCroppedPngDataUrl(image, croppedAreaPixels);
      await onConfirm?.(croppedDataUrl);
    } catch (err) {
      setError(err?.message || '裁剪失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={title} className="crop-modal" onClose={onCancel}>
      <div className="crop-stage">
        <Cropper
          image={image}
          crop={crop}
          zoom={zoom}
          minZoom={1}
          maxZoom={3}
          aspect={activeAspect}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={handleCropComplete}
          onMediaLoaded={handleMediaLoaded}
          showGrid
        />
      </div>

      <div className="crop-controls">
        <div className="crop-aspect-group" role="group" aria-label="裁剪比例">
          {ASPECT_OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              className={`filter-chip ${aspectKey === option.key ? 'active' : ''}`}
              aria-pressed={aspectKey === option.key}
              onClick={() => setAspectKey(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <label className="crop-zoom-control">
          <span>
            <ZoomIn size={14} />
            缩放
          </span>
          <input
            type="range"
            aria-label="裁剪缩放"
            min="1"
            max="3"
            step="0.05"
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
          />
          <b>{zoom.toFixed(1)}×</b>
        </label>
      </div>

      {error && (
        <p className="crop-error" role="alert">
          {error}
        </p>
      )}

      <div className="crop-footer">
        <button type="button" className="secondary" onClick={onCancel} disabled={saving}>
          取消
        </button>
        <button type="button" className="primary" onClick={handleConfirm} disabled={saving}>
          <Check size={15} />
          {saving ? '裁剪中…' : '确认裁剪'}
        </button>
      </div>
    </Modal>
  );
}
