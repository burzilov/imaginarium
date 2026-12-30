import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Card } from "../types";

export interface ZoomItem {
  card: Card;
  badge?: string;
  subtitle?: string;
  disabledActionReason?: string;
}

interface Props {
  items: ZoomItem[];
  initialIndex: number;
  actionLabel?: string;
  onAction?: (card: Card) => void;
  onClose: () => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;

export const CardZoomModal: React.FC<Props> = ({
  items,
  initialIndex,
  actionLabel,
  onAction,
  onClose,
}) => {
  const [index, setIndex] = useState(Math.max(0, Math.min(initialIndex, items.length - 1)));
  const [scale, setScale] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; scale: number; midX: number; midY: number; tx: number; ty: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const current = items[index];

  const clampTransform = useCallback((nextScale: number, nextTx: number, nextTy: number) => {
    const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, nextScale));
    if (s <= 1.01) {
      return { s: 1, x: 0, y: 0 };
    }
    const rect = stageRef.current?.getBoundingClientRect();
    const maxX = rect ? ((rect.width * (s - 1)) / 2) * 0.95 : 220 * (s - 1);
    const maxY = rect ? ((rect.height * (s - 1)) / 2) * 0.95 : 320 * (s - 1);
    return {
      s,
      x: Math.max(-maxX, Math.min(maxX, nextTx)),
      y: Math.max(-maxY, Math.min(maxY, nextTy)),
    };
  }, []);

  const resetZoom = useCallback(() => {
    setScale(1);
    setTx(0);
    setTy(0);
  }, []);

  const goPrev = useCallback(() => {
    if (items.length <= 1) return;
    setIndex((i) => (i - 1 + items.length) % items.length);
    resetZoom();
  }, [items.length, resetZoom]);

  const goNext = useCallback(() => {
    if (items.length <= 1) return;
    setIndex((i) => (i + 1) % items.length);
    resetZoom();
  }, [items.length, resetZoom]);

  const zoomBy = useCallback(
    (factor: number) => {
      const clamped = clampTransform(scale * factor, tx * factor, ty * factor);
      setScale(clamped.s);
      setTx(clamped.x);
      setTy(clamped.y);
    },
    [clampTransform, scale, tx, ty]
  );

  const toggleDoubleTapZoom = useCallback(
    (clientX: number, clientY: number) => {
      if (scale > 1.2) {
        resetZoom();
        return;
      }
      const rect = stageRef.current?.getBoundingClientRect();
      const targetScale = 2.5;
      let nextTx = 0;
      let nextTy = 0;
      if (rect) {
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        nextTx = (cx - clientX) * (targetScale - 1);
        nextTy = (cy - clientY) * (targetScale - 1);
      }
      const clamped = clampTransform(targetScale, nextTx, nextTy);
      setScale(clamped.s);
      setTx(clamped.x);
      setTy(clamped.y);
    },
    [clampTransform, resetZoom, scale]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "ArrowRight") goNext();
      else if (e.key === "+" || e.key === "=") zoomBy(1.35);
      else if (e.key === "-") zoomBy(1 / 1.35);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goNext, goPrev, onClose, zoomBy]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = {
        dist: Math.max(dist, 1),
        scale,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
        tx,
        ty,
      };
      dragStartRef.current = null;
    } else if (pointersRef.current.size === 1) {
      dragStartRef.current = { x: e.clientX, y: e.clientY, tx, ty, moved: false };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const ratio = dist / pinchStartRef.current.dist;
      const nextScale = pinchStartRef.current.scale * ratio;
      const nextTx = pinchStartRef.current.tx + (midX - pinchStartRef.current.midX);
      const nextTy = pinchStartRef.current.ty + (midY - pinchStartRef.current.midY);
      const clamped = clampTransform(nextScale, nextTx, nextTy);
      setScale(clamped.s);
      setTx(clamped.x);
      setTy(clamped.y);
      return;
    }

    if (pointersRef.current.size === 1 && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      if (Math.hypot(dx, dy) > 8) {
        dragStartRef.current.moved = true;
      }
      if (scale > 1.01) {
        const clamped = clampTransform(scale, dragStartRef.current.tx + dx, dragStartRef.current.ty + dy);
        setTx(clamped.x);
        setTy(clamped.y);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }

    if (pointersRef.current.size === 0 && start) {
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      // Swipe left/right to switch card when at 1x zoom
      if (scale <= 1.05 && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        if (dx < 0) goNext();
        else goPrev();
      } else if (!start.moved) {
        // Detect double-tap
        const now = Date.now();
        if (
          lastTapRef.current &&
          now - lastTapRef.current.time < 320 &&
          Math.hypot(e.clientX - lastTapRef.current.x, e.clientY - lastTapRef.current.y) < 36
        ) {
          toggleDoubleTapZoom(e.clientX, e.clientY);
          lastTapRef.current = null;
        } else {
          lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
        }
      }
      dragStartRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    zoomBy(factor);
  };

  if (!current) return null;

  return (
    <div className="zoom-modal" role="dialog" aria-modal="true" aria-label="Просмотр карты">
      <div className="zoom-modal__top">
        <div className="zoom-modal__meta">
          {current.badge && <span className="zoom-modal__badge">{current.badge}</span>}
          <span className="zoom-modal__counter">
            {index + 1} / {items.length}
          </span>
          {current.card.title && <span className="zoom-modal__title">{current.card.title}</span>}
        </div>
        <div className="zoom-modal__controls">
          <button
            type="button"
            className="icon-btn"
            onClick={() => zoomBy(1 / 1.35)}
            disabled={scale <= 1.01}
            aria-label="Уменьшить"
          >
            −
          </button>
          <button type="button" className="icon-btn zoom-modal__pct" onClick={resetZoom} aria-label="Сбросить масштаб">
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => zoomBy(1.35)}
            disabled={scale >= MAX_SCALE - 0.05}
            aria-label="Приблизить"
          >
            +
          </button>
          <button type="button" className="icon-btn icon-btn--close" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className="zoom-modal__stage"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      >
        {items.length > 1 && scale <= 1.05 && (
          <button
            type="button"
            className="zoom-modal__nav zoom-modal__nav--prev"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={goPrev}
            aria-label="Предыдущая карта"
          >
            ‹
          </button>
        )}

        <img
          src={current.card.full}
          alt={current.card.title || "Карта"}
          draggable={false}
          className="zoom-modal__img"
          style={{
            transform: `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`,
            cursor: scale > 1.01 ? "grab" : "zoom-in",
          }}
        />

        {items.length > 1 && scale <= 1.05 && (
          <button
            type="button"
            className="zoom-modal__nav zoom-modal__nav--next"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={goNext}
            aria-label="Следующая карта"
          >
            ›
          </button>
        )}
      </div>

      <div className="zoom-modal__bottom">
        <div className="zoom-modal__hint">
          {current.card.author || current.card.year
            ? [current.card.author, current.card.year].filter(Boolean).join(", ")
            : "Двойной тап или сведение пальцев — масштаб; свайп — следующая карта"}
        </div>
        {current.subtitle && <div className="zoom-modal__subtitle">{current.subtitle}</div>}
        {actionLabel && onAction && (
          <button
            type="button"
            className="btn btn--gold zoom-modal__action"
            disabled={Boolean(current.disabledActionReason)}
            onClick={() => {
              onAction(current.card);
              onClose();
            }}
          >
            {current.disabledActionReason ? current.disabledActionReason : actionLabel}
          </button>
        )}
      </div>
    </div>
  );
};
