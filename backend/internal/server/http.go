package server

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gorilla/websocket"

	"imaginarium/internal/decks"
	"imaginarium/internal/game"
)

type Server struct {
	hub      *game.Hub
	loader   *decks.Loader
	webDir   string
	decksDir string
	upgrader websocket.Upgrader
}

func New(hub *game.Hub, loader *decks.Loader, webDir, decksDir string) *Server {
	return &Server{
		hub:      hub,
		loader:   loader,
		webDir:   webDir,
		decksDir: decksDir,
		upgrader: websocket.Upgrader{
			ReadBufferSize:  4096,
			WriteBufferSize: 4096,
			CheckOrigin: func(r *http.Request) bool {
				return true
			},
		},
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("GET /api/decks", s.handleListDecks)
	mux.HandleFunc("POST /api/rooms", s.handleCreateRoom)
	mux.HandleFunc("GET /api/rooms/{code}", s.handleGetRoom)
	mux.HandleFunc("POST /api/rooms/{code}/join", s.handleJoinRoom)
	mux.HandleFunc("GET /ws", s.handleWS)
	mux.Handle("/decks/", s.handleDeckStatic())
	mux.HandleFunc("/", s.handleSPA)
	return mux
}

func writeJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"ok":    true,
		"rooms": s.hub.RoomCount(),
	})
}

func (s *Server) handleListDecks(w http.ResponseWriter, r *http.Request) {
	list, err := s.loader.List()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"decks": list,
	})
}

type createRoomRequest struct {
	Name  string `json:"name"`
	Color string `json:"color"`
}

func (s *Server) handleCreateRoom(w http.ResponseWriter, r *http.Request) {
	var req createRoomRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "некорректный запрос"})
		return
	}
	room := s.hub.CreateRoom()
	joined, err := room.JoinPlayer(req.Name, req.Color)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"roomCode":    room.Code(),
		"playerId":    joined.PlayerID,
		"playerToken": joined.PlayerToken,
		"isSpectator": joined.IsSpectator,
		"color":       joined.Color,
		"name":        joined.Name,
	})
}

func (s *Server) handleGetRoom(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("code")
	room, ok := s.hub.GetRoom(code)
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "комната не найдена"})
		return
	}
	st := room.StateFor("board", "")
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"roomCode":    st.RoomCode,
		"phase":       st.Phase,
		"playerCount": len(st.Players),
		"usedColors": func() []string {
			out := make([]string, 0, len(st.Players))
			for _, p := range st.Players {
				out = append(out, p.Color)
			}
			return out
		}(),
	})
}

func (s *Server) handleJoinRoom(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("code")
	room, ok := s.hub.GetRoom(code)
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "комната не найдена"})
		return
	}
	var req createRoomRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "некорректный запрос"})
		return
	}
	joined, err := room.JoinPlayer(req.Name, req.Color)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"roomCode":    room.Code(),
		"playerId":    joined.PlayerID,
		"playerToken": joined.PlayerToken,
		"isSpectator": joined.IsSpectator,
		"color":       joined.Color,
		"name":        joined.Name,
	})
}

func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	roomCode := q.Get("room")
	role := q.Get("role")
	playerID := q.Get("playerId")
	token := q.Get("token")

	room, ok := s.hub.GetRoom(roomCode)
	if !ok {
		http.Error(w, "комната не найдена", http.StatusNotFound)
		return
	}

	if role != "board" {
		isSpec, valid := room.VerifyPlayer(playerID, token)
		if !valid {
			http.Error(w, "недействительная сессия игрока", http.StatusUnauthorized)
			return
		}
		if isSpec {
			role = "spectator"
		} else {
			role = "player"
		}
	}

	ws, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("ws upgrade failed: %v", err)
		return
	}

	client := &game.ClientConn{
		Role:     role,
		PlayerID: playerID,
		Send:     make(chan []byte, 32),
	}
	room.RegisterClient(client)

	done := make(chan struct{})
	// Writer loop
	go func() {
		ticker := time.NewTicker(25 * time.Second)
		defer func() {
			ticker.Stop()
			_ = ws.Close()
		}()
		for {
			select {
			case msg, ok := <-client.Send:
				_ = ws.SetWriteDeadline(time.Now().Add(10 * time.Second))
				if !ok {
					_ = ws.WriteMessage(websocket.CloseMessage, []byte{})
					return
				}
				if err := ws.WriteMessage(websocket.TextMessage, msg); err != nil {
					return
				}
			case <-ticker.C:
				_ = ws.SetWriteDeadline(time.Now().Add(10 * time.Second))
				if err := ws.WriteMessage(websocket.PingMessage, nil); err != nil {
					return
				}
			case <-done:
				return
			}
		}
	}()

	// Reader loop
	ws.SetReadLimit(16 * 1024)
	_ = ws.SetReadDeadline(time.Now().Add(60 * time.Second))
	ws.SetPongHandler(func(string) error {
		_ = ws.SetReadDeadline(time.Now().Add(60 * time.Second))
		return nil
	})

	defer func() {
		close(done)
		room.UnregisterClient(client)
	}()

	for {
		_, data, err := ws.ReadMessage()
		if err != nil {
			return
		}
		_ = ws.SetReadDeadline(time.Now().Add(60 * time.Second))

		var act game.ClientAction
		if err := json.Unmarshal(data, &act); err != nil {
			s.sendError(client, "некорректное сообщение")
			continue
		}
		if act.Type == "ping" {
			pong, _ := json.Marshal(game.WSMessage{Type: "pong"})
			select {
			case client.Send <- pong:
			default:
			}
			continue
		}
		if role != "player" {
			s.sendError(client, "наблюдатели не могут совершать игровые действия")
			continue
		}
		if err := room.HandleAction(playerID, act); err != nil {
			s.sendError(client, err.Error())
		}
	}
}

func (s *Server) sendError(client *game.ClientConn, msg string) {
	data, _ := json.Marshal(game.WSMessage{
		Type:  "error",
		Error: msg,
	})
	select {
	case client.Send <- data:
	default:
	}
}

func (s *Server) handleDeckStatic() http.Handler {
	fs := http.StripPrefix("/decks/", http.FileServer(http.Dir(s.decksDir)))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "..") {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		if strings.HasSuffix(strings.ToLower(r.URL.Path), ".webp") ||
			strings.HasSuffix(strings.ToLower(r.URL.Path), ".png") ||
			strings.HasSuffix(strings.ToLower(r.URL.Path), ".jpg") ||
			strings.HasSuffix(strings.ToLower(r.URL.Path), ".svg") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		fs.ServeHTTP(w, r)
	})
}

func (s *Server) handleSPA(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/decks/") {
		http.NotFound(w, r)
		return
	}
	clean := filepath.Clean(r.URL.Path)
	clean = strings.TrimPrefix(clean, "/")
	fullPath := filepath.Join(s.webDir, clean)

	if clean != "" {
		if info, err := os.Stat(fullPath); err == nil && !info.IsDir() {
			if strings.HasPrefix(clean, "assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			}
			http.ServeFile(w, r, fullPath)
			return
		}
	}

	indexPath := filepath.Join(s.webDir, "index.html")
	if _, err := os.Stat(indexPath); err != nil {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("Imaginarium backend is running. Build frontend into --web-dir to serve the UI."))
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, indexPath)
}
