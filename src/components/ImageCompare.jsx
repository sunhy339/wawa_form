import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronsLeftRight } from 'lucide-react';

function clampPercent(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function ImageCompare({
  beforeUrl,
  afterUrl,
  beforeLabel = '原娃参考',
  afterLabel = '生成结果',
}) {
  const [percent, setPercent] = useState(50);
  const [dragging, setDragging] = useState(false);
  const stageRef = useRef(null);

  const updateFromClientX = useCallback((clientX) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const next = ((clientX - rect.left) / rect.width) * 100;
    setPercent(clampPercent(next));
  }, []);

  useEffect(() => {
    if (!dragging) return;
    const handleMouseMove = (event) => updateFromClientX(event.clientX);
    const handleTouchMove = (event) => {
      const touch = event.touches?.[0];
      if (touch) updateFromClientX(touch.clientX);
    };
    const stopDragging = () => setDragging(false);

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', stopDragging);
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', stopDragging);
    window.addEventListener('touchcancel', stopDragging);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', stopDragging);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', stopDragging);
      window.removeEventListener('touchcancel', stopDragging);
    };
  }, [dragging, updateFromClientX]);

  return (
    <div className={`image-compare ${dragging ? 'dragging' : ''}`}>
      <div
        ref={stageRef}
        className="image-compare-stage"
        onMouseDown={(event) => {
          event.preventDefault();
          setDragging(true);
          updateFromClientX(event.clientX);
        }}
        onTouchStart={(event) => {
          const touch = event.touches?.[0];
          if (!touch) return;
          setDragging(true);
          updateFromClientX(touch.clientX);
        }}
      >
        <img
          className="image-compare-img image-compare-after"
          src={afterUrl}
          alt={afterLabel}
          draggable={false}
        />
        <div
          className="image-compare-before-layer"
          style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }}
        >
          <img
            className="image-compare-img image-compare-before"
            src={beforeUrl}
            alt={beforeLabel}
            draggable={false}
          />
        </div>

        <div className="image-compare-divider" style={{ left: `${percent}%` }} aria-hidden="true">
          <span className="image-compare-handle">
            <ChevronsLeftRight size={14} />
          </span>
        </div>

        <span className="image-compare-badge image-compare-badge-before">{beforeLabel}</span>
        <span className="image-compare-badge image-compare-badge-after">{afterLabel}</span>
      </div>

      <div className="image-compare-bar">
        <span>{beforeLabel}</span>
        <input
          type="range"
          aria-label="对比滑块"
          min="0"
          max="100"
          value={percent}
          onChange={(event) => setPercent(clampPercent(Number(event.target.value)))}
        />
        <span>{afterLabel}</span>
        <b>{percent}%</b>
      </div>
    </div>
  );
}
