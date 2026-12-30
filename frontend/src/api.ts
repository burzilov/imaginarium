import type { DeckInfo, StoredSession } from "./types";

const SESSION_KEY_PREFIX = "imaginarium_session_";

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/[\s-]/g, "");
}

export function saveSession(session: StoredSession): void {
  const code = normalizeCode(session.roomCode);
  localStorage.setItem(SESSION_KEY_PREFIX + code, JSON.stringify({ ...session, roomCode: code }));
  localStorage.setItem("imaginarium_last_name", session.name);
  localStorage.setItem("imaginarium_last_color", session.color);
}

export function loadSession(roomCode: string): StoredSession | null {
  const code = normalizeCode(roomCode);
  const raw = localStorage.getItem(SESSION_KEY_PREFIX + code);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredSession;
  } catch {
    return null;
  }
}

export function clearSession(roomCode: string): void {
  const code = normalizeCode(roomCode);
  localStorage.removeItem(SESSION_KEY_PREFIX + code);
}

export function loadLastPrefs(): { name: string; color: string } {
  return {
    name: localStorage.getItem("imaginarium_last_name") ?? "",
    color: localStorage.getItem("imaginarium_last_color") ?? "coral",
  };
}

export async function fetchDecks(): Promise<DeckInfo[]> {
  const res = await fetch("/api/decks");
  if (!res.ok) throw new Error("Не удалось загрузить список колод");
  const data = (await res.json()) as { decks: DeckInfo[] };
  return data.decks ?? [];
}

export async function fetchRoomInfo(
  roomCode: string
): Promise<{ roomCode: string; phase: string; playerCount: number; usedColors: string[] } | null> {
  const code = normalizeCode(roomCode);
  const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Не удалось проверить комнату");
  return res.json();
}

export async function createRoom(name: string, color: string): Promise<StoredSession> {
  const res = await fetch("/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, color }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Не удалось создать комнату");
  const session: StoredSession = {
    roomCode: data.roomCode,
    playerId: data.playerId,
    playerToken: data.playerToken,
    name: data.name,
    color: data.color,
    isSpectator: Boolean(data.isSpectator),
  };
  saveSession(session);
  return session;
}

export async function joinRoom(roomCode: string, name: string, color: string): Promise<StoredSession> {
  const code = normalizeCode(roomCode);
  const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, color }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Не удалось войти в комнату");
  const session: StoredSession = {
    roomCode: data.roomCode,
    playerId: data.playerId,
    playerToken: data.playerToken,
    name: data.name,
    color: data.color,
    isSpectator: Boolean(data.isSpectator),
  };
  saveSession(session);
  return session;
}

export function buildWsUrl(params: {
  roomCode: string;
  role: "player" | "board";
  playerId?: string;
  token?: string;
}): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const qs = new URLSearchParams({
    room: normalizeCode(params.roomCode),
    role: params.role,
  });
  if (params.playerId) qs.set("playerId", params.playerId);
  if (params.token) qs.set("token", params.token);
  return `${proto}//${window.location.host}/ws?${qs.toString()}`;
}
