import React, { useEffect, useState } from "react";
import { createRoom, fetchRoomInfo, joinRoom, loadLastPrefs, normalizeCode } from "../api";
import { ELEPHANT_COLORS, type StoredSession } from "../types";
import { ElephantToken } from "./ElephantToken";

interface Props {
  initialRoomCode?: string;
  onEnterRoom: (session: StoredSession) => void;
  onOpenBoard: (code: string) => void;
}

export const HomeView: React.FC<Props> = ({ initialRoomCode, onEnterRoom, onOpenBoard }) => {
  const prefs = loadLastPrefs();
  const [mode, setMode] = useState<"create" | "join">(initialRoomCode ? "join" : "create");
  const [name, setName] = useState(prefs.name);
  const [color, setColor] = useState(prefs.color);
  const [roomCode, setRoomCode] = useState(initialRoomCode ? normalizeCode(initialRoomCode) : "");
  const [usedColors, setUsedColors] = useState<string[]>([]);
  const [roomPhase, setRoomPhase] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const code = normalizeCode(roomCode);
    if (mode !== "join" || code.length < 4) {
      setUsedColors([]);
      setRoomPhase(null);
      return;
    }
    let cancelled = false;
    fetchRoomInfo(code)
      .then((info) => {
        if (cancelled) return;
        if (!info) {
          setUsedColors([]);
          setRoomPhase(null);
          return;
        }
        setUsedColors(info.usedColors ?? []);
        setRoomPhase(info.phase);
        if (info.usedColors.includes(color)) {
          const free = ELEPHANT_COLORS.find((c) => !info.usedColors.includes(c.id));
          if (free) setColor(free.id);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mode, roomCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Введите ваше имя");
      return;
    }
    setLoading(true);
    try {
      if (mode === "create") {
        const session = await createRoom(trimmed, color);
        onEnterRoom(session);
      } else {
        const code = normalizeCode(roomCode);
        if (!code) {
          setError("Введите код комнаты");
          setLoading(false);
          return;
        }
        const session = await joinRoom(code, trimmed, color);
        onEnterRoom(session);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка подключения");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="home-shell">
      <div className="home-hero">
        <div className="brand-emblem">
          <ElephantToken color="gold" size={56} />
        </div>
        <h1 className="brand-title">Имаджинариум</h1>
        <p className="brand-subtitle">
          Онлайн-игра в ассоциации: каждый со своего телефона, без регистрации
        </p>
      </div>

      <section className="panel home-card">
        <div className="segmented" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "create"}
            className={`segmented__btn ${mode === "create" ? "segmented__btn--active" : ""}`}
            onClick={() => {
              setMode("create");
              setError(null);
            }}
          >
            Создать комнату
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "join"}
            className={`segmented__btn ${mode === "join" ? "segmented__btn--active" : ""}`}
            onClick={() => {
              setMode("join");
              setError(null);
            }}
          >
            Войти по коду
          </button>
        </div>

        <form onSubmit={handleSubmit} className="form-stack">
          {mode === "join" && (
            <label className="field">
              <span className="field__label">Код комнаты</span>
              <input
                type="text"
                className="input input--code"
                placeholder="Например, SLON42"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                maxLength={12}
                autoComplete="off"
                autoCapitalize="characters"
              />
              {roomPhase && roomPhase !== "lobby" && (
                <span className="field__hint">
                  Партия уже идёт — вы подключитесь в режиме наблюдателя.
                </span>
              )}
            </label>
          )}

          <label className="field">
            <span className="field__label">Ваше имя</span>
            <input
              type="text"
              className="input"
              placeholder="Как вас называть?"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={24}
              autoComplete="nickname"
            />
          </label>

          <div className="field">
            <span className="field__label">Цвет крылатого слона</span>
            <div className="color-grid">
              {ELEPHANT_COLORS.map((opt) => {
                const taken = mode === "join" && usedColors.includes(opt.id);
                const selected = color === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={taken}
                    className={`color-swatch ${selected ? "color-swatch--selected" : ""} ${taken ? "color-swatch--taken" : ""}`}
                    onClick={() => setColor(opt.id)}
                    title={taken ? `${opt.label} (занят)` : opt.label}
                    aria-label={opt.label}
                  >
                    <ElephantToken color={opt.id} size={34} />
                  </button>
                );
              })}
            </div>
          </div>

          {error && <div className="alert alert--error">{error}</div>}

          <button type="submit" className="btn btn--gold btn--lg" disabled={loading}>
            {loading
              ? "Подключаемся…"
              : mode === "create"
              ? "Создать комнату"
              : "Войти в комнату"}
          </button>

          {mode === "join" && normalizeCode(roomCode).length >= 4 && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => onOpenBoard(normalizeCode(roomCode))}
            >
              Открыть экран-табло для этой комнаты
            </button>
          )}
        </form>
      </section>
    </main>
  );
};
