import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useCardTap } from "../useCardTap";
import { getColorHex, type Card, type ClientState } from "../types";
import { CardZoomModal, type ZoomItem } from "./CardZoomModal";
import { ElephantToken } from "./ElephantToken";
import { DeckCounter, isFinalReveal } from "./DeckCounter";
import { WinnerDance } from "./WinnerDance";
import { LapIndicator, ScoreTrack } from "./ScoreTrack";

interface Props {
  state: ClientState;
  sendAction: (act: Record<string, unknown>) => void;
  onLeave: () => void;
}

function useCountdown(deadlineUnix: number, serverTimeUnix: number): number | null {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const offset = useMemo(() => serverTimeUnix - Math.floor(Date.now() / 1000), [serverTimeUnix]);

  useEffect(() => {
    if (!deadlineUnix) return;
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 500);
    return () => window.clearInterval(id);
  }, [deadlineUnix]);

  if (!deadlineUnix) return null;
  return Math.max(0, deadlineUnix - (nowSec + offset));
}

export const GameView: React.FC<Props> = ({ state, sendAction, onLeave }) => {
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const [selectionNotice, setSelectionNotice] = useState("");
  const lastCardTapRef = useRef(0);
  const [association, setAssociation] = useState("");
  const [zoomState, setZoomState] = useState<{
    isHand?: boolean;
    roundNumber?: number;
    items: ZoomItem[];
    index: number;
    actionLabel?: string;
    onAction?: (card: Card) => void;
  } | null>(null);

  const remaining = useCountdown(state.phaseDeadlineUnix, state.serverTimeUnix);

  // Reset local storyteller selection when round or phase changes
  useEffect(() => {
    setSelectedCard(null);
    setSelectionNotice("");
    setAssociation("");
  }, [state.roundNumber, state.phase]);

  const me = state.players.find((p) => p.id === state.meId);
  const isHost = Boolean(me?.isHost);
  const isSpectator = state.viewerRole === "spectator";
  const isStoryteller = !isSpectator && state.storytellerId === state.meId;
  const storyteller = state.players.find((p) => p.id === state.storytellerId);
  const hand = state.myHand ?? [];
  const tableCards = state.tableCards ?? [];

  const canSubmit = state.phase === "players_pick" && !isStoryteller && !isSpectator && !state.mySubmittedCardId;
  const canVote = state.phase === "voting" && !isStoryteller && !isSpectator && !state.myVotedCardId;
  const canSelectHand = (state.phase === "storyteller_pick" && isStoryteller) || canSubmit;
  const showHand =
    !isSpectator &&
    (state.phase === "storyteller_pick" ||
      (state.phase === "players_pick" && !isStoryteller && !state.mySubmittedCardId));
  const staleHandZoom = Boolean(
    zoomState?.isHand && (!showHand || zoomState.roundNumber !== state.roundNumber)
  );

  useEffect(() => {
    if (staleHandZoom) setZoomState(null);
  }, [staleHandZoom]);

  const previousViewRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const view = `${state.roundNumber}:${state.phase}:${showHand}`;
    if (previousViewRef.current !== null && previousViewRef.current !== view) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
    previousViewRef.current = view;
  }, [state.roundNumber, state.phase, showHand]);

  const cardTap = useCardTap(`${state.roundNumber}:${state.phase}`);
  const confirmationContext = selectedCard && (canSubmit || canVote)
    ? `${state.roundNumber}:${state.phase}`
    : null;
  const [visibleConfirmation, setVisibleConfirmation] = useState<string | null>(null);
  const confirmationVisible = confirmationContext !== null && visibleConfirmation === confirmationContext;

  // Keep the tapped card unobstructed until a possible double tap has finished.
  useEffect(() => {
    if (confirmationContext === null) {
      setVisibleConfirmation(null);
      return;
    }
    if (visibleConfirmation === confirmationContext) return;
    const id = window.setTimeout(() => setVisibleConfirmation(confirmationContext), 350);
    return () => window.clearTimeout(id);
  }, [confirmationContext, visibleConfirmation, selectedCard]);

  const confirmSelection = (e: MouseEvent<HTMLButtonElement>) => {
    // A second tap of a double-tap must not confirm an irreversible action
    // if the confirmation bar appeared underneath the finger.
    if (e.detail > 1 || Date.now() - lastCardTapRef.current < 350) return;
    if (!selectedCard) return;
    if (canSubmit && hand.some((c) => c.id === selectedCard.id)) {
      sendAction({ type: "player_submit", cardId: selectedCard.id });
    } else if (canVote && tableCards.some((tc) => tc.card.id === selectedCard.id && !tc.isOwn)) {
      sendAction({ type: "vote", cardId: selectedCard.id });
    }
  };

  const openHandZoom = (idx: number) => {
    const items: ZoomItem[] = hand.map((card, i) => ({
      card,
      badge: `Карта ${i + 1}`,
    }));
    let actionLabel: string | undefined;
    let onAction: ((c: Card) => void) | undefined;

    if (state.phase === "storyteller_pick" && isStoryteller) {
      actionLabel = "Выбрать для ассоциации";
      onAction = (c) => setSelectedCard(c);
    } else if (state.phase === "players_pick" && !isStoryteller && !isSpectator && !state.mySubmittedCardId) {
      actionLabel = "Выложить эту карту";
      onAction = (c) => sendAction({ type: "player_submit", cardId: c.id });
    }
    setZoomState({ items, index: idx, actionLabel, onAction, isHand: true, roundNumber: state.roundNumber });
  };

  const openTableZoom = (idx: number) => {
    const items: ZoomItem[] = tableCards.map((tc) => ({
      card: tc.card,
      badge: `Карта №${tc.index}`,
      subtitle:
        state.phase === "reveal"
          ? tc.isStoryteller
            ? `Карта ведущего (${tc.ownerName})`
            : `Карта игрока ${tc.ownerName}`
          : tc.isOwn
          ? "Ваша карта"
          : undefined,
      disabledActionReason: tc.isOwn ? "Нельзя голосовать за свою карту" : undefined,
    }));

    let actionLabel: string | undefined;
    let onAction: ((c: Card) => void) | undefined;
    if (state.phase === "voting" && !isStoryteller && !isSpectator && !state.myVotedCardId) {
      actionLabel = "Проголосовать за эту карту";
      onAction = (c) => sendAction({ type: "vote", cardId: c.id });
    }
    setZoomState({ items, index: idx, actionLabel, onAction });
  };

  const submitStoryteller = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCard || !association.trim()) return;
    sendAction({
      type: "storyteller_submit",
      cardId: selectedCard.id,
      association: association.trim(),
    });
  };

  const phaseTitle: Record<ClientState["phase"], string> = {
    lobby: "Лобби",
    storyteller_pick: "Ассоциация ведущего",
    players_pick: "Выбор карт",
    voting: "Голосование",
    reveal: "Вскрытие карт",
    game_over: "Итоги партии",
  };

  const outcomeBanner =
    state.lastReveal?.outcome === "all"
      ? "Все угадали карту ведущего!"
      : state.lastReveal?.outcome === "none"
      ? "Никто не угадал карту ведущего!"
      : "Отличная ассоциация — часть игроков угадала!";

  return (
    <div className="game-layout">
      <header className="topbar">
        <div className="topbar__left">
          <span className="room-pill">{state.roomCode}</span>
          <span className="round-pill">Раунд {state.roundNumber}</span>
          <DeckCounter state={state} />
          {remaining !== null && (
            <span className={`timer-pill ${remaining <= 15 ? "timer-pill--urgent" : ""}`}>
              ⏱ {remaining}с
            </span>
          )}
        </div>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onLeave}>
          Выйти
        </button>
      </header>

      {isSpectator && (
        <div className="alert alert--info">
          Режим наблюдателя — вы смотрите партию без участия в раунде.
        </div>
      )}

      {/* Player readiness & score strip */}
      <div className="players-strip" aria-label="Игроки и готовность">
        {state.players.map((pl) => {
          const isSt = pl.id === state.storytellerId;
          return (
            <div
              key={pl.id}
              className={`player-chip ${isSt ? "player-chip--st" : ""} ${!pl.connected ? "player-chip--off" : ""}`}
            >
              <ElephantToken color={pl.color} size={24} />
              <div className="player-chip__text">
                <span className="player-chip__name">{pl.name}</span>
                <span className="player-chip__score">{pl.score} очк.<LapIndicator score={pl.score} targetScore={state.settings.targetScore} /></span>
              </div>
              <span
                className={`ready-badge ${pl.ready ? "ready-badge--done" : ""}`}
                title={pl.ready ? "Готов" : "Думает…"}
              >
                {pl.ready ? "✓" : "…"}
              </span>
            </div>
          );
        })}
      </div>

      {/* Phase & Association Banner */}
      <section className="phase-banner">
        <div className="phase-banner__eyebrow">
          {phaseTitle[state.phase]}
          {storyteller && state.phase !== "game_over" ? ` · Ведущий: ${storyteller.name}` : ""}
        </div>
        {state.association ? (
          <div className="association-quote">«{state.association}»</div>
        ) : state.phase === "storyteller_pick" ? (
          <div className="phase-banner__sub">
            {isStoryteller
              ? "Выберите карту из руки и введите текстовую ассоциацию"
              : `Ведущий ${storyteller?.name ?? ""} придумывает ассоциацию…`}
          </div>
        ) : null}
      </section>

      {/* PHASE 1: STORYTELLER PICK */}
      {state.phase === "storyteller_pick" && isStoryteller && (
        <section className="panel storyteller-box">
          <form onSubmit={submitStoryteller} className="form-stack">
            <div className="storyteller-box__selected">
              {selectedCard ? (
                <div className="selected-preview">
                  <img src={selectedCard.thumb} alt="Выбранная карта" className="selected-preview__img" />
                  <div>
                    <div className="selected-preview__title">Карта выбрана</div>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        const idx = hand.findIndex((c) => c.id === selectedCard.id);
                        if (idx >= 0) openHandZoom(idx);
                      }}
                    >
                      Увеличить карту
                    </button>
                  </div>
                </div>
              ) : (
                <div className="muted-sm">
                  Нажмите на карту ниже, чтобы выбрать её. Двойной тап открывает карту целиком.
                </div>
              )}
            </div>

            <label className="field">
              <span className="field__label">Ваша ассоциация (текстом)</span>
              <input
                type="text"
                className="input"
                placeholder="Слово, фраза, строчка из песни…"
                value={association}
                onChange={(e) => setAssociation(e.target.value)}
                maxLength={120}
                required
              />
            </label>

            <button
              type="submit"
              className="btn btn--gold"
              disabled={!selectedCard || !association.trim()}
            >
              Загадать ассоциацию
            </button>
          </form>
        </section>
      )}

      {/* PHASE 2: PLAYERS PICK */}
      {state.phase === "players_pick" && !isSpectator && (
        <div className="status-note">
          {isStoryteller
            ? "Вы загадали карту — ждём, пока остальные игроки подберут свои."
            : state.mySubmittedCardId
            ? "✓ Ваша карта выложена на стол. Ждём остальных игроков…"
            : "Выберите карту под ассоциацию и подтвердите выбор. Двойной тап — увеличить карту."}
        </div>
      )}

      {/* PHASE 3: VOTING */}
      {state.phase === "voting" && (
        <section className="panel">
          <div className="section-head">
            <h2>Карты на столе</h2>
            <span className="muted-sm">
              {isStoryteller
                ? "Игроки ищут вашу карту · Двойной тап — увеличить"
                : state.myVotedCardId
                ? "✓ Голос принят · Двойной тап — увеличить"
                : isSpectator ? "Двойной тап — увеличить" : "Тап — выбрать, двойной тап — увеличить"}
            </span>
          </div>
          <div className="cards-grid">
            {tableCards.map((tc, idx) => {
              const isVoted = state.myVotedCardId === tc.card.id;
              return (
                <button
                  key={tc.card.id}
                  type="button"
                  className={`card-tile ${tc.isOwn ? "card-tile--own" : ""} ${isVoted ? "card-tile--voted" : ""} ${canVote && selectedCard?.id === tc.card.id ? "card-tile--selected" : ""}`}
                  aria-pressed={canVote && !tc.isOwn ? selectedCard?.id === tc.card.id : undefined}
                  {...cardTap("table", tc.card.id, () => openTableZoom(idx), canVote ? () => {
                    lastCardTapRef.current = Date.now();
                    if (tc.isOwn) {
                      setSelectedCard(null);
                      setSelectionNotice("Нельзя голосовать за свою карту");
                    } else {
                      setSelectedCard(tc.card);
                      setSelectionNotice("");
                    }
                  } : undefined)}
                >
                  <span className="card-tile__num">{tc.index}</span>
                  <img src={tc.card.thumb} alt={`Карта ${tc.index}`} className="card-tile__img" draggable={false} />
                  {tc.isOwn && <span className="card-tile__tag">Ваша карта</span>}
                  {isVoted && <span className="card-tile__tag card-tile__tag--gold">Ваш голос</span>}
                  {canVote && selectedCard?.id === tc.card.id && (
                    <span className="card-tile__tag card-tile__tag--gold">Выбрана</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* PHASE 4: REVEAL */}
      {state.phase === "reveal" && (
        <>
          <div className="outcome-banner">{outcomeBanner}</div>

          <section className="panel">
            <div className="section-head">
              <h2>Вскрытие карт</h2>
              <span className="muted-sm">Двойной тап — увеличить</span>
            </div>
            <div className="cards-grid">
              {tableCards.map((tc, idx) => (
                <button
                  key={tc.card.id}
                  type="button"
                  className={`card-tile card-tile--reveal ${tc.isStoryteller ? "card-tile--storyteller" : ""}`}
                  {...cardTap("table", tc.card.id, () => openTableZoom(idx))}
                >
                  <span className="card-tile__num">{tc.index}</span>
                  <img src={tc.card.thumb} alt={`Карта ${tc.index}`} className="card-tile__img" />
                  <div className="card-tile__owner">
                    <span
                      className="owner-dot"
                      style={{ backgroundColor: getColorHex(tc.ownerColor) }}
                    />
                    <span className="owner-name">
                      {tc.ownerName}
                      {tc.isStoryteller ? " ★" : ""}
                    </span>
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
                </button>
              ))}
            </div>
          </section>

          {state.lastReveal && (
            <section className="panel">
              <h2>Очки за раунд</h2>
              <ul className="score-deltas">
                {state.lastReveal.scoreChanges.map((ch) => (
                  <li key={ch.playerId} className="score-delta-row">
                    <div className="score-delta-row__left">
                      <ElephantToken color={ch.playerColor} size={28} />
                      <div>
                        <div className="score-delta-row__name">{ch.playerName}</div>
                        <div className="muted-sm">{ch.reasons.join(" · ")}</div>
                      </div>
                    </div>
                    <div className="score-delta-row__right">
                      <span
                        className={`delta-badge ${
                          ch.delta > 0
                            ? "delta-badge--pos"
                            : ch.delta < 0
                            ? "delta-badge--neg"
                            : ""
                        }`}
                      >
                        {ch.delta > 0 ? `+${ch.delta}` : ch.delta}
                      </span>
                      <span className="score-total">{ch.newScore}<LapIndicator score={ch.newScore} targetScore={state.settings.targetScore} /></span>
                    </div>
                  </li>
                ))}
              </ul>

              <ScoreTrack
                key={state.roundNumber}
                players={state.players}
                targetScore={state.settings.targetScore}
                storytellerId={state.storytellerId}
                compact
                previousScores={Object.fromEntries(state.lastReveal.scoreChanges.map((ch) => [ch.playerId, ch.prevScore]))}
              />
            </section>
          )}

          {!isSpectator && (
            <div className="sticky-footer">
              <button
                type="button"
                className="btn btn--gold btn--lg"
                onClick={() => sendAction({ type: "next_round" })}
              >
                {isFinalReveal(state) ? "Подвести итоги →" : "Следующий раунд →"}
              </button>
            </div>
          )}
        </>
      )}

      {/* PHASE 5: GAME OVER */}
      {state.phase === "game_over" && (
        <section className="panel podium-panel">
          <div className="eyebrow">Партия завершена</div>
          <h2 className="podium-title">
            🏆 {(state.winnerIds?.length ?? 0) > 1 ? "Победители" : "Победитель"}:{" "}
            {(state.winnerIds ?? [])
              .map((id) => state.players.find((p) => p.id === id)?.name)
              .filter(Boolean)
              .join(", ")}
          </h2>
          <WinnerDance state={state} />
          <ol className="podium-list">
            {[...state.players]
              .sort((a, b) => b.score - a.score)
              .map((pl, idx) => (
                <li key={pl.id} className="podium-row">
                  <span className="podium-rank">{idx + 1}</span>
                  <ElephantToken color={pl.color} size={34} />
                  <span className="podium-name">{pl.name}</span>
                  <span className="podium-score">{pl.score} очк.<LapIndicator score={pl.score} targetScore={state.settings.targetScore} /></span>
                </li>
              ))}
          </ol>

          <ScoreTrack
            players={state.players}
            targetScore={state.settings.targetScore}
            compact
          />

          {isHost && (
            <button
              type="button"
              className="btn btn--gold btn--lg"
              onClick={() => sendAction({ type: "play_again" })}
            >
              Сыграть ещё раз
            </button>
          )}
        </section>
      )}

      {/* PLAYER HAND: hide after submitting, and during voting and results */}
      {showHand &&
        hand.length > 0 && (
          <section className="panel hand-panel">
            <div className="section-head">
              <h2>Ваши карты ({hand.length})</h2>
              <span className="muted-sm">
                {canSelectHand ? "Тап — выбрать, двойной тап — увеличить" : "Двойной тап — увеличить"}
              </span>
            </div>
            <div className="cards-grid cards-grid--hand">
              {hand.map((card, idx) => {
                const isSelected = selectedCard?.id === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    className={`card-tile ${isSelected ? "card-tile--selected" : ""}`}
                    aria-pressed={canSelectHand ? isSelected : undefined}
                    {...cardTap("hand", card.id, () => openHandZoom(idx), canSelectHand ? () => {
                      lastCardTapRef.current = Date.now();
                      setSelectedCard(card);
                    } : undefined)}
                  >
                    <img src={card.thumb} alt={card.title || `Карта ${idx + 1}`} className="card-tile__img" draggable={false} />
                    {isSelected && <span className="card-tile__tag card-tile__tag--gold">Выбрана</span>}
                  </button>
                );
              })}
            </div>
          </section>
        )}

      {canVote && selectionNotice && (
        <div className="sticky-footer" role="status">
          <div className="selection-confirm selection-confirm--notice">{selectionNotice}</div>
        </div>
      )}

      {selectedCard && (canSubmit || canVote) && confirmationVisible && (
        <div className="sticky-footer">
          <div className="selection-confirm">
            <div className="selection-confirm__info">
              <img src={selectedCard.thumb} alt="" />
              <span>
                {canVote
                  ? `Карта №${tableCards.find((tc) => tc.card.id === selectedCard.id)?.index ?? ""}`
                  : "Карта выбрана"}
              </span>
            </div>
            <button
              type="button"
              className="btn btn--gold"
              onClick={confirmSelection}
              onDoubleClick={(e) => e.preventDefault()}
            >
              {canVote ? "Проголосовать" : "Выложить карту"}
            </button>
          </div>
        </div>
      )}

      {zoomState && !staleHandZoom && (
        <CardZoomModal
          items={zoomState.items}
          initialIndex={zoomState.index}
          actionLabel={zoomState.actionLabel}
          onAction={zoomState.onAction}
          onClose={() => setZoomState(null)}
        />
      )}
    </div>
  );
};
