import { ChevronLeft, ChevronRight, Columns2, Crop, ImagePlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ImageCompare } from './ImageCompare';

export function Toast({ message }) {
  return message ? <div className="toast show">{message}</div> : null;
}

export function Modal({ title, children, onClose, className = '', backdropClassName = '' }) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className={`modal-backdrop ${backdropClassName}`.trim()} onClick={onClose}>
      <section className={`modal-card ${className}`.trim()} onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>{title}</strong>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title = '请确认',
  message,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCancel?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <Modal
      title={title}
      onClose={onCancel}
      className="confirm-dialog"
      backdropClassName="confirm-dialog-backdrop"
    >
      <div className="confirm-dialog-body" role="alertdialog" aria-modal="true" aria-label={title}>
        <p className="confirm-dialog-message">{message}</p>
        <div className="confirm-dialog-actions">
          <button type="button" className="secondary" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? 'danger-btn' : 'primary'}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ImagePreview({
  results,
  index,
  onSelect,
  actions = null,
  compareUrl = null,
  compareLabel = '原娃参考',
}) {
  const item = results[index];
  const [comparing, setComparing] = useState(false);
  const showCompare = Boolean(comparing && compareUrl);

  useEffect(() => {
    if (!compareUrl) setComparing(false);
  }, [compareUrl]);

  useEffect(() => {
    if (results.length <= 1) return;
    const handleKeyDown = (event) => {
      if (event.key === 'ArrowLeft' && index > 0) {
        event.preventDefault();
        onSelect(index - 1);
      } else if (event.key === 'ArrowRight' && index < results.length - 1) {
        event.preventDefault();
        onSelect(index + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [index, results.length, onSelect]);

  if (!item) return null;

  return (
    <div className="image-preview">
      <div className="image-preview-stage">
        {showCompare ? (
          <ImageCompare
            beforeUrl={compareUrl}
            afterUrl={item.url}
            beforeLabel={compareLabel}
            afterLabel={`生成结果 ${index + 1}`}
          />
        ) : (
          <img
            src={item.url}
            alt={`生成结果 ${index + 1}`}
            referrerPolicy="no-referrer"
            onError={(event) => {
              if (item.fallbackUrl && event.currentTarget.dataset.fallbackApplied !== '1') {
                event.currentTarget.dataset.fallbackApplied = '1';
                event.currentTarget.src = item.fallbackUrl;
              }
            }}
          />
        )}
      </div>
      {(results.length > 1 || actions || compareUrl) && (
        <div className="image-preview-footer">
          {results.length > 1 && (
            <div className="image-preview-controls">
              <button
                className="secondary"
                aria-label="上一张图片"
                disabled={index === 0}
                onClick={() => onSelect(index - 1)}
              >
                <ChevronLeft size={16} />
                上一张
              </button>
              <span>
                {index + 1} / {results.length}
              </span>
              <button
                className="secondary"
                aria-label="下一张图片"
                disabled={index === results.length - 1}
                onClick={() => onSelect(index + 1)}
              >
                下一张
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          {(compareUrl || actions) && (
            <div className="image-preview-actions">
              {compareUrl && (
                <button
                  type="button"
                  className={`secondary compact-btn ${showCompare ? 'active-toggle' : ''}`}
                  aria-pressed={showCompare}
                  onClick={() => setComparing((current) => !current)}
                >
                  <Columns2 size={14} />
                  {showCompare ? '退出对比' : '对比原娃'}
                </button>
              )}
              {actions}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ImageSlot({
  title,
  hint,
  value,
  onChange,
  onRemove,
  onCrop,
  headerActions = null,
  extraContent = null,
}) {
  const input = useRef();
  const [dragging, setDragging] = useState(false);

  const readImageFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => onChange({ url: ev.target.result, name: file.name });
    reader.readAsDataURL(file);
  };

  return (
    <div
      className={`image-slot ${dragging ? 'dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const file = Array.from(e.dataTransfer?.files || []).find((f) =>
          f.type ? f.type.startsWith('image/') : true
        );
        if (file) readImageFile(file);
      }}
    >
      <div className="slot-head">
        <span className="micro-label">{title}</span>
        {headerActions && <div className="slot-quick-actions">{headerActions}</div>}
      </div>
      {value ? (
        <div className="slot-preview">
          <img src={value.url} alt={title} />
          <div className="slot-meta">
            <strong>{value.name}</strong>
            <small>{hint}</small>
          </div>
          {onCrop && (
            <button
              type="button"
              className="crop-image"
              onClick={onCrop}
              aria-label="裁剪图片"
              title="裁剪图片"
            >
              <Crop size={14} />
            </button>
          )}
          <button type="button" className="remove-image" onClick={onRemove} aria-label="移除图片">
            <X size={15} />
          </button>
        </div>
      ) : (
        <button type="button" className="upload-card" onClick={() => input.current?.click()}>
          <ImagePlus size={22} />
          <strong>{title}</strong>
          <small>{hint}</small>
          <span>{dragging ? '松开以上传图片' : '选择或拖拽图片'}</span>
        </button>
      )}
      {extraContent}
      <input
        ref={input}
        hidden
        type="file"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          readImageFile(file);
        }}
      />
    </div>
  );
}

export function Range({ label, value, setValue }) {
  return (
    <label className="range">
      <span>
        {label}
        <b>{value}%</b>
      </span>
      <input
        type="range"
        min="0"
        max="100"
        value={value}
        onChange={(e) => setValue(Number(e.target.value))}
      />
    </label>
  );
}
