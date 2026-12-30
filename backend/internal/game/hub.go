package game

import (
	"fmt"
	"strings"
	"sync"
	"time"

	"imaginarium/internal/decks"
)

var codePrefixes = []string{
	"SLON", "LUNA", "MARS", "ZVEZ", "SOVA", "LISA", "NEBO", "MORE",
	"ROZA", "LUCH", "GORA", "KOTA", "SONA", "MIRA", "VETER", "TUCH",
}

type Hub struct {
	mu      sync.RWMutex
	rooms   map[string]*Room
	loader  *decks.Loader
	roomTTL time.Duration
	stopCh  chan struct{}
}

func NewHub(loader *decks.Loader, roomTTL time.Duration) *Hub {
	if roomTTL <= 0 {
		roomTTL = 4 * time.Hour
	}
	h := &Hub{
		rooms:   make(map[string]*Room),
		loader:  loader,
		roomTTL: roomTTL,
		stopCh:  make(chan struct{}),
	}
	go h.cleanupLoop()
	return h
}

func (h *Hub) Close() {
	close(h.stopCh)
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, r := range h.rooms {
		r.StopTimers()
	}
}

func NormalizeRoomCode(code string) string {
	code = strings.ToUpper(strings.TrimSpace(code))
	code = strings.ReplaceAll(code, " ", "")
	code = strings.ReplaceAll(code, "-", "")
	return code
}

func (h *Hub) generateCodeLocked() string {
	for i := 0; i < 64; i++ {
		prefix := codePrefixes[cryptoRandInt(len(codePrefixes))]
		num := 10 + cryptoRandInt(90)
		code := fmt.Sprintf("%s%d", prefix, num)
		if _, exists := h.rooms[code]; !exists {
			return code
		}
	}
	for {
		code := strings.ToUpper(randomHex(3))
		if _, exists := h.rooms[code]; !exists {
			return code
		}
	}
}

func (h *Hub) CreateRoom() *Room {
	h.mu.Lock()
	defer h.mu.Unlock()
	code := h.generateCodeLocked()
	room := NewRoom(code, h.loader)
	h.rooms[code] = room
	return room
}

func (h *Hub) GetRoom(code string) (*Room, bool) {
	norm := NormalizeRoomCode(code)
	h.mu.RLock()
	defer h.mu.RUnlock()
	r, ok := h.rooms[norm]
	return r, ok
}

func (h *Hub) RoomCount() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.rooms)
}

func (h *Hub) CleanupExpired(now time.Time) int {
	h.mu.Lock()
	defer h.mu.Unlock()
	removed := 0
	for code, r := range h.rooms {
		if now.Sub(r.LastActivity()) > h.roomTTL {
			r.StopTimers()
			delete(h.rooms, code)
			removed++
		}
	}
	return removed
}

func (h *Hub) cleanupLoop() {
	ticker := time.NewTicker(10 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			h.CleanupExpired(time.Now())
		case <-h.stopCh:
			return
		}
	}
}
