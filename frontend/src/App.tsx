import React, { useCallback, useEffect, useRef, useState } from "react";
import { buildWsUrl, clearSession, fetchDecks, loadSession, normalizeCode } from "./api";
import { BoardView } from "./components/BoardView";
import { GameView } from "./components/GameView";
import { HomeView } from "./components/HomeView";
import { LobbyView } from "./components/LobbyView";
import type { ClientState, DeckInfo, StoredSession } from "./types";

type Route =
  | { kind: "home" }
  | { kind: "room"; code: string }
  | { kind: "board"; code: string };

function parseRoute(pathname: string): Route {
  const boardMatch = pathname.match(/^\/room\/([^/]+)\/board\/?$/i);
  if (boardMatch) {
    return { kind: "board", code: normalizeCode(decodeURIComponent(boardMatch[1])) };
  }
  const roomMatch = pathname.match(/^\/room\/([^/]+)\/?$/i);
  if (roomMatch) {
    return { kind: "room", code: normalizeCode(decodeURIComponent(roomMatch[1])) };
  }
  return { kind: "home" };
}

export const App: React.FC = () => {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));
  const [session, setSession] = useState<StoredSession | null>(() => {
    const r = parseRoute(window.location.pathname);
    return r.kind === "room" ? loadSession(r.code) : null;
  });
  const [state, setState] = useState<ClientState | null>(null);
  const [decks, setDecks] = useState<DeckInfo[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [wsDisconnected, setWsDisconnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, "", path);
    const next = parseRoute(path);
    setRoute(next);
    if (next.kind === "room") {
      setSession(loadSession(next.code));
    } else {
      setSession(null);
      setState(null);
    }
  }, []);

  useEffect(() => {
    const onPop = () => {
      const next = parseRoute(window.location.pathname);
      setRoute(next);
      if (next.kind === "room") {
        setSession(loadSession(next.code));
      } else {
        setSession(null);
        setState(null);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Load decks when in lobby or home
  useEffect(() => {
    fetchDecks().then(setDecks).catch(() => {});
  }, [route.kind, state?.phase]);

  // Show temporary error toast
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3500);
  }, []);

  // Manage player WebSocket connection
  useEffect(() => {
    if (route.kind !== "room" || !session) {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    let stopped = false;
    let reconnectTimer: number | undefined;

    const connect = () => {
      if (stopped) return;
      const url = buildWsUrl({
        roomCode: session.roomCode,
        role: "player",
        playerId: session.playerId,
        token: session.playerToken,
      });
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsDisconnected(false);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "state") {
            setState(msg.payload as ClientState);
          } else if (msg.type === "error" && msg.error) {
            showToast(msg.error);
          }
        } catch {}
      };

      ws.onclose = () => {
        if (stopped) return;
        setWsDisconnected(true);
        // Verify whether room/session still exists; if 404, clear session cleanly
        fetch(`/api/rooms/${encodeURIComponent(session.roomCode)}`)
          .then((res) => {
            if (res.status === 404 && !stopped) {
              clearSession(session.roomCode);
              setSession(null);
              setState(null);
              showToast("Комната закрыта или не найдена");
            } else if (!stopped) {
              reconnectTimer = window.setTimeout(connect, 1500);
            }
          })
          .catch(() => {
            if (!stopped) reconnectTimer = window.setTimeout(connect, 2000);
          });
      };
    };

    connect();
    return () => {
      stopped = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [route, session, showToast]);

  const sendAction = useCallback(
    (act: Record<string, unknown>) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        showToast("Соединение восстанавливается…");
        return;
      }
      ws.send(JSON.stringify(act));
    },
    [showToast]
  );

  const handleLeave = useCallback(() => {
    if (session) {
      clearSession(session.roomCode);
    }
    setSession(null);
    setState(null);
    navigate("/");
  }, [navigate, session]);

  if (route.kind === "board") {
    return <BoardView roomCode={route.code} />;
  }

  if (route.kind === "home" || !session) {
    return (
      <>
        {toast && <div className="toast">{toast}</div>}
        <HomeView
          initialRoomCode={route.kind === "room" ? route.code : undefined}
          onEnterRoom={(s) => {
            setSession(s);
            navigate(`/room/${s.roomCode}`);
          }}
          onOpenBoard={(code) => navigate(`/room/${code}/board`)}
        />
      </>
    );
  }

  if (!state) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <p>Подключаемся к комнате {session.roomCode}…</p>
      </div>
    );
  }

  return (
    <>
      {toast && <div className="toast">{toast}</div>}
      {wsDisconnected && <div className="reconnect-banner">Восстанавливаем соединение…</div>}
      {state.phase === "lobby" ? (
        <LobbyView state={state} decks={decks} sendAction={sendAction} onLeave={handleLeave} />
      ) : (
        <GameView state={state} sendAction={sendAction} onLeave={handleLeave} />
      )}
    </>
  );
};
