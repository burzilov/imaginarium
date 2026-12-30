import { useRef, type MouseEvent } from "react";

const DOUBLE_TAP_MS = 300;

export function useCardTap(context: string) {
  const lastTap = useRef<{ key: string; time: number } | null>(null);
  const opened = useRef<{ key: string; time: number } | null>(null);

  return (group: string, id: string, onZoom: () => void, onSelect?: () => void) => {
    const key = `${context}:${group}:${id}`;
    return {
      onClick: (_e: MouseEvent<HTMLElement>) => {
        const now = Date.now();
        onSelect?.();
        const prev = lastTap.current;
        if (prev && prev.key === key && now - prev.time <= DOUBLE_TAP_MS) {
          lastTap.current = null;
          opened.current = { key, time: now };
          onZoom();
        } else {
          opened.current = null;
          lastTap.current = { key, time: now };
        }
      },
      // Support the browser's native mouse double-click if it is slightly slower.
      onDoubleClick: (e: MouseEvent<HTMLElement>) => {
        e.stopPropagation();
        const now = Date.now();
        if (opened.current?.key === key && now - opened.current.time < 1000) return;
        const prev = lastTap.current;
        if (prev && prev.key === key && now - prev.time < 1000) {
          lastTap.current = null;
          opened.current = { key, time: now };
          onSelect?.();
          onZoom();
        }
      },
    };
  };
}
