import React, { useMemo } from "react";
import type { PlayerPublicView } from "../types";
import { trackCellCount, trackMaxSpace, trackPosition } from "../scoreTrack";
import { TrackElephant, type SpacePos } from "./TrackElephant";

interface Props {
  players: PlayerPublicView[];
  targetScore: number;
  compact?: boolean;
  storytellerId?: string;
  previousScores?: Record<string, number>;
}

// Generate a graceful S-curve winding track from 0 to maxSpace inside a 1000x360 viewBox
function buildTrackPositions(maxSpace: number): SpacePos[] {
  const rows = 3;
  const perRow = Math.ceil((maxSpace + 1) / rows);
  const padX = 58;
  const width = 1000 - padX * 2;
  const rowY = [78, 185, 292];

  const list: SpacePos[] = [];
  for (let i = 0; i <= maxSpace; i++) {
    const row = Math.min(rows - 1, Math.floor(i / perRow));
    const idxInRow = i - row * perRow;
    const countInThisRow = row === rows - 1 ? maxSpace + 1 - row * perRow : perRow;
    const frac = countInThisRow > 1 ? idxInRow / (countInThisRow - 1) : 0;
    const directedFrac = row % 2 === 0 ? frac : 1 - frac;
    const wave = Math.sin(directedFrac * Math.PI * 2) * 14;
    list.push({
      n: i,
      x: padX + directedFrac * width,
      y: rowY[row] + wave,
    });
  }
  return list;
}

export const ScoreTrack: React.FC<Props> = ({ players, targetScore, compact = false, storytellerId, previousScores }) => {
  const maxSpace = trackMaxSpace(targetScore);
  const positions = useMemo(() => buildTrackPositions(maxSpace), [maxSpace]);

  const pathD = useMemo(() => {
    if (positions.length === 0) return "";
    return positions
      .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(" ");
  }, [positions]);

  // Group players on the same cell so tokens fan out neatly without hiding each other
  const playersByCell = useMemo(() => {
    const map = new Map<number, PlayerPublicView[]>();
    for (const pl of players) {
      const { cell } = trackPosition(pl.score, positions.length);
      const arr = map.get(cell) ?? [];
      arr.push(pl);
      map.set(cell, arr);
    }
    return map;
  }, [players, positions]);

  return (
    <div className={`score-track ${compact ? "score-track--compact" : "score-track--board"}`}>
      <div className="score-track__stage">
        <svg viewBox="0 0 1000 360" className="score-track__svg" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="trackGold" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#d4a24c" stopOpacity="0.35" />
              <stop offset="50%" stopColor="#f5d388" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#e8b85b" stopOpacity="0.95" />
            </linearGradient>
            <radialGradient id="cloudGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#2c3368" />
              <stop offset="100%" stopColor="#161b3e" />
            </radialGradient>
          </defs>

          {/* Decorative constellations */}
          <g opacity="0.35" fill="#f7df9d">
            <circle cx="140" cy="28" r="2" />
            <circle cx="380" cy="36" r="1.5" />
            <circle cx="640" cy="24" r="2.2" />
            <circle cx="880" cy="34" r="1.8" />
            <circle cx="240" cy="136" r="1.5" />
            <circle cx="770" cy="240" r="1.8" />
            <circle cx="490" cy="342" r="2" />
          </g>

          {/* Track ribbon */}
          <path d={pathD} fill="none" stroke="rgba(232, 184, 91, 0.18)" strokeWidth="26" strokeLinecap="round" strokeLinejoin="round" />
          <path d={pathD} fill="none" stroke="url(#trackGold)" strokeWidth="4" strokeDasharray="8 8" strokeLinecap="round" />

          {/* Spaces */}
          {positions.map((pos) => {
            const isFinish = pos.n === maxSpace;
            const isMilestone = pos.n === 0 || pos.n % 5 === 0 || isFinish;
            return (
              <g key={pos.n} transform={`translate(${pos.x}, ${pos.y})`}>
                <circle
                  r={isFinish ? 21 : isMilestone ? 17 : 13.5}
                  fill={isFinish ? "#e8b85b" : "url(#cloudGlow)"}
                  stroke={isFinish ? "#fff4d1" : isMilestone ? "#e8b85b" : "rgba(232,184,91,0.45)"}
                  strokeWidth={isFinish ? 2.8 : isMilestone ? 2 : 1.3}
                />
                <text
                  textAnchor="middle"
                  dy="0.35em"
                  fontSize={isFinish ? 14 : isMilestone ? 12.5 : 11}
                  fontWeight={isMilestone ? 700 : 500}
                  fill={isFinish ? "#14162d" : isMilestone ? "#f8df9c" : "#c7cce6"}
                >
                  {pos.n}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Animated HTML layer for flying-elephant tokens so CSS transitions glide smoothly */}
        <div className="score-track__tokens">
          {players.map((pl) => {
            const { cell } = trackPosition(pl.score, positions.length);
            const stack = playersByCell.get(cell) ?? [pl];
            const stackIdx = stack.findIndex((x) => x.id === pl.id);
            const spread = stack.length > 1 ? (stackIdx - (stack.length - 1) / 2) * 18 : 0;
            return (
              <TrackElephant
                key={pl.id}
                player={pl}
                positions={positions}
                spread={spread}
                stackIdx={stackIdx}
                compact={compact}
                isStoryteller={pl.id === storytellerId}
                previousScore={previousScores?.[pl.id]}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const LapIndicator: React.FC<{ score: number; targetScore: number }> = ({ score, targetScore }) => {
  const { lap } = trackPosition(score, trackCellCount(targetScore));
  if (lap <= 1) return null;
  return <span className="score-lap">круг {lap}</span>;
};
