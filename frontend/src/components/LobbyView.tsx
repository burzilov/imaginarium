import React, { useState } from "react";
import { ELEPHANT_COLORS, type ClientState, type DeckInfo } from "../types";
import { ElephantToken } from "./ElephantToken";
import { QrCodeSvg } from "./QrCodeSvg";

interface Props {
  state: ClientState;
  decks: DeckInfo[];
  sendAction: (act: Record<string, unknown>) => void;
  onLeave: () => void;
}

const DIXIT_ORDER = [
  "dixit-base",
  "dixit-quest",
  "dixit-journey",
  "dixit-origins",
  "dixit-daydreams",
  "dixit-memories",
  "dixit-odyssey",
  "dixit-harmonies",
  "dixit-anniversary",
  "dixit-revelations",
  "dixit-mirrors",
  "dixit-stella",
  "dixit-mnk",
  "dixit-disney",
  "dixit-ceremonie",
  "dixit-kids",
];

export const LobbyView: React.FC<Props> = ({ state, decks, sendAction, onLeave }) => {
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(true);

  const me = state.players.find((p) => p.id === state.meId);
  const isHost = Boolean(me?.isHost);
  const shareUrl = `${window.location.origin}/room/${state.roomCode}`;
  const boardUrl = `${window.location.origin}/room/${state.roomCode}/board`;

  const selectedDeckIds = state.settings.deckIds ?? [];
  const selectedDecks = decks.filter((d) => selectedDeckIds.includes(d.id));
  const noDeckSelected = selectedDecks.length === 0;
  const totalCards = selectedDecks.reduce((sum, d) => sum + d.cardCount, 0);
  const neededCards = Math.max(3, state.players.length) * 6;
  const canStart =
    isHost && state.players.length >= 3 && !noDeckSelected && totalCards >= neededCards;

  const ownDecks = decks.filter((d) => !d.id.startsWith("dixit-"));
  const dixitDecks = decks
    .filter((d) => d.id.startsWith("dixit-"))
    .sort((a, b) => {
      const ia = DIXIT_ORDER.indexOf(a.id);
      const ib = DIXIT_ORDER.indexOf(b.id);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    });
  const deckGroups = [
    { key: "own", title: "Наши колоды", items: ownDecks },
    { key: "dixit", title: "Диксит", items: dixitDecks },
  ].filter((g) => g.items.length > 0);

  const setDecks = (next: string[]) => {
    if (!isHost) return;
    sendAction({ type: "update_settings", deckIds: next });
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const toggleDeck = (deckId: string) => {
    if (!isHost) return;
    const next = selectedDeckIds.includes(deckId)
      ? selectedDeckIds.filter((id) => id !== deckId)
      : [...selectedDeckIds, deckId];
    setDecks(next);
  };

  const updateTimer = (turnTimerSec: number) => {
    if (!isHost) return;
    sendAction({ type: "update_settings", turnTimerSec });
  };

  const updateTarget = (targetScore: number) => {
    if (!isHost) return;
    sendAction({ type: "update_settings", targetScore });
  };

  return (
    <div className="lobby-layout">
      <header className="topbar">
        <div className="topbar__left">
          <span className="room-pill">Комната {state.roomCode}</span>
        </div>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onLeave}>
          Выйти
        </button>
      </header>

      <section className="panel invite-panel">
        <div className="invite-panel__head">
          <div>
            <div className="eyebrow">Пригласить друзей</div>
            <div className="room-code-big">{state.roomCode}</div>
          </div>
          <div className="invite-panel__actions">
            <button type="button" className="btn btn--gold btn--sm" onClick={copyLink}>
              {copied ? "Скопировано!" : "Скопировать ссылку"}
            </button>
            <a href={boardUrl} target="_blank" rel="noreferrer" className="btn btn--outline btn--sm">
              Открыть экран-табло
            </a>
          </div>
        </div>

        <div className="invite-panel__qr-row">
          <button
            type="button"
            className="link-btn"
            onClick={() => setShowQr((v) => !v)}
          >
            {showQr ? "Скрыть QR-код" : "Показать QR-код"}
          </button>
          <span className="muted-sm">{shareUrl}</span>
        </div>

        {showQr && (
          <div className="invite-panel__qr-wrap">
            <QrCodeSvg value={shareUrl} size={156} />
          </div>
        )}
      </section>

      <section className="panel">
        <div className="section-head">
          <h2>Игроки ({state.players.length}/8)</h2>
          <span className="muted-sm">Минимум 3 для старта</span>
        </div>

        <ul className="player-list">
          {state.players.map((pl) => (
            <li key={pl.id} className={`player-row ${pl.id === state.meId ? "player-row--me" : ""}`}>
              <div className="player-row__main">
                <ElephantToken color={pl.color} size={34} />
                <div className="player-row__info">
                  <div className="player-row__name">
                    {pl.name}
                    {pl.isHost && <span className="tag tag--gold">Хост</span>}
                    {pl.id === state.meId && <span className="tag">Вы</span>}
                  </div>
                  <div className="player-row__status">
                    <span className={`dot ${pl.connected ? "dot--on" : "dot--off"}`} />
                    {pl.connected ? "В сети" : "Не в сети"}
                  </div>
                </div>
              </div>
              {isHost && pl.id !== state.meId && (
                <button
                  type="button"
                  className="btn btn--danger-ghost btn--sm"
                  onClick={() => sendAction({ type: "kick_player", targetPlayerId: pl.id })}
                >
                  Убрать
                </button>
              )}
            </li>
          ))}
        </ul>

        {me && (
          <div className="color-picker-inline">
            <span className="muted-sm">Ваш слон:</span>
            <div className="color-dots">
              {ELEPHANT_COLORS.map((opt) => {
                const taken = state.players.some((p) => p.id !== me.id && p.color === opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={taken}
                    className={`color-dot ${me.color === opt.id ? "color-dot--active" : ""}`}
                    style={{ backgroundColor: opt.hex }}
                    onClick={() => sendAction({ type: "change_color", color: opt.id })}
                    title={opt.label}
                    aria-label={opt.label}
                  />
                );
              })}
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="section-head">
          <h2>Настройки партии</h2>
          {!isHost && <span className="muted-sm">Меняет хост</span>}
        </div>

        <div className="setting-block">
          <div className="setting-block__label">
            Колоды карт{" "}
            <span className={`card-count ${totalCards < neededCards ? "card-count--warn" : ""}`}>
              (выбрано {totalCards} карт, нужно ≥ {neededCards})
            </span>
          </div>
          {decks.length === 0 ? (
            <div className="alert alert--warn">Колоды пока не найдены в папке сервера.</div>
          ) : (
            <>
              {isHost && (
                <div className="deck-toolbar">
                  <span className={`deck-toolbar__hint ${noDeckSelected ? "deck-toolbar__hint--warn" : ""}`}>
                    {noDeckSelected
                      ? "Выберите хотя бы одну колоду"
                      : `Выбрано колод: ${selectedDecks.length}`}
                  </span>
                  {!noDeckSelected && (
                    <button type="button" className="link-btn" onClick={() => setDecks([])}>
                      Снять все
                    </button>
                  )}
                </div>
              )}
              {!isHost && noDeckSelected && (
                <div className="deck-toolbar">
                  <span className="deck-toolbar__hint">Хост ещё не выбрал колоду</span>
                </div>
              )}
              <div className="deck-groups">
                {deckGroups.map((g) => {
                  const groupSelected = g.items.filter((d) => selectedDeckIds.includes(d.id)).length;
                  return (
                    <div key={g.key} className="deck-group">
                      {deckGroups.length > 1 && (
                        <div className="deck-group__head">
                          <span className="deck-group__title">{g.title}</span>
                          <span className="deck-group__meta">
                            {groupSelected > 0 ? `${groupSelected} из ${g.items.length}` : `${g.items.length}`}
                          </span>
                        </div>
                      )}
                      <div className="deck-list">
                        {g.items.map((d) => {
                          const checked = selectedDeckIds.includes(d.id);
                          return (
                            <label
                              key={d.id}
                              className={`deck-item ${checked ? "deck-item--checked" : ""}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!isHost}
                                onChange={() => toggleDeck(d.id)}
                              />
                              <img src={d.cover} alt="" loading="lazy" className="deck-item__cover" />
                              <div className="deck-item__body">
                                <div className="deck-item__title">
                                  {d.name}{" "}
                                  <span className="deck-item__count">{d.cardCount} карт</span>
                                </div>
                                {d.description && <div className="deck-item__desc">{d.description}</div>}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="setting-block">
          <details className="scoring-help">
            <summary>Подсчёт очков: Новая классика</summary>
            <ul className="muted-sm">
              <li>Все угадали карту ведущего: ведущий получает 0, каждый из остальных — 3 очка.</li>
              <li>Никто не угадал: ведущий получает 0, остальные — только по 1 очку за каждый голос за свою карту.</li>
              <li>
                Угадали некоторые: ведущий получает 3 очка и ещё по 1 за каждого угадавшего.
                Каждый угадавший получает 3 очка. Кроме того, каждый игрок, кроме ведущего,
                получает по 1 очку за каждый голос за свою карту, даже если сам не угадал.
              </li>
              <li>Слоники не отступают назад. Пройдя всё поле, они начинают новый круг, а очки продолжают накапливаться.</li>
            </ul>
          </details>
        </div>

        <div className="setting-block">
          <div className="setting-block__label">Таймер на ход</div>
          <div className="pill-row">
            {[
              { val: 0, label: "Выкл" },
              { val: 60, label: "60 сек" },
              { val: 90, label: "90 сек" },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                disabled={!isHost}
                className={`pill-btn ${state.settings.turnTimerSec === opt.val ? "pill-btn--active" : ""}`}
                onClick={() => updateTimer(opt.val)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting-block">
          <div className="setting-block__label">Цель игры</div>
          <div className="pill-row">
            {[
              { val: 30, label: "30 очков" },
              { val: 20, label: "20 очков" },
              { val: 0, label: "До конца колоды" },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                disabled={!isHost}
                className={`pill-btn ${state.settings.targetScore === opt.val ? "pill-btn--active" : ""}`}
                onClick={() => updateTarget(opt.val)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="sticky-footer">
        {isHost ? (
          <button
            type="button"
            className="btn btn--gold btn--lg"
            disabled={!canStart}
            onClick={() => sendAction({ type: "start_game" })}
          >
            {state.players.length < 3
              ? `Ждём игроков (${state.players.length}/3)`
              : noDeckSelected
              ? "Выберите хотя бы одну колоду"
              : totalCards < neededCards
              ? "Выберите больше карт"
              : "Начать партию"}
          </button>
        ) : (
          <div className="waiting-pill">Ждём, пока хост начнёт партию…</div>
        )}
      </div>
    </div>
  );
};
