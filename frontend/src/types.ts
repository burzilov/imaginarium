export type Phase =
  | "lobby"
  | "storyteller_pick"
  | "players_pick"
  | "voting"
  | "reveal"
  | "game_over";


export interface Card {
  id: string;
  deckId: string;
  thumb: string;
  full: string;
  title?: string;
  author?: string;
  year?: string;
}

export interface DeckInfo {
  id: string;
  name: string;
  description: string;
  cover: string;
  cardCount: number;
}

export interface Settings {
  deckIds: string[];
  turnTimerSec: number;
  targetScore: number;
}

export interface PlayerPublicView {
  id: string;
  name: string;
  color: string;
  score: number;
  connected: boolean;
  isHost: boolean;
  isSpectator: boolean;
  ready: boolean;
  handCount?: number;
}

export interface TableCard {
  card: Card;
  index: number;
  ownerId?: string;
  ownerName?: string;
  ownerColor?: string;
  isStoryteller?: boolean;
  isOwn?: boolean;
  voterIds?: string[];
}

export interface ScoreChange {
  playerId: string;
  playerName: string;
  playerColor: string;
  prevScore: number;
  newScore: number;
  delta: number;
  reasons: string[];
}

export interface RoundSummary {
  roundNumber: number;
  storytellerId: string;
  association: string;
  outcome: "all" | "none" | "partial";
  storytellerCardId: string;
  scoreChanges: ScoreChange[];
}

export interface ClientState {
  roomCode: string;
  phase: Phase;
  settings: Settings;
  players: PlayerPublicView[];
  spectatorCount: number;
  boardCount: number;
  roundNumber: number;
  storytellerId: string;
  association: string;
  tableCards?: TableCard[];
  lastReveal?: RoundSummary;
  winnerIds?: string[];
  drawPileRemaining: number;
  phaseDeadlineUnix: number;
  serverTimeUnix: number;
  viewerRole: "player" | "spectator" | "board";
  meId?: string;
  myHand?: Card[];
  mySubmittedCardId?: string;
  myVotedCardId?: string;
}

export interface StoredSession {
  roomCode: string;
  playerId: string;
  playerToken: string;
  name: string;
  color: string;
  isSpectator: boolean;
}

export interface ColorOption {
  id: string;
  label: string;
  hex: string;
  dark: string;
}

export const ELEPHANT_COLORS: ColorOption[] = [
  { id: "coral", label: "Коралловый", hex: "#e85d5d", dark: "#9e2d2d" },
  { id: "gold", label: "Золотой", hex: "#f0b429", dark: "#9d6e09" },
  { id: "emerald", label: "Изумрудный", hex: "#34c77b", dark: "#177847" },
  { id: "sky", label: "Небесный", hex: "#3fa9f5", dark: "#1a619e" },
  { id: "violet", label: "Фиолетовый", hex: "#9b6bff", dark: "#5732ab" },
  { id: "rose", label: "Розовый", hex: "#ec6fa8", dark: "#9c3064" },
  { id: "teal", label: "Бирюзовый", hex: "#2dc4b6", dark: "#15756c" },
  { id: "amber", label: "Янтарный", hex: "#f2853a", dark: "#a34a10" },
];

export function getColorHex(colorId?: string): string {
  return ELEPHANT_COLORS.find((c) => c.id === colorId)?.hex ?? "#e8b85b";
}
