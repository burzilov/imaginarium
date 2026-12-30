import React, { useLayoutEffect, useRef } from "react";
import type { PlayerPublicView } from "../types";
import { trackPosition } from "../scoreTrack";
import { ElephantToken } from "./ElephantToken";

export interface SpacePos {
  n: number;
  x: number;
  y: number;
}

interface Props {
  player: PlayerPublicView;
  positions: SpacePos[];
  spread: number;
  stackIdx: number;
  compact: boolean;
  isStoryteller: boolean;
  previousScore?: number;
}

interface Point {
  left: number;
  top: number;
  jump?: boolean;
}

interface Snapshot extends Point {
  score: number;
  positions: SpacePos[];
}

const cellPoint = (p: SpacePos, spread = 0): Point => ({
  left: ((p.x + spread) / 1000) * 100,
  top: ((p.y - 24) / 360) * 100,
});

export const TrackElephant: React.FC<Props> = ({ player, positions, spread, stackIdx, compact, isStoryteller, previousScore }) => {
  const ref = useRef<HTMLDivElement>(null);
  const count = positions.length;
  const { cell, lap } = trackPosition(player.score, count);
  const target = cellPoint(positions[cell] ?? positions[0], spread);
  const last = useRef<Snapshot | null>(null);
  const resume = useRef<Snapshot | null>(null);
  const targetRef = useRef(target);
  targetRef.current = target;

  useLayoutEffect(() => {
    const el = ref.current;
    const end = targetRef.current;
    let from = resume.current ?? last.current;
    resume.current = null;
    const initial = last.current === null;
    if (!from && initial && previousScore !== undefined) {
      from = {
        ...cellPoint(positions[trackPosition(previousScore, count).cell] ?? positions[0]),
        score: previousScore,
        positions,
      };
    }
    last.current = { ...end, score: player.score, positions };

    if (!el || !from || from.score === player.score) return;
    if (typeof el.animate !== "function" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    const wrapped = player.score > from.score &&
      from.positions === positions &&
      trackPosition(from.score, count).lap < trackPosition(player.score, count).lap;

    const points: Point[] = [{ left: from.left, top: from.top }];
    if (wrapped) {
      const startCell = trackPosition(from.score, count).cell;
      for (let i = startCell + 1; i < count; i++) points.push(cellPoint(positions[i]));
      points.push({ ...cellPoint(positions[0]), jump: true });
      for (let i = 1; i < cell; i++) points.push(cellPoint(positions[i]));
    }
    points.push(end);

    const durations: number[] = [];
    for (let i = 1; i < points.length; i++) {
      durations.push(points[i].jump
        ? 100
        : Math.max(0.01, Math.hypot(
            (points[i].left - points[i - 1].left) * 10,
            (points[i].top - points[i - 1].top) * 3.6,
          )));
    }
    const total = durations.reduce((a, b) => a + b, 0);
    const frame = (p: Point, offset: number, opacity = 1): Keyframe => ({
      left: `${p.left}%`,
      top: `${p.top}%`,
      opacity,
      offset: Math.min(1, Math.max(0, offset)),
    });
    const frames: Keyframe[] = [frame(points[0], 0)];
    let elapsed = 0;
    for (let i = 1; i < points.length; i++) {
      const d = durations[i - 1];
      if (points[i].jump) {
        const mid = (elapsed + d / 2) / total;
        frames.push(frame(points[i - 1], mid, 0));
        frames.push(frame(points[i], mid, 0));
      }
      elapsed += d;
      frames.push(frame(points[i], elapsed / total));
    }
    frames[frames.length - 1].offset = 1;

    // CSS transitions take precedence over scripted animations, so suspend them.
    el.classList.add("track-elephant--moving");
    const restoreTransition = () => el.classList.remove("track-elephant--moving");
    const animation = el.animate(frames, {
      duration: wrapped ? 1100 : 850,
      easing: "ease-in-out",
    });
    animation.onfinish = restoreTransition;
    const start = from;
    return () => {
      if (animation.playState !== "finished" && (animation.playState !== "idle" || animation.pending)) {
        const parent = el.offsetParent as HTMLElement | null;
        const cs = window.getComputedStyle(el);
        const l = parseFloat(cs.left);
        const t = parseFloat(cs.top);
        if (initial && (animation.currentTime === null || Number(animation.currentTime) === 0)) {
          // Preserve the initial animation when StrictMode immediately reruns the effect.
          resume.current = start;
        }
        if (last.current && parent && parent.offsetWidth > 0 && parent.offsetHeight > 0 &&
            Number.isFinite(l) && Number.isFinite(t)) {
          last.current = {
            ...last.current,
            left: (l / parent.offsetWidth) * 100,
            top: (t / parent.offsetHeight) * 100,
          };
        }
        animation.cancel();
      }
      restoreTransition();
    };
  }, [player.score, positions]);

  useLayoutEffect(() => {
    if (last.current && !ref.current?.getAnimations?.().some((a) => a.playState === "running")) {
      last.current.left = target.left;
      last.current.top = target.top;
    }
  }, [target.left, target.top]);

  return (
    <div
      ref={ref}
      className={`track-elephant ${isStoryteller ? "track-elephant--storyteller" : ""}`}
      style={{
        left: `${target.left}%`,
        top: `${target.top}%`,
        zIndex: 10 + stackIdx,
      }}
      data-score={player.score}
      data-cell={cell}
      data-lap={lap}
      title={`${player.name}: ${player.score}${lap > 1 ? ` (круг ${lap})` : ""}`}
    >
      <ElephantToken color={player.color} size={compact ? 28 : 42} />
      {!compact && (
        <span className="track-elephant__label">
          {player.name}
          {lap > 1 && <span className="track-elephant__lap">круг {lap}</span>}
        </span>
      )}
      {compact && lap > 1 && <span className="track-elephant__lap track-elephant__lap--compact">круг {lap}</span>}
    </div>
  );
};
