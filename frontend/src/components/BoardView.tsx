import React, { useEffect, useMemo, useState } from "react";
import { buildWsUrl } from "../api";
import { getColorHex, type ClientState } from "../types";
import { ElephantToken } from "./ElephantToken";
import { DeckCounter } from "./DeckCounter";
import { WinnerDance } from "./WinnerDance";
import { QrCodeSvg } from "./QrCodeSvg";
import { CardZoomModal, type ZoomItem } from "./CardZoomModal";
import { useCardTap } from "../useCardTap";
import { LapIndicator, ScoreTrack } from "./ScoreTrack";
import { BoardSound } from "../boardSound";
import { BoardSoundToggle } from "./BoardSoundToggle";

interface Props {
  roomCode: string;
}

export const BoardView: React.FC<Props> = ({ roomCode }) => {
  const [state, setState] = useState<ClientState | null>(null);
  const [status, setStatus] = useState<"connecting" | "open" | "not_found" | "reconnecting">("connecting");
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [sound] = useState(() => new BoardSound());
  const [zoom, setZoom] = useState<{ items: ZoomItem[]; index: number } | null>(null);

  useEffect(() => {
    sound.start();
    return () => sound.stop();
  }, [sound]);

  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let timer: number | undefined;
    let stopped = false;

    const connect = () => {
      if (stopped) return;
      const url = buildWsUrl({ roomCode, role: "board" });
      ws = new WebSocket(url);
      sound.reset();
      ws.onopen = () => setStatus("open");
      ws.onmessage = (ev) => {
        if (stopped) return;
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "state") {
            const next = msg.payload as ClientState;
            sound.update(next);
            setState(next);
          }
        } catch {}
      };
      ws.onclose = (ev) => {
        if (stopped) return;
        sound.reset();
        if (ev.code === 1006 && !state) {
          setStatus("reconnecting");
        } else {
          setStatus("reconnecting");
        }
        timer = window.setTimeout(connect, 2000);
      };
    };

    connect();
    return () => {
      stopped = true;
      sound.reset();
      if (timer) window.clearTimeout(timer);
      ws?.close();
    };
  }, [roomCode, sound]);

  const remaining = useMemo(() => {
    if (!state || !state.phaseDeadlineUnix) return null;
    const offset = state.serverTimeUnix - nowSec;
    return Math.max(0, state.phaseDeadlineUnix - (nowSec + offset));
  }, [state, nowSec]);

  const boardContext = state ? `${state.roundNumber}:${state.phase}` : "";
  const cardTap = useCardTap(boardContext);
  useEffect(() => {
    setZoom(null);
  }, [boardContext]);

  const shareUrl = `${window.location.origin}/room/${roomCode.toUpperCase()}`;

  if (!state) {
    return (
      <div className="board-shell board-shell--loading">
        <ElephantToken color="gold" size={64} />
        <h1>Экран-табло · Комната {roomCode.toUpperCase()}</h1>
        <p className="muted-sm">
          {status === "connecting" ? "Подключаемся к комнате…" : "Ожидаем подключения к серверу…"}
        </p>
      </div>
    );
  }

  const storyteller = state.players.find((p) => p.id === state.storytellerId);
  const tableCards = state.tableCards ?? [];

  return (
    <div className={`board-shell${state.phase === "game_over" ? " board-shell--game-over" : ""}`}>
      <header className="board-header">
        <div className="board-header__brand">
          <ElephantToken color="gold" size={38} />
          <div>
            <div className="board-brand-title">Имаджинариум</div>
            <div className="board-brand-sub">Экран-табло · Комната {state.roomCode}</div>
          </div>
        </div>

        <div className="board-header__status">
          {state.roundNumber > 0 && <span className="round-pill">Раунд {state.roundNumber}</span>}
          <DeckCounter state={state} board />
          {storyteller && state.phase !== "lobby" && state.phase !== "game_over" && (
            <span className="st-pill">
              <ElephantToken color={storyteller.color} size={22} />
              Ведущий: {storyteller.name}
            </span>
          )}
          {remaining !== null && (
            <span className={`timer-pill ${remaining <= 15 ? "timer-pill--urgent" : ""}`}>
              ⏱ {remaining}с
            </span>
          )}
          <BoardSoundToggle sound={sound} />
        </div>
      </header>

      {/* LOBBY ON BOARD */}
      {state.phase === "lobby" && (
        <main className="board-lobby">
          <div className="board-lobby__qr-card">
            <div className="eyebrow">Сканируйте, чтобы войти с телефона</div>
            <QrCodeSvg value={shareUrl} size={240} />
            <div className="board-lobby__code">{state.roomCode}</div>
            <div className="board-lobby__url">{shareUrl}</div>
          </div>

          <div className="board-lobby__players">
            <h2>Игроки в комнате ({state.players.length}/8)</h2>
            <div className="board-player-grid">
              {state.players.map((pl) => (
                <div key={pl.id} className="board-player-card">
                  <ElephantToken color={pl.color} size={48} />
                  <div className="board-player-card__name">
                    {pl.name}
                    {pl.isHost && <span className="tag tag--gold">Хост</span>}
                  </div>
                </div>
              ))}
            </div>
            <p className="muted-sm">
              Правила: Новая классика · Цель:{" "}
              {state.settings.targetScore > 0 ? `${state.settings.targetScore} очков` : "до конца колоды"}
            </p>
          </div>
        </main>
      )}

      {/* ACTIVE GAME ON BOARD */}
      {state.phase !== "lobby" && (
        <main className={`board-main${state.phase === "game_over" ? " board-main--game-over" : ""}`}>
          {state.association && state.phase !== "game_over" && (
            <div className="board-association">
              <span className="board-association__label">Ассоциация:</span> «{state.association}»
            </div>
          )}

          {state.phase === "storyteller_pick" && (
            <div className="board-phase-banner">
              Ведущий <strong>{storyteller?.name}</strong> выбирает карту и придумывает ассоциацию…
            </div>
          )}

          {state.phase === "players_pick" && (
            <div className="board-phase-banner">
              Игроки подбирают карты под ассоциацию…
            </div>
          )}

          {/* Readiness pills */}
          {state.phase !== "game_over" && (
            <div className="board-readiness">
              {state.players.map((pl) => (
                <div key={pl.id} className={`board-pill ${pl.ready ? "board-pill--ready" : ""}`}>
                  <ElephantToken color={pl.color} size={26} />
                  <span>{pl.name}</span>
                  <strong>{pl.score}</strong>
                  <LapIndicator score={pl.score} targetScore={state.settings.targetScore} />
                  <span className="board-pill__mark">{pl.ready ? "✓" : "…"}</span>
                </div>
              ))}
            </div>
          )}

          {/* Voting & Reveal cards showcase */}
          {(state.phase === "voting" || state.phase === "reveal") && tableCards.length > 0 && (
            <section className="board-cards-row">
              {tableCards.map((tc, idx) => (
                <div
                  key={tc.card.id}
                  {...cardTap("board", tc.card.id, () => setZoom({
                    index: idx,
                    items: tableCards.map((item) => ({
                      card: item.card,
                      badge: `Карта №${item.index}`,
                      subtitle: state.phase === "reveal" ? item.ownerName : undefined,
                    })),
                  }))}
                  className={`board-card ${state.phase === "reveal" ? "board-card--reveal" : ""} ${
                    tc.isStoryteller ? "board-card--storyteller" : ""
                  }`}
                >
                  <span className="card-tile__num">{tc.index}</span>
                  <img src={tc.card.full} alt={`Карта ${tc.index}`} className="board-card__img" />
                  {state.phase === "reveal" && (
                    <div className="board-card__footer">
                      <div className="board-card__owner">
                        <span
                          className="owner-dot"
                          style={{ backgroundColor: getColorHex(tc.ownerColor) }}
                        />
                        {tc.ownerName}
                        {tc.isStoryteller ? " ★" : ""}
                      </div>
                      {tc.voterIds && tc.voterIds.length > 0 && (
                        <div className="vote-chips">
                          {tc.voterIds.map((vid) => {
                            const voter = state.players.find((p) => p.id === vid);
                            return (
                              <span
                                key={vid}
                                className="vote-chip"
                                style={{ backgroundColor: getColorHex(voter?.color) }}
                                title={voter?.name}
                              >
                                {voter?.name}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}

          {state.phase === "game_over" && (
            <div className={`board-winner-banner board-winner-banner--dance${state.winnerIds?.length === 1 ? " board-winner-banner--single" : ""}`}>
              <WinnerDance state={state} board />
              <div className="board-winner-banner__title">
              🏆 {(state.winnerIds?.length ?? 0) > 1 ? "Победители" : "Победитель"}:{" "}
              {(state.winnerIds ?? [])
                .map((id) => state.players.find((p) => p.id === id)?.name)
                .filter(Boolean)
                .join(", ")}
            </div>
            </div>
          )}

          {/* Illustrated 0-30 winding board track */}
          <ScoreTrack
            players={state.players}
            targetScore={state.settings.targetScore}
            storytellerId={state.storytellerId}
          />
        </main>
      )}
      {zoom && (
        <CardZoomModal items={zoom.items} initialIndex={zoom.index} onClose={() => setZoom(null)} />
      )}
    </div>
  );
};
