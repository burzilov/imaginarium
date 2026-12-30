import React, { useSyncExternalStore } from "react";
import type { BoardSound } from "../boardSound";

export const BoardSoundToggle: React.FC<{ sound: BoardSound }> = ({ sound }) => {
  const { enabled, running, supported } = useSyncExternalStore(sound.subscribe, sound.getSnapshot);
  const locked = enabled && supported && !running;
  const audible = enabled && supported;
  const label = enabled ? "Звук вкл" : "Звук выкл";

  if (!supported) return null;

  return (
    <div className="board-sound">
      <button
        type="button"
        data-board-sound-toggle
        className={`board-sound__button ${locked ? "board-sound__button--locked" : ""}`}
        onClick={() => sound.toggle()}
        onKeyDown={(e) => {
          const code = e.nativeEvent.keyCode;
          const isOk =
            e.key === "Enter" ||
            e.key === "Select" ||
            e.key === "Accept" ||
            code === 13 ||
            code === 23 ||
            code === 29443;
          if (!isOk) return;
          e.preventDefault();
          // Avoid an additional native keyboard-generated click.
          if (!e.repeat) sound.toggle();
        }}
        aria-label={locked ? "Нажмите для звука" : label}
        title={locked ? "Нажмите, чтобы включить звук" : enabled ? "Выключить звук" : "Включить звук"}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M11 5 6 9H3v6h3l5 4V5Z" />
          {audible ? (
            <>
              <path d="M15 9a4 4 0 0 1 0 6" />
              <path d="M18.5 5.5a9 9 0 0 1 0 13" />
            </>
          ) : (
            <path d="m16 9 5 6m0-6-5 6" />
          )}
        </svg>
        <span>{label}</span>
      </button>
      {locked && <span className="board-sound__hint">Нажмите для звука</span>}
    </div>
  );
};
