import React from "react";
import { ELEPHANT_COLORS, type ClientState, type PlayerPublicView } from "../types";
import { ElephantToken } from "./ElephantToken";

const confetti = [
  { x: 7, y: 27, r: -25, color: "#f7db96", type: "rect" },
  { x: 17, y: 10, r: 30, color: "#3fa9f5", type: "rect" },
  { x: 34, y: 5, r: -15, color: "#ec6fa8", type: "dot" },
  { x: 78, y: 9, r: 35, color: "#f7db96", type: "star" },
  { x: 91, y: 29, r: -30, color: "#34c77b", type: "rect" },
  { x: 94, y: 57, r: 20, color: "#ec6fa8", type: "dot" },
  { x: 91, y: 75, r: -40, color: "#f7db96", type: "rect" },
  { x: 5, y: 62, r: 35, color: "#9b6bff", type: "rect" },
  { x: 15, y: 80, r: -20, color: "#3fa9f5", type: "dot" },
  { x: 22, y: 40, r: 0, color: "#fff3bd", type: "star" },
  { x: 62, y: 3, r: 20, color: "#2dc4b6", type: "rect" },
  { x: 96, y: 13, r: 0, color: "#fff3bd", type: "dot" },
];

function pluralScore(score: number): string {
  const a = score % 10;
  const b = score % 100;
  if (a === 1 && b !== 11) return "очко";
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return "очка";
  return "очков";
}

export const WinnerDance: React.FC<{ state: ClientState; board?: boolean }> = ({ state, board = false }) => {
  const winners = (state.winnerIds ?? [])
    .map((id) => state.players.find((p) => p.id === id))
    .filter((p): p is PlayerPublicView => Boolean(p));

  if (winners.length === 0) return null;

  const sizeClass = winners.length === 1
    ? "winner-dance--single"
    : winners.length === 2
    ? "winner-dance--double"
    : "winner-dance--many";

  return (
    <div className={`winner-dance ${sizeClass}${board ? " winner-dance--board" : ""}`}>
      {winners.map((winner, index) => {
        const color = ELEPHANT_COLORS.find((c) => c.id === winner.color) ?? ELEPHANT_COLORS[1];
        return (
          <div
            className="winner-dance__item"
            key={winner.id}
            data-winner-id={winner.id}
            style={{ "--winner-color": color.hex, "--dance-delay": `${-index * 0.55}s` } as React.CSSProperties}
          >
            <div className="winner-dance__stage">
              <svg className="winner-dance__decor" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
                <ellipse cx="48" cy="88" rx="23" ry="4" fill={color.hex} fillOpacity="0.32" className="winner-dance__shadow" />
                <path d="M25 88C35 93 61 93 71 88" stroke="#f7db96" strokeWidth="1.2" strokeLinecap="round" fill="none" />
                {confetti.map((c, i) => (
                  <g key={i} transform={`translate(${c.x * 0.92 + 4} ${c.y * 0.92 + 6}) rotate(${c.r})`}>
                    <g
                      className="winner-dance__confetti"
                      style={{ animationDelay: `${-((i % 6) * 0.27 + index * 0.3)}s` }}
                    >
                      {c.type === "star" ? (
                        <path d="M0 -5Q1 -1 5 0Q1 1 0 5Q-1 1 -5 0Q-1 -1 0 -5Z" fill={c.color} />
                      ) : c.type === "dot" ? (
                        <circle r="1.6" fill={c.color} />
                      ) : (
                        <rect x="-1.3" y="-2.8" width="2.6" height="5.6" rx="0.7" fill={c.color} />
                      )}
                    </g>
                  </g>
                ))}
              </svg>
              <ElephantToken
                color={winner.color}
                size={board ? 220 : 160}
                className="winner-dance__elephant"
                title={`Танцующий слоник победителя: ${winner.name}`}
                dancing
              />
              <span className="winner-dance__note winner-dance__note--left" aria-hidden="true">♪</span>
              <span className="winner-dance__note winner-dance__note--right" aria-hidden="true">♫</span>
            </div>
            {(board || winners.length > 1) && (
              <div className="winner-dance__caption">
                <span className="winner-dance__name">{winner.name}</span>
                <span className="winner-dance__score">{winner.score} {pluralScore(winner.score)}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
