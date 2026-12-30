import React from "react";
import type { ClientState } from "../types";

function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export function isFinalReveal(state: ClientState): boolean {
  return (
    state.settings.targetScore === 0 &&
    state.phase === "reveal" &&
    state.players.some((p) => !p.isSpectator && p.handCount === 0)
  );
}

export function deckCounterInfo(state: ClientState): { text: string; title: string; final: boolean } {
  const count = state.drawPileRemaining;
  const players = state.players.filter((p) => !p.isSpectator);
  const leftOver =
    count > 0 && count < players.length
      ? `В колоде осталось карт: ${count}. Их не хватит, чтобы раздать всем игрокам.`
      : count === 0
        ? "Колода пуста."
        : "";

  if (isFinalReveal(state)) {
    return { text: "Все карты сыграны", title: "Раунд завершён, карт на руках больше нет.", final: true };
  }

  const known = players.length > 0 && players.every((p) => typeof p.handCount === "number");
  if (known) {
    // Count the card played in the current round until that round is revealed.
    const rounds = Math.min(
      ...players.map((p) => {
        const submitted =
          state.phase === "voting" || (state.phase === "players_pick" && p.ready);
        return (p.handCount ?? 0) + (submitted ? 1 : 0);
      }),
    );
    if (state.phase !== "reveal" && rounds <= 1) {
      return { text: "Последний раунд", title: "Это последние карты на руках у игроков.", final: true };
    }
    if (count < players.length) {
      const verb = plural(rounds, "остался", "осталось", "осталось");
      const label = `${verb} ${rounds} ${plural(rounds, "раунд", "раунда", "раундов")}`;
      const text =
        count === 0
          ? `Колода пуста · ${label}`
          : `${label[0].toUpperCase()}${label.slice(1)}`;
      return { text, title: `${leftOver} Игра продолжится, пока игроки не сыграют все карты на руках.`, final: false };
    }
  }

  return {
    text: `В колоде: ${count} ${plural(count, "карта", "карты", "карт")}`,
    title: "Сколько карт осталось в колоде",
    final: false,
  };
}

export const DeckCounter: React.FC<{ state: ClientState; board?: boolean }> = ({ state, board = false }) => {
  if (state.settings.targetScore !== 0) return null;
  if (
    state.phase !== "storyteller_pick" &&
    state.phase !== "players_pick" &&
    state.phase !== "voting" &&
    state.phase !== "reveal"
  ) {
    return null;
  }

  const info = deckCounterInfo(state);
  return (
    <span
      className={`deck-counter${board ? " deck-counter--board" : ""}${info.final ? " deck-counter--empty" : ""}`}
      title={info.title}
    >
      <svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M8 4.5L17.5 3L20 18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" opacity="0.65" />
        <rect x="4" y="6.5" width="11.5" height="14.5" rx="2" stroke="currentColor" strokeWidth="1.7" />
        <path d="M9.75 10.5L11 13.5L9.75 16.5L8.5 13.5Z" fill="currentColor" />
      </svg>
      <span>{info.text}</span>
    </span>
  );
};
