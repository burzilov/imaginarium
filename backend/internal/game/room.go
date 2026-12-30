package game

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"imaginarium/internal/decks"
)

type ClientConn struct {
	Role     string // "player", "spectator", "board"
	PlayerID string
	Send     chan []byte
}

type Room struct {
	mu          sync.Mutex
	code        string
	phase       Phase
	settings    Settings
	players     []*Player
	spectators  map[string]*Player // mid-game joiners
	clients     map[*ClientConn]struct{}
	deckLoader  *decks.Loader
	drawPile    []decks.Card
	discardPile []decks.Card
	// loadedDeckKey identifies the deck selection the piles were built from,
	// so consecutive games in the same room keep playing through the same stack.
	loadedDeckKey string
	knownCardIDs  map[string]bool
	roundNumber   int
	storyIdx      int // index in activePlayers
	storyteller   string
	association   string
	submissions   map[string]decks.Card // playerID -> submitted card
	tableOrder    []internalSubmission  // shuffled once voting starts
	votes         map[string]string     // voterPlayerID -> cardID
	lastReveal    *RoundSummary
	winnerIDs     []string
	deadline      time.Time
	phaseTimer    *time.Timer
	timerGen      uint64
	lastActivity  time.Time
	now           nowFunc
}

func NewRoom(code string, loader *decks.Loader) *Room {
	now := time.Now
	return &Room{
		code:       code,
		phase:      PhaseLobby,
		deckLoader: loader,
		settings: Settings{
			DeckIDs:      []string{}, // no deck selected by default; host must pick at least one
			TurnTimerSec: 0,
			TargetScore:  30,
		},
		spectators:   make(map[string]*Player),
		clients:      make(map[*ClientConn]struct{}),
		submissions:  make(map[string]decks.Card),
		votes:        make(map[string]string),
		lastActivity: now(),
		now:          now,
	}
}

func (r *Room) Code() string {
	return r.code
}

func (r *Room) LastActivity() time.Time {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.lastActivity
}

func (r *Room) Phase() Phase {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.phase
}

func (r *Room) StopTimers() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.cancelTimerLocked()
}

func (r *Room) cancelTimerLocked() {
	r.timerGen++
	if r.phaseTimer != nil {
		r.phaseTimer.Stop()
		r.phaseTimer = nil
	}
	r.deadline = time.Time{}
}

func randomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func cryptoRandInt(max int) int {
	if max <= 1 {
		return 0
	}
	v, err := rand.Int(rand.Reader, big.NewInt(int64(max)))
	if err != nil {
		return 0
	}
	return int(v.Int64())
}

func shuffleCards(cards []decks.Card) {
	for i := len(cards) - 1; i > 0; i-- {
		j := cryptoRandInt(i + 1)
		cards[i], cards[j] = cards[j], cards[i]
	}
}

func shuffleSubmissions(subs []internalSubmission) {
	for i := len(subs) - 1; i > 0; i-- {
		j := cryptoRandInt(i + 1)
		subs[i], subs[j] = subs[j], subs[i]
	}
}

func isValidColor(c string) bool {
	for _, vc := range ValidColors {
		if vc == c {
			return true
		}
	}
	return false
}

func (r *Room) pickColorLocked(preferred string) string {
	used := make(map[string]bool)
	for _, p := range r.players {
		used[p.Color] = true
	}
	if isValidColor(preferred) && !used[preferred] {
		return preferred
	}
	for _, vc := range ValidColors {
		if !used[vc] {
			return vc
		}
	}
	if isValidColor(preferred) {
		return preferred
	}
	return ValidColors[len(r.players)%len(ValidColors)]
}

type JoinResult struct {
	PlayerID    string `json:"playerId"`
	PlayerToken string `json:"playerToken"`
	IsSpectator bool   `json:"isSpectator"`
	Color       string `json:"color"`
	Name        string `json:"name"`
}

// JoinPlayer adds a new player (or spectator if game already started) to the room.
func (r *Room) JoinPlayer(name, preferredColor string) (JoinResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	name = strings.TrimSpace(name)
	if name == "" {
		return JoinResult{}, errors.New("укажите имя игрока")
	}
	if utf8.RuneCountInString(name) > 24 {
		runes := []rune(name)
		name = string(runes[:24])
	}

	r.lastActivity = r.now()
	id := "p_" + randomHex(6)
	token := randomHex(16)

	if r.phase != PhaseLobby || len(r.players) >= MaxPlayers {
		spec := &Player{
			ID:          id,
			Name:        name,
			Color:       r.pickColorLocked(preferredColor),
			IsSpectator: true,
			Token:       token,
		}
		r.spectators[id] = spec
		r.broadcastLocked()
		return JoinResult{
			PlayerID:    spec.ID,
			PlayerToken: spec.Token,
			IsSpectator: true,
			Color:       spec.Color,
			Name:        spec.Name,
		}, nil
	}

	color := r.pickColorLocked(preferredColor)
	isHost := len(r.players) == 0
	p := &Player{
		ID:     id,
		Name:   name,
		Color:  color,
		IsHost: isHost,
		Token:  token,
	}
	r.players = append(r.players, p)
	r.broadcastLocked()
	return JoinResult{
		PlayerID:    p.ID,
		PlayerToken: p.Token,
		IsSpectator: false,
		Color:       p.Color,
		Name:        p.Name,
	}, nil
}

// VerifyPlayer validates a reconnect token and returns whether the user is a spectator.
func (r *Room) VerifyPlayer(playerID, token string) (isSpectator bool, ok bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, p := range r.players {
		if p.ID == playerID && p.Token == token {
			return false, true
		}
	}
	if s, exists := r.spectators[playerID]; exists && s.Token == token {
		return true, true
	}
	return false, false
}

func (r *Room) RegisterClient(c *ClientConn) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.lastActivity = r.now()
	r.clients[c] = struct{}{}
	if c.Role == "player" {
		if p := r.findPlayerLocked(c.PlayerID); p != nil {
			p.Connected = true
		}
	} else if c.Role == "spectator" {
		if s, ok := r.spectators[c.PlayerID]; ok {
			s.Connected = true
		}
	}
	r.broadcastLocked()
}

func (r *Room) UnregisterClient(c *ClientConn) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.clients, c)

	// Check if player still has another open connection
	if c.Role == "player" {
		stillConnected := false
		for other := range r.clients {
			if other.Role == "player" && other.PlayerID == c.PlayerID {
				stillConnected = true
				break
			}
		}
		if !stillConnected {
			if p := r.findPlayerLocked(c.PlayerID); p != nil {
				p.Connected = false
				if p.IsHost {
					r.transferHostLocked(p.ID)
				}
			}
		}
	} else if c.Role == "spectator" {
		stillConnected := false
		for other := range r.clients {
			if other.Role == "spectator" && other.PlayerID == c.PlayerID {
				stillConnected = true
				break
			}
		}
		if !stillConnected {
			if s, ok := r.spectators[c.PlayerID]; ok {
				s.Connected = false
			}
		}
	}
	r.broadcastLocked()
}

func (r *Room) transferHostLocked(leavingID string) {
	for _, p := range r.players {
		if p.ID != leavingID && p.Connected {
			for _, op := range r.players {
				op.IsHost = false
			}
			p.IsHost = true
			return
		}
	}
}

func (r *Room) findPlayerLocked(id string) *Player {
	for _, p := range r.players {
		if p.ID == id {
			return p
		}
	}
	return nil
}

// HandleAction processes a player's WebSocket action.
func (r *Room) HandleAction(playerID string, act ClientAction) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.lastActivity = r.now()

	p := r.findPlayerLocked(playerID)
	if p == nil {
		return errors.New("игрок не найден в комнате")
	}

	var err error
	switch act.Type {
	case "update_settings":
		err = r.handleUpdateSettingsLocked(p, act)
	case "change_color":
		err = r.handleChangeColorLocked(p, act.Color)
	case "kick_player":
		err = r.handleKickPlayerLocked(p, act.TargetPlayerID)
	case "start_game":
		err = r.handleStartGameLocked(p)
	case "storyteller_submit":
		err = r.handleStorytellerSubmitLocked(p, act.CardID, act.Association)
	case "player_submit":
		err = r.handlePlayerSubmitLocked(p, act.CardID)
	case "vote":
		err = r.handleVoteLocked(p, act.CardID)
	case "next_round":
		err = r.handleNextRoundLocked(p)
	case "play_again":
		err = r.handlePlayAgainLocked(p)
	default:
		return fmt.Errorf("неизвестное действие: %s", act.Type)
	}
	if err != nil {
		return err
	}
	r.broadcastLocked()
	return nil
}

func (r *Room) handleUpdateSettingsLocked(p *Player, act ClientAction) error {
	if !p.IsHost {
		return errors.New("настройки может менять только хост")
	}
	if r.phase != PhaseLobby {
		return errors.New("настройки можно менять только в лобби")
	}
	if act.DeckIDs != nil {
		r.settings.DeckIDs = act.DeckIDs
	}
	if act.TurnTimerSec != nil {
		v := *act.TurnTimerSec
		if v != 0 && v != 60 && v != 90 {
			return errors.New("допустимые значения таймера: 0, 60 или 90 сек")
		}
		r.settings.TurnTimerSec = v
	}
	if act.TargetScore != nil {
		v := *act.TargetScore
		if v != 0 && v != 20 && v != 30 {
			return errors.New("допустимые цели игры: 20, 30 или 0 (до конца колоды)")
		}
		r.settings.TargetScore = v
	}
	return nil
}

func (r *Room) handleChangeColorLocked(p *Player, color string) error {
	if r.phase != PhaseLobby {
		return errors.New("цвет фишки можно менять только в лобби")
	}
	if !isValidColor(color) {
		return errors.New("неизвестный цвет")
	}
	for _, other := range r.players {
		if other.ID != p.ID && other.Color == color {
			return errors.New("этот цвет уже занят")
		}
	}
	p.Color = color
	return nil
}

func (r *Room) handleKickPlayerLocked(host *Player, targetID string) error {
	if !host.IsHost {
		return errors.New("исключать игроков может только хост")
	}
	if host.ID == targetID {
		return errors.New("нельзя исключить самого себя")
	}
	idx := -1
	for i, pl := range r.players {
		if pl.ID == targetID {
			idx = i
			break
		}
	}
	if idx == -1 {
		return errors.New("игрок не найден")
	}
	target := r.players[idx]
	if r.phase != PhaseLobby && r.phase != PhaseGameOver && target.Connected {
		return errors.New("во время партии можно исключить только отключившегося игрока")
	}

	// Keep the kicked player's cards in circulation so they are not lost
	// from the deck across "Play Again".
	if r.phase != PhaseLobby {
		r.discardMissingLocked(target.Hand)
		target.Hand = nil
		if sub, ok := r.submissions[targetID]; ok {
			// Keep a card that is still displayed on the table only there;
			// next_round or play_again will collect it.
			staysOnTable := r.settings.TargetScore == 0 &&
				len(r.players)-1 >= MinPlayers &&
				(r.phase == PhaseReveal || (r.phase == PhaseVoting && r.storyteller != targetID))
			if !staysOnTable {
				r.discardMissingLocked([]decks.Card{sub})
			}
		}
	}

	// Remove player
	r.players = append(r.players[:idx], r.players[idx+1:]...)
	delete(r.submissions, targetID)
	delete(r.votes, targetID)

	// Disconnect any lingering client sockets for target
	for c := range r.clients {
		if c.PlayerID == targetID {
			delete(r.clients, c)
		}
	}

	if r.phase != PhaseLobby {
		if len(r.players) < MinPlayers {
			r.cancelTimerLocked()
			r.finishGameLocked()
			return nil
		}
		if r.storyIdx >= len(r.players) {
			r.storyIdx = 0
		}
		if r.storyteller == targetID && r.phase != PhaseGameOver {
			if r.settings.TargetScore == 0 {
				// The round is already scored: keep its results so that
				// next_round can continue or end the game normally.
				if r.phase == PhaseReveal {
					return nil
				}
				// The cancelled round must not consume the remaining
				// players' cards: return them and restart with equal hands.
				for _, pl := range r.players {
					if sub, ok := r.submissions[pl.ID]; ok {
						pl.Hand = append(pl.Hand, sub)
					}
				}
				r.cancelTimerLocked()
				r.submissions = make(map[string]decks.Card)
				r.tableOrder = nil
				r.votes = make(map[string]string)
				for _, pl := range r.players {
					if len(pl.Hand) == 0 {
						r.finishGameLocked()
						return nil
					}
				}
				r.startRoundLocked()
				return nil
			}
			// Restart round with next storyteller; cards already put on the
			// table this round go to the discard pile instead of vanishing.
			r.discardMissingLocked(r.tableCardsLocked())
			r.cancelTimerLocked()
			r.startRoundLocked()
			return nil
		}
		if r.phase == PhasePlayersPick && r.allNonStorytellersSubmittedLocked() {
			r.beginVotingLocked()
		} else if r.phase == PhaseVoting && r.allNonStorytellersVotedLocked() {
			r.finishVotingLocked()
		}
	}
	return nil
}

func (r *Room) handleStartGameLocked(p *Player) error {
	if !p.IsHost {
		return errors.New("начать игру может только хост")
	}
	if r.phase != PhaseLobby {
		return errors.New("игра уже запущена")
	}
	if len(r.players) < MinPlayers {
		return fmt.Errorf("для старта нужно минимум %d игрока", MinPlayers)
	}
	if len(r.settings.DeckIDs) == 0 {
		return errors.New("выберите хотя бы одну колоду")
	}
	if r.deckLoader == nil {
		return errors.New("загрузчик колод не настроен")
	}
	cards, err := r.deckLoader.CollectCards(r.settings.DeckIDs)
	if err != nil {
		return fmt.Errorf("ошибка загрузки колод: %w", err)
	}
	needed := len(r.players) * HandSize
	if len(cards) < needed {
		return fmt.Errorf("в выбранных колодах %d карт, нужно минимум %d", len(cards), needed)
	}

	key := deckKey(r.settings.DeckIDs)
	if key == r.loadedDeckKey && len(r.drawPile)+len(r.discardPile) > 0 {
		// Same deck selection as the previous game in this room: keep playing
		// through the remaining draw pile before any played card comes back.
		r.reconcileDeckLocked(cards)
	} else {
		shuffleCards(cards)
		r.drawPile = cards
		r.discardPile = nil
		r.loadedDeckKey = key
	}
	r.knownCardIDs = make(map[string]bool, len(cards))
	for _, c := range cards {
		r.knownCardIDs[c.ID] = true
	}
	if len(r.drawPile)+len(r.discardPile) < needed {
		return fmt.Errorf("в колоде осталось %d карт, нужно минимум %d", len(r.drawPile)+len(r.discardPile), needed)
	}
	r.roundNumber = 0
	r.storyIdx = 0
	r.lastReveal = nil
	r.winnerIDs = nil

	for _, pl := range r.players {
		pl.Score = 0
		pl.Hand = make([]decks.Card, 0, HandSize)
		for i := 0; i < HandSize; i++ {
			if c, ok := r.drawOneWithReshuffleLocked(true); ok {
				pl.Hand = append(pl.Hand, c)
			}
		}
	}

	r.startRoundLocked()
	return nil
}

func deckKey(ids []string) string {
	cp := append([]string(nil), ids...)
	sort.Strings(cp)
	out := cp[:0]
	for i, id := range cp {
		if i == 0 || id != cp[i-1] {
			out = append(out, id)
		}
	}
	return strings.Join(out, "\x00")
}

// reconcileDeckLocked syncs the kept piles with the cards currently on disk:
// cards removed from the deck are dropped, and newly added cards are shuffled
// and appended to the draw pile (they have not been played yet).
func (r *Room) reconcileDeckLocked(cards []decks.Card) {
	onDisk := make(map[string]decks.Card, len(cards))
	for _, c := range cards {
		onDisk[c.ID] = c
	}
	present := make(map[string]bool)
	filter := func(pile []decks.Card) []decks.Card {
		out := pile[:0]
		for _, c := range pile {
			fresh, ok := onDisk[c.ID]
			if !ok || present[c.ID] {
				continue
			}
			present[c.ID] = true
			out = append(out, fresh)
		}
		return out
	}
	r.drawPile = filter(r.drawPile)
	r.discardPile = filter(r.discardPile)
	var added []decks.Card
	for _, c := range cards {
		if !present[c.ID] {
			present[c.ID] = true
			added = append(added, c)
		}
	}
	if len(added) > 0 {
		shuffleCards(added)
		r.drawPile = append(r.drawPile, added...)
	}
}

// discardMissingLocked appends cards to the discard pile, skipping any card
// that is already in the draw or discard pile (prevents duplicates).
func (r *Room) discardMissingLocked(cards []decks.Card) {
	present := make(map[string]bool, len(r.drawPile)+len(r.discardPile))
	for _, c := range r.drawPile {
		present[c.ID] = true
	}
	for _, c := range r.discardPile {
		present[c.ID] = true
	}
	for _, c := range cards {
		if present[c.ID] {
			continue
		}
		present[c.ID] = true
		r.discardPile = append(r.discardPile, c)
	}
}

// tableCardsLocked returns the cards currently placed on the table this round.
func (r *Room) tableCardsLocked() []decks.Card {
	if len(r.tableOrder) > 0 {
		out := make([]decks.Card, 0, len(r.tableOrder))
		for _, sub := range r.tableOrder {
			out = append(out, sub.Card)
		}
		return out
	}
	out := make([]decks.Card, 0, len(r.submissions))
	for _, c := range r.submissions {
		out = append(out, c)
	}
	return out
}

// drawOneWithReshuffleLocked draws the top card of the draw pile. Only when the
// draw pile is completely empty and allowReshuffle is true, the discard pile is
// shuffled and becomes the new draw pile.
func (r *Room) drawOneWithReshuffleLocked(allowReshuffle bool) (decks.Card, bool) {
	if len(r.drawPile) == 0 {
		if !allowReshuffle || len(r.discardPile) == 0 {
			return decks.Card{}, false
		}
		shuffleCards(r.discardPile)
		r.drawPile = r.discardPile
		r.discardPile = nil
	}
	c := r.drawPile[0]
	r.drawPile = r.drawPile[1:]
	return c, true
}

func (r *Room) drawOneLocked() decks.Card {
	c, _ := r.drawOneWithReshuffleLocked(false)
	return c
}

func (r *Room) startRoundLocked() {
	r.roundNumber++
	if r.storyIdx >= len(r.players) {
		r.storyIdx = 0
	}
	r.storyteller = r.players[r.storyIdx].ID
	r.association = ""
	r.submissions = make(map[string]decks.Card)
	r.tableOrder = nil
	r.votes = make(map[string]string)
	r.phase = PhaseStorytellerPick
	r.armTimerLocked()
}

func (r *Room) armTimerLocked() {
	r.cancelTimerLocked()
	if r.settings.TurnTimerSec <= 0 {
		return
	}
	dur := time.Duration(r.settings.TurnTimerSec) * time.Second
	r.armTimerWithDurationLocked(dur)
}

// ArmCustomTimerForTest allows tests to arm a short timer without waiting 60s.
func (r *Room) ArmCustomTimerForTest(dur time.Duration) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.armTimerWithDurationLocked(dur)
	r.broadcastLocked()
}

func (r *Room) armTimerWithDurationLocked(dur time.Duration) {
	r.cancelTimerLocked()
	gen := r.timerGen
	r.deadline = r.now().Add(dur)
	r.phaseTimer = time.AfterFunc(dur, func() {
		r.onTimerExpired(gen)
	})
}

func (r *Room) onTimerExpired(gen uint64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.timerGen != gen {
		return
	}
	r.phaseTimer = nil
	r.deadline = time.Time{}

	switch r.phase {
	case PhaseStorytellerPick:
		st := r.findPlayerLocked(r.storyteller)
		if st != nil && len(st.Hand) > 0 {
			card := st.Hand[cryptoRandInt(len(st.Hand))]
			_ = r.handleStorytellerSubmitLocked(st, card.ID, "Тайная ассоциация")
		}
	case PhasePlayersPick:
		for _, pl := range r.players {
			if pl.ID == r.storyteller {
				continue
			}
			if _, ok := r.submissions[pl.ID]; ok {
				continue
			}
			if len(pl.Hand) > 0 {
				card := pl.Hand[cryptoRandInt(len(pl.Hand))]
				_ = r.submitNonStorytellerCardLocked(pl, card.ID)
			}
		}
		if r.allNonStorytellersSubmittedLocked() {
			r.beginVotingLocked()
		}
	case PhaseVoting:
		for _, pl := range r.players {
			if pl.ID == r.storyteller {
				continue
			}
			if _, ok := r.votes[pl.ID]; ok {
				continue
			}
			var candidates []string
			for _, sub := range r.tableOrder {
				if sub.PlayerID != pl.ID {
					candidates = append(candidates, sub.Card.ID)
				}
			}
			if len(candidates) > 0 {
				r.votes[pl.ID] = candidates[cryptoRandInt(len(candidates))]
			}
		}
		if r.allNonStorytellersVotedLocked() {
			r.finishVotingLocked()
		}
	}
	r.broadcastLocked()
}

func removeCardFromHand(p *Player, cardID string) (decks.Card, bool) {
	for i, c := range p.Hand {
		if c.ID == cardID {
			p.Hand = append(p.Hand[:i], p.Hand[i+1:]...)
			return c, true
		}
	}
	return decks.Card{}, false
}

func (r *Room) handleStorytellerSubmitLocked(p *Player, cardID, association string) error {
	if r.phase != PhaseStorytellerPick {
		return errors.New("сейчас не фаза выбора ведущего")
	}
	if p.ID != r.storyteller {
		return errors.New("сейчас ходит другой ведущий")
	}
	assoc := strings.TrimSpace(association)
	if assoc == "" {
		return errors.New("введите текстовую ассоциацию")
	}
	if utf8.RuneCountInString(assoc) > 120 {
		runes := []rune(assoc)
		assoc = string(runes[:120])
	}
	card, ok := removeCardFromHand(p, cardID)
	if !ok {
		return errors.New("карта не найдена в руке")
	}
	r.association = assoc
	r.submissions[p.ID] = card
	r.phase = PhasePlayersPick
	r.armTimerLocked()
	return nil
}

func (r *Room) submitNonStorytellerCardLocked(p *Player, cardID string) error {
	card, ok := removeCardFromHand(p, cardID)
	if !ok {
		return errors.New("карта не найдена в руке")
	}
	r.submissions[p.ID] = card
	return nil
}

func (r *Room) handlePlayerSubmitLocked(p *Player, cardID string) error {
	if r.phase != PhasePlayersPick {
		return errors.New("сейчас не фаза выбора карт")
	}
	if p.ID == r.storyteller {
		return errors.New("ведущий уже выложил карту")
	}
	if _, already := r.submissions[p.ID]; already {
		return errors.New("вы уже выложили карту в этом раунде")
	}
	if err := r.submitNonStorytellerCardLocked(p, cardID); err != nil {
		return err
	}
	if r.allNonStorytellersSubmittedLocked() {
		r.beginVotingLocked()
	}
	return nil
}

func (r *Room) allNonStorytellersSubmittedLocked() bool {
	for _, pl := range r.players {
		if _, ok := r.submissions[pl.ID]; !ok {
			return false
		}
	}
	return true
}

func (r *Room) beginVotingLocked() {
	subs := make([]internalSubmission, 0, len(r.submissions))
	for pid, card := range r.submissions {
		subs = append(subs, internalSubmission{PlayerID: pid, Card: card})
	}
	shuffleSubmissions(subs)
	r.tableOrder = subs
	r.votes = make(map[string]string)
	r.phase = PhaseVoting
	r.armTimerLocked()
}

func (r *Room) handleVoteLocked(p *Player, cardID string) error {
	if r.phase != PhaseVoting {
		return errors.New("сейчас не фаза голосования")
	}
	if p.ID == r.storyteller {
		return errors.New("ведущий не голосует")
	}
	if _, already := r.votes[p.ID]; already {
		return errors.New("вы уже проголосовали")
	}
	var target *internalSubmission
	for i := range r.tableOrder {
		if r.tableOrder[i].Card.ID == cardID {
			target = &r.tableOrder[i]
			break
		}
	}
	if target == nil {
		return errors.New("карта не найдена на столе")
	}
	if target.PlayerID == p.ID {
		return errors.New("нельзя голосовать за собственную карту")
	}
	r.votes[p.ID] = cardID
	if r.allNonStorytellersVotedLocked() {
		r.finishVotingLocked()
	}
	return nil
}

func (r *Room) allNonStorytellersVotedLocked() bool {
	for _, pl := range r.players {
		if pl.ID == r.storyteller {
			continue
		}
		if _, ok := r.votes[pl.ID]; !ok {
			return false
		}
	}
	return true
}

func (r *Room) finishVotingLocked() {
	r.cancelTimerLocked()
	cardOwner := make(map[string]string, len(r.tableOrder))
	var stCardID string
	for _, sub := range r.tableOrder {
		cardOwner[sub.Card.ID] = sub.PlayerID
		if sub.PlayerID == r.storyteller {
			stCardID = sub.Card.ID
		}
	}

	res := ComputeRoundScores(ScoringInput{
		StorytellerID: r.storyteller,
		ActivePlayers: r.players,
		CardOwner:     cardOwner,
		Votes:         r.votes,
	})

	for _, ch := range res.ScoreChanges {
		if pl := r.findPlayerLocked(ch.PlayerID); pl != nil {
			pl.Score = ch.NewScore
		}
	}

	r.lastReveal = &RoundSummary{
		RoundNumber:     r.roundNumber,
		StorytellerID:   r.storyteller,
		Association:     r.association,
		Outcome:         res.Outcome,
		StorytellerCard: stCardID,
		ScoreChanges:    res.ScoreChanges,
	}
	r.phase = PhaseReveal
}

func (r *Room) handleNextRoundLocked(p *Player) error {
	if r.phase != PhaseReveal {
		return errors.New("сейчас не фаза подведения итогов")
	}
	// Discard played cards. A kicked player's card may already be discarded.
	for _, sub := range r.tableOrder {
		if r.settings.TargetScore == 0 {
			r.discardMissingLocked([]decks.Card{sub.Card})
		} else {
			r.discardPile = append(r.discardPile, sub.Card)
		}
	}

	// Check target score win condition
	if r.settings.TargetScore > 0 {
		for _, pl := range r.players {
			if pl.Score >= r.settings.TargetScore {
				r.finishGameLocked()
				return nil
			}
		}
	}

	// Replenish 1 card per player
	if r.settings.TargetScore == 0 {
		// Until all cards are played: never reshuffle the discard pile.
		for _, pl := range r.players {
			if len(pl.Hand) == 0 {
				r.finishGameLocked()
				return nil
			}
		}
		// Replenish only when everyone can draw a card. Otherwise keep
		// playing down the cards already in hand.
		if len(r.drawPile) >= len(r.players) {
			for _, pl := range r.players {
				if len(pl.Hand) < HandSize {
					if c, ok := r.drawOneWithReshuffleLocked(false); ok {
						pl.Hand = append(pl.Hand, c)
					}
				}
			}
		}
		r.storyIdx = (r.storyIdx + 1) % len(r.players)
		r.startRoundLocked()
		return nil
	} else {
		// Target score mode: remaining draw pile cards are dealt first; the
		// discard is reshuffled only once the draw pile is fully exhausted.
		if len(r.drawPile)+len(r.discardPile) < len(r.players) {
			r.finishGameLocked()
			return nil
		}
	}

	allowReshuffle := r.settings.TargetScore > 0
	for _, pl := range r.players {
		if len(pl.Hand) < HandSize {
			if c, ok := r.drawOneWithReshuffleLocked(allowReshuffle); ok {
				pl.Hand = append(pl.Hand, c)
			}
		}
	}

	r.storyIdx = (r.storyIdx + 1) % len(r.players)
	r.startRoundLocked()
	return nil
}

func (r *Room) finishGameLocked() {
	r.cancelTimerLocked()
	r.phase = PhaseGameOver
	maxScore := -1
	for _, pl := range r.players {
		if pl.Score > maxScore {
			maxScore = pl.Score
		}
	}
	r.winnerIDs = nil
	for _, pl := range r.players {
		if pl.Score == maxScore {
			r.winnerIDs = append(r.winnerIDs, pl.ID)
		}
	}
}

func (r *Room) handlePlayAgainLocked(p *Player) error {
	if !p.IsHost {
		return errors.New("перезапустить игру может только хост")
	}
	if r.phase != PhaseGameOver {
		return errors.New("игра ещё не завершена")
	}
	r.cancelTimerLocked()
	r.phase = PhaseLobby
	r.roundNumber = 0
	r.storyIdx = 0
	r.storyteller = ""
	r.association = ""
	// Cards still on the table (e.g. game ended by a kick) must be captured
	// before the round state is cleared.
	tableCards := r.tableCardsLocked()
	r.submissions = make(map[string]decks.Card)
	r.tableOrder = nil
	r.votes = make(map[string]string)
	r.lastReveal = nil
	r.winnerIDs = nil
	// Keep the piles: unplayed cards still in players' hands and any cards
	// left on the table go to the discard pile, so the next game continues
	// through the remaining draw pile before played cards return.
	for _, pl := range r.players {
		r.discardPile = append(r.discardPile, pl.Hand...)
		pl.Score = 0
		pl.Hand = nil
	}
	// Only if the game ended before next_round moved them to the discard.
	// (skipped when next_round already discarded them).
	r.discardMissingLocked(tableCards)
	return nil
}

func (r *Room) StateFor(role, playerID string) ClientState {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.buildStateLocked(role, playerID)
}

func (r *Room) buildStateLocked(role, viewerID string) ClientState {
	players := make([]PlayerPublicView, 0, len(r.players))
	for _, pl := range r.players {
		ready := false
		switch r.phase {
		case PhaseStorytellerPick:
			ready = pl.ID != r.storyteller // waiting only on storyteller
		case PhasePlayersPick:
			_, ready = r.submissions[pl.ID]
		case PhaseVoting:
			if pl.ID == r.storyteller {
				ready = true
			} else {
				_, ready = r.votes[pl.ID]
			}
		case PhaseReveal:
			ready = true
		}
		players = append(players, PlayerPublicView{
			ID:          pl.ID,
			Name:        pl.Name,
			Color:       pl.Color,
			Score:       pl.Score,
			Connected:   pl.Connected,
			IsHost:      pl.IsHost,
			IsSpectator: false,
			Ready:       ready,
			HandCount:   len(pl.Hand),
		})
	}

	spectatorCount := 0
	for _, s := range r.spectators {
		if s.Connected {
			spectatorCount++
		}
	}
	boardCount := 0
	for c := range r.clients {
		if c.Role == "board" {
			boardCount++
		}
	}

	var tableCards []TableCard
	if r.phase == PhaseVoting || r.phase == PhaseReveal {
		tableCards = make([]TableCard, 0, len(r.tableOrder))
		for i, sub := range r.tableOrder {
			tc := TableCard{
				Card:  sub.Card,
				Index: i + 1,
			}
			if role == "player" && sub.PlayerID == viewerID {
				tc.IsOwn = true
			}
			if r.phase == PhaseReveal {
				tc.OwnerID = sub.PlayerID
				if owner := r.findPlayerLocked(sub.PlayerID); owner != nil {
					tc.OwnerName = owner.Name
					tc.OwnerColor = owner.Color
				}
				tc.IsStoryteller = sub.PlayerID == r.storyteller
				for _, pl := range r.players {
					if r.votes[pl.ID] == sub.Card.ID {
						tc.VoterIDs = append(tc.VoterIDs, pl.ID)
					}
				}
			}
			tableCards = append(tableCards, tc)
		}
	}

	var deadlineUnix int64
	if !r.deadline.IsZero() {
		deadlineUnix = r.deadline.Unix()
	}

	st := ClientState{
		RoomCode:          r.code,
		Phase:             r.phase,
		Settings:          r.settings,
		Players:           players,
		SpectatorCount:    spectatorCount,
		BoardCount:        boardCount,
		RoundNumber:       r.roundNumber,
		StorytellerID:     r.storyteller,
		Association:       r.association,
		TableCards:        tableCards,
		LastReveal:        r.lastReveal,
		WinnerIDs:         r.winnerIDs,
		DrawPileRemaining: len(r.drawPile),
		PhaseDeadlineUnix: deadlineUnix,
		ServerTimeUnix:    r.now().Unix(),
		ViewerRole:        role,
	}

	if role == "player" {
		st.MeID = viewerID
		if pl := r.findPlayerLocked(viewerID); pl != nil {
			handCopy := make([]decks.Card, len(pl.Hand))
			copy(handCopy, pl.Hand)
			st.MyHand = handCopy
		}
		if sub, ok := r.submissions[viewerID]; ok {
			st.MySubmittedCardID = sub.ID
		}
		if voted, ok := r.votes[viewerID]; ok {
			st.MyVotedCardID = voted
		}
	} else if role == "spectator" {
		st.MeID = viewerID
	}

	return st
}

func (r *Room) broadcastLocked() {
	for c := range r.clients {
		st := r.buildStateLocked(c.Role, c.PlayerID)
		data, err := json.Marshal(WSMessage{
			Type:    "state",
			Payload: st,
		})
		if err != nil {
			continue
		}
		select {
		case c.Send <- data:
		default:
			// Drop oldest message if slow client
			select {
			case <-c.Send:
			default:
			}
			select {
			case c.Send <- data:
			default:
			}
		}
	}
}
