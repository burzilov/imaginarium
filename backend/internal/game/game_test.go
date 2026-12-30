package game

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"imaginarium/internal/decks"
)

func makeTempDeck(t *testing.T, cardCount int) *decks.Loader {
	t.Helper()
	dir := t.TempDir()
	deckDir := filepath.Join(dir, "demo")
	if err := os.MkdirAll(deckDir, 0o755); err != nil {
		t.Fatal(err)
	}
	type rawCard struct {
		ID    string `json:"id"`
		Thumb string `json:"thumb"`
		Full  string `json:"full"`
		Title string `json:"title"`
	}
	cards := make([]rawCard, 0, cardCount)
	for i := 1; i <= cardCount; i++ {
		cards = append(cards, rawCard{
			ID:    fmt.Sprintf("demo-%03d", i),
			Thumb: fmt.Sprintf("thumb/%03d.webp", i),
			Full:  fmt.Sprintf("full/%03d.webp", i),
			Title: fmt.Sprintf("Card %d", i),
		})
	}
	manifest := map[string]interface{}{
		"id":          "demo",
		"name":        "Demo",
		"description": "Test deck",
		"cover":       "thumb/001.webp",
		"cards":       cards,
	}
	b, _ := json.Marshal(manifest)
	if err := os.WriteFile(filepath.Join(deckDir, "deck.json"), b, 0o644); err != nil {
		t.Fatal(err)
	}
	return decks.NewLoader(dir)
}

func TestFullRoundAntiSelfVoteAndReconnect(t *testing.T) {
	loader := makeTempDeck(t, 36)
	room := NewRoom("SLON42", loader)
	room.mu.Lock()
	room.settings.DeckIDs = []string{"demo"}
	room.mu.Unlock()
	defer room.StopTimers()

	j1, err := room.JoinPlayer("Алиса", "coral")
	if err != nil {
		t.Fatal(err)
	}
	j2, _ := room.JoinPlayer("Борис", "sky")
	j3, _ := room.JoinPlayer("Вера", "emerald")

	// Verify reconnect token auth
	if isSpec, ok := room.VerifyPlayer(j1.PlayerID, j1.PlayerToken); !ok || isSpec {
		t.Fatalf("expected valid player token")
	}
	if _, ok := room.VerifyPlayer(j1.PlayerID, "wrong-token"); ok {
		t.Fatalf("expected invalid token rejected")
	}

	// Start game
	if err := room.HandleAction(j1.PlayerID, ClientAction{Type: "start_game"}); err != nil {
		t.Fatalf("start_game failed: %v", err)
	}
	if room.Phase() != PhaseStorytellerPick {
		t.Fatalf("expected storyteller_pick, got %s", room.Phase())
	}

	// Mid-game join becomes spectator
	spec, err := room.JoinPlayer("Гость", "gold")
	if err != nil || !spec.IsSpectator {
		t.Fatalf("expected mid-game joiner to be spectator: %+v, err=%v", spec, err)
	}
	if isSpec, ok := room.VerifyPlayer(spec.PlayerID, spec.PlayerToken); !ok || !isSpec {
		t.Fatalf("expected valid spectator token")
	}

	// Board view must never leak private hands
	boardState := room.StateFor("board", "")
	if len(boardState.MyHand) != 0 {
		t.Fatalf("board state leaked hand")
	}

	s1 := room.StateFor("player", j1.PlayerID)
	s2 := room.StateFor("player", j2.PlayerID)
	s3 := room.StateFor("player", j3.PlayerID)
	if len(s1.MyHand) != HandSize || len(s2.MyHand) != HandSize || len(s3.MyHand) != HandSize {
		t.Fatalf("expected 6 cards each")
	}

	// Empty association rejected
	if err := room.HandleAction(j1.PlayerID, ClientAction{
		Type:        "storyteller_submit",
		CardID:      s1.MyHand[0].ID,
		Association: "   ",
	}); err == nil {
		t.Fatalf("expected empty association error")
	}

	stCard := s1.MyHand[0].ID
	if err := room.HandleAction(j1.PlayerID, ClientAction{
		Type:        "storyteller_submit",
		CardID:      stCard,
		Association: "Полёт над облаками",
	}); err != nil {
		t.Fatalf("storyteller_submit failed: %v", err)
	}
	if room.Phase() != PhasePlayersPick {
		t.Fatalf("expected players_pick, got %s", room.Phase())
	}

	p2Card := s2.MyHand[0].ID
	p3Card := s3.MyHand[0].ID
	if err := room.HandleAction(j2.PlayerID, ClientAction{Type: "player_submit", CardID: p2Card}); err != nil {
		t.Fatal(err)
	}
	if err := room.HandleAction(j3.PlayerID, ClientAction{Type: "player_submit", CardID: p3Card}); err != nil {
		t.Fatal(err)
	}
	if room.Phase() != PhaseVoting {
		t.Fatalf("expected voting, got %s", room.Phase())
	}

	// Anti-self-vote validation
	if err := room.HandleAction(j2.PlayerID, ClientAction{Type: "vote", CardID: p2Card}); err == nil {
		t.Fatalf("expected self-vote to be rejected")
	}
	// Storyteller cannot vote
	if err := room.HandleAction(j1.PlayerID, ClientAction{Type: "vote", CardID: p2Card}); err == nil {
		t.Fatalf("expected storyteller vote to be rejected")
	}

	// Valid votes: p2 guesses storyteller, p3 picks p2's card -> partial
	if err := room.HandleAction(j2.PlayerID, ClientAction{Type: "vote", CardID: stCard}); err != nil {
		t.Fatal(err)
	}
	if err := room.HandleAction(j3.PlayerID, ClientAction{Type: "vote", CardID: p2Card}); err != nil {
		t.Fatal(err)
	}
	if room.Phase() != PhaseReveal {
		t.Fatalf("expected reveal, got %s", room.Phase())
	}

	rev := room.StateFor("board", "")
	if rev.LastReveal == nil || rev.LastReveal.Outcome != "partial" {
		t.Fatalf("unexpected reveal: %+v", rev.LastReveal)
	}
	if rev.Players[0].Score != 4 || rev.Players[1].Score != 4 || rev.Players[2].Score != 0 {
		t.Fatalf("unexpected scores after round 1: %+v", rev.Players)
	}

	// Advance to round 2
	if err := room.HandleAction(j1.PlayerID, ClientAction{Type: "next_round"}); err != nil {
		t.Fatal(err)
	}
	if room.Phase() != PhaseStorytellerPick {
		t.Fatalf("expected storyteller_pick in round 2, got %s", room.Phase())
	}
	r2 := room.StateFor("player", j2.PlayerID)
	if r2.RoundNumber != 2 || r2.StorytellerID != j2.PlayerID || len(r2.MyHand) != HandSize {
		t.Fatalf("unexpected round 2 state: round=%d st=%s hand=%d", r2.RoundNumber, r2.StorytellerID, len(r2.MyHand))
	}
}

func TestRoomIsolation(t *testing.T) {
	loader := makeTempDeck(t, 36)
	hub := NewHub(loader, time.Hour)
	defer hub.Close()

	rA := hub.CreateRoom()
	rB := hub.CreateRoom()
	if rA.Code() == rB.Code() {
		t.Fatalf("room codes collided: %s", rA.Code())
	}

	a1, _ := rA.JoinPlayer("ИгрокA1", "coral")
	_, _ = rA.JoinPlayer("ИгрокA2", "sky")
	_, _ = rA.JoinPlayer("ИгрокA3", "gold")

	_, _ = rB.JoinPlayer("ИгрокB1", "violet")

	if err := rA.HandleAction(a1.PlayerID, ClientAction{Type: "update_settings", DeckIDs: []string{"demo"}}); err != nil {
		t.Fatal(err)
	}
	if err := rA.HandleAction(a1.PlayerID, ClientAction{Type: "start_game"}); err != nil {
		t.Fatal(err)
	}
	if rA.Phase() != PhaseStorytellerPick {
		t.Fatalf("room A should be playing")
	}
	if rB.Phase() != PhaseLobby {
		t.Fatalf("room B should still be in lobby")
	}
	if len(rB.StateFor("board", "").Players) != 1 {
		t.Fatalf("room B player count affected by room A")
	}
}

func TestTimerExpiryAutoAction(t *testing.T) {
	loader := makeTempDeck(t, 36)
	room := NewRoom("LUNA11", loader)
	room.mu.Lock()
	room.settings.DeckIDs = []string{"demo"}
	room.mu.Unlock()
	defer room.StopTimers()

	j1, _ := room.JoinPlayer("A", "coral")
	_, _ = room.JoinPlayer("B", "sky")
	_, _ = room.JoinPlayer("C", "gold")

	if err := room.HandleAction(j1.PlayerID, ClientAction{Type: "start_game"}); err != nil {
		t.Fatal(err)
	}

	// Expire storyteller_pick
	room.ArmCustomTimerForTest(25 * time.Millisecond)
	time.Sleep(80 * time.Millisecond)
	if room.Phase() != PhasePlayersPick {
		t.Fatalf("expected auto-advance to players_pick, got %s", room.Phase())
	}

	// Expire players_pick
	room.ArmCustomTimerForTest(25 * time.Millisecond)
	time.Sleep(80 * time.Millisecond)
	if room.Phase() != PhaseVoting {
		t.Fatalf("expected auto-advance to voting, got %s", room.Phase())
	}

	// Expire voting
	room.ArmCustomTimerForTest(25 * time.Millisecond)
	time.Sleep(80 * time.Millisecond)
	if room.Phase() != PhaseReveal {
		t.Fatalf("expected auto-advance to reveal, got %s", room.Phase())
	}
}

// ---- Deck exhaustion / reshuffle tests ----

func ids(cards []decks.Card) []string {
	out := make([]string, len(cards))
	for i, c := range cards {
		out[i] = c.ID
	}
	return out
}

func snapshotPiles(room *Room) (draw, discard []string) {
	room.mu.Lock()
	defer room.mu.Unlock()
	return ids(room.drawPile), ids(room.discardPile)
}

func handOf(room *Room, id string) []decks.Card {
	return room.StateFor("player", id).MyHand
}

// assertNoDuplicates checks that every card exists at most once across draw
// pile, discard pile, hands and the table.
func assertNoDuplicates(t *testing.T, room *Room, deckSize int) {
	t.Helper()
	room.mu.Lock()
	defer room.mu.Unlock()
	seen := map[string]string{}
	add := func(where string, cards []decks.Card) {
		for _, c := range cards {
			if prev, ok := seen[c.ID]; ok {
				t.Fatalf("card %s duplicated: in %s and %s", c.ID, prev, where)
			}
			seen[c.ID] = where
		}
	}
	add("draw", room.drawPile)
	add("discard", room.discardPile)
	for _, pl := range room.players {
		add("hand:"+pl.ID, pl.Hand)
	}
	// Cards on the table are only "live" during players_pick / voting / reveal
	// of an unfinished round; after next_round they are already in discard.
	if room.phase == PhasePlayersPick || room.phase == PhaseVoting || room.phase == PhaseReveal {
		add("table", room.tableCardsLocked())
	}
	if len(seen) != deckSize {
		t.Fatalf("card conservation broken: %d of %d cards accounted for (phase %s)", len(seen), deckSize, room.phase)
	}
}

// playOneRound plays a full round with partial outcome and advances via next_round.
// It returns the IDs of the cards played onto the table this round.
func playOneRound(t *testing.T, room *Room, players []string) []string {
	t.Helper()
	st := room.StateFor("board", "").StorytellerID
	var others []string
	for _, p := range players {
		if p != st {
			others = append(others, p)
		}
	}
	stCard := handOf(room, st)[0].ID
	if err := room.HandleAction(st, ClientAction{Type: "storyteller_submit", CardID: stCard, Association: "тест"}); err != nil {
		t.Fatalf("storyteller_submit: %v", err)
	}
	sub := map[string]string{}
	played := []string{stCard}
	for _, p := range others {
		c := handOf(room, p)[0].ID
		sub[p] = c
		played = append(played, c)
		if err := room.HandleAction(p, ClientAction{Type: "player_submit", CardID: c}); err != nil {
			t.Fatalf("player_submit: %v", err)
		}
	}
	if room.Phase() != PhaseVoting {
		t.Fatalf("expected voting, got %s", room.Phase())
	}
	// others[0] guesses right, others[1] votes for others[0]'s card -> partial
	if err := room.HandleAction(others[0], ClientAction{Type: "vote", CardID: stCard}); err != nil {
		t.Fatal(err)
	}
	if err := room.HandleAction(others[1], ClientAction{Type: "vote", CardID: sub[others[0]]}); err != nil {
		t.Fatal(err)
	}
	if room.Phase() != PhaseReveal {
		t.Fatalf("expected reveal, got %s", room.Phase())
	}
	if err := room.HandleAction(players[0], ClientAction{Type: "next_round"}); err != nil {
		t.Fatalf("next_round: %v", err)
	}
	return played
}

func setupRoom(t *testing.T, deckSize, target int) (*Room, []string) {
	loader := makeTempDeck(t, deckSize)
	room := NewRoom("TEST"+fmt.Sprint(deckSize), loader)
	t.Cleanup(room.StopTimers)
	var players []string
	for i, n := range []string{"A", "B", "C"} {
		j, err := room.JoinPlayer(n, ValidColors[i])
		if err != nil {
			t.Fatal(err)
		}
		players = append(players, j.PlayerID)
	}
	room.mu.Lock()
	room.settings.TargetScore = target
	room.settings.DeckIDs = []string{"demo"}
	room.mu.Unlock()
	return room, players
}

func allHands(room *Room, players []string) []string {
	var out []string
	for _, p := range players {
		out = append(out, ids(handOf(room, p))...)
	}
	return out
}

func toSet(xs []string) map[string]bool {
	m := map[string]bool{}
	for _, x := range xs {
		m[x] = true
	}
	return m
}

// TestNoEarlyReturnWithinGame plays many rounds and checks that every card of
// the deck is dealt before any already-dealt card is dealt again, and that the
// discard pile is reshuffled only when the draw pile is empty.
//
// Cards still held in players' hands when the draw pile runs out have not been
// played yet, so they are not part of the reshuffled discard; they count as
// "dealt" for the new cycle from the start.
func TestNoEarlyReturnWithinGame(t *testing.T) {
	for _, deckSize := range []int{30, 31, 32, 100} {
		t.Run(fmt.Sprintf("deck%d", deckSize), func(t *testing.T) {
			testNoEarlyReturnWithinGame(t, deckSize)
		})
	}
}

func testNoEarlyReturnWithinGame(t *testing.T, deckSize int) {
	room, players := setupRoom(t, deckSize, 30)
	room.mu.Lock()
	room.settings.TargetScore = 100000 // keep the game going across several deck cycles
	room.mu.Unlock()

	if err := room.HandleAction(players[0], ClientAction{Type: "start_game"}); err != nil {
		t.Fatal(err)
	}

	everDealt := map[string]bool{}
	cycle := toSet(allHands(room, players)) // distinct cards dealt since the last reshuffle
	for c := range cycle {
		everDealt[c] = true
	}
	assertNoDuplicates(t, room, deckSize)

	reshuffles := 0
	for round := 1; round <= 150 && room.Phase() != PhaseGameOver; round++ {
		drawBefore, discBefore := snapshotPiles(room)
		played := playOneRound(t, room, players)
		if room.Phase() == PhaseGameOver {
			break
		}
		assertNoDuplicates(t, room, deckSize)
		drawAfter, _ := snapshotPiles(room)

		var drawn, heldOver []string
		if len(drawBefore) >= len(players) {
			// No reshuffle: the drawn cards are the top of the old draw pile.
			drawn = drawBefore[:len(players)]
			if fmt.Sprint(drawAfter) != fmt.Sprint(drawBefore[len(players):]) {
				t.Fatalf("round %d: draw pile order changed unexpectedly", round)
			}
		} else {
			// Reshuffle: the old draw pile remainder is dealt first, then the
			// reshuffled discard.
			reshuffles++
			pool := toSet(append(append([]string{}, discBefore...), played...))
			for _, c := range drawAfter {
				if !pool[c] {
					t.Fatalf("round %d: card %s appeared in reshuffled pile from nowhere", round, c)
				}
				delete(pool, c)
			}
			fromDiscard := map[string]bool{}
			for c := range pool {
				fromDiscard[c] = true
			}
			if len(fromDiscard)+len(drawBefore) != len(players) {
				t.Fatalf("round %d: expected %d drawn cards, reconstructed %d", round, len(players), len(fromDiscard)+len(drawBefore))
			}
			for _, c := range drawBefore {
				if cycle[c] {
					t.Fatalf("round %d: remaining draw pile card %s had already been dealt", round, c)
				}
				cycle[c] = true
			}
			if len(cycle) != deckSize {
				t.Fatalf("round %d: reshuffle happened before all deck cards were dealt (%d/%d)", round, len(cycle), deckSize)
			}
			// New cycle: cards still in hands (minus those played this round) carry over.
			playedSet := toSet(played)
			newCycle := map[string]bool{}
			for _, c := range allHands(room, players) {
				if !fromDiscard[c] && !playedSet[c] {
					newCycle[c] = true
					heldOver = append(heldOver, c)
				}
			}
			for c := range fromDiscard {
				if newCycle[c] {
					t.Fatalf("round %d: card %s drawn from reshuffle but still held in a hand", round, c)
				}
				newCycle[c] = true
				drawn = append(drawn, c)
			}
			cycle = newCycle
			for _, c := range drawBefore {
				everDealt[c] = true
			}
		}
		for _, c := range drawn {
			if len(drawBefore) >= len(players) && cycle[c] {
				t.Fatalf("round %d: card %s dealt again before the whole deck was played through", round, c)
			}
			cycle[c] = true
			everDealt[c] = true
		}
		_ = heldOver
	}
	if reshuffles < 2 {
		t.Fatalf("expected the deck to be cycled at least twice, got %d reshuffles", reshuffles)
	}
	if len(everDealt) != deckSize {
		t.Fatalf("only %d of %d cards were ever dealt", len(everDealt), deckSize)
	}
	t.Logf("deck of %d cycled %d times", deckSize, reshuffles)
}

func TestPlayAgainContinuesDrawPile(t *testing.T) {
	const deckSize = 40
	room, players := setupRoom(t, deckSize, 3)
	if err := room.HandleAction(players[0], ClientAction{Type: "start_game"}); err != nil {
		t.Fatal(err)
	}
	game1Dealt := toSet(allHands(room, players))
	for room.Phase() != PhaseGameOver {
		playOneRound(t, room, players)
		for _, c := range allHands(room, players) {
			game1Dealt[c] = true
		}
	}
	remaining, _ := snapshotPiles(room)
	if len(remaining) == 0 {
		t.Fatalf("test setup: expected unplayed cards left in draw pile")
	}
	for _, c := range remaining {
		if game1Dealt[c] {
			t.Fatalf("draw pile contains already dealt card %s", c)
		}
	}
	assertNoDuplicates(t, room, deckSize)

	if err := room.HandleAction(players[0], ClientAction{Type: "play_again"}); err != nil {
		t.Fatal(err)
	}
	if room.Phase() != PhaseLobby {
		t.Fatalf("expected lobby, got %s", room.Phase())
	}
	afterPA, disc := snapshotPiles(room)
	if fmt.Sprint(afterPA) != fmt.Sprint(remaining) {
		t.Fatalf("play_again changed draw pile: %v -> %v", remaining, afterPA)
	}
	if len(afterPA)+len(disc) != deckSize {
		t.Fatalf("cards lost on play_again: draw=%d discard=%d", len(afterPA), len(disc))
	}

	if err := room.HandleAction(players[0], ClientAction{Type: "start_game"}); err != nil {
		t.Fatal(err)
	}
	newHands := allHands(room, players)
	if len(newHands) != 18 {
		t.Fatalf("expected 18 dealt cards, got %d", len(newHands))
	}
	remSet := toSet(remaining)
	fromRemaining := 0
	for _, c := range newHands {
		if remSet[c] {
			fromRemaining++
		}
	}
	want := len(remaining)
	if want > 18 {
		want = 18
	}
	if fromRemaining != want {
		t.Fatalf("expected %d new-game cards from the previous remaining draw pile, got %d", want, fromRemaining)
	}
	if len(remaining) >= 18 {
		for _, c := range newHands {
			if game1Dealt[c] {
				t.Fatalf("card %s from previous game returned while unplayed cards remained", c)
			}
		}
	}
	assertNoDuplicates(t, room, deckSize)
	t.Logf("game 1 dealt %d distinct cards, %d remained in draw pile; new game dealt %d from remainder", len(game1Dealt), len(remaining), fromRemaining)
}

func TestDeckChangeResetsPiles(t *testing.T) {
	room, players := setupRoom(t, 40, 3)
	_ = room.HandleAction(players[0], ClientAction{Type: "start_game"})
	for room.Phase() != PhaseGameOver {
		playOneRound(t, room, players)
	}
	_ = room.HandleAction(players[0], ClientAction{Type: "play_again"})
	room.mu.Lock()
	room.loadedDeckKey = "other-deck"
	room.mu.Unlock()
	_ = room.HandleAction(players[0], ClientAction{Type: "start_game"})
	draw, disc := snapshotPiles(room)
	if len(draw) != 40-18 || len(disc) != 0 {
		t.Fatalf("expected fresh full shuffle, draw=%d discard=%d", len(draw), len(disc))
	}
}

func TestKickMidGameKeepsCards(t *testing.T) {
	room, players := setupRoom(t, 40, 30)
	j4, _ := room.JoinPlayer("D", "violet")
	players = append(players, j4.PlayerID)
	_ = room.HandleAction(players[0], ClientAction{Type: "start_game"})
	room.mu.Lock()
	room.findPlayerLocked(j4.PlayerID).Connected = false
	room.mu.Unlock()
	if err := room.HandleAction(players[0], ClientAction{Type: "kick_player", TargetPlayerID: j4.PlayerID}); err != nil {
		t.Fatal(err)
	}
	_, disc := snapshotPiles(room)
	if len(disc) != HandSize {
		t.Fatalf("expected kicked player's %d cards in discard, got %d", HandSize, len(disc))
	}
	assertNoDuplicates(t, room, 40)
}

func TestNewRoomHasNoDecksSelectedAndStartRejected(t *testing.T) {
	loader := makeTempDeck(t, 36)
	room := NewRoom("EMPTY1", loader)
	defer room.StopTimers()
	j1, _ := room.JoinPlayer("A", "coral")
	_, _ = room.JoinPlayer("B", "sky")
	_, _ = room.JoinPlayer("C", "gold")

	room.mu.Lock()
	n := len(room.settings.DeckIDs)
	room.mu.Unlock()
	if n != 0 {
		t.Fatalf("new room should have no decks selected, got %d", n)
	}
	err := room.HandleAction(j1.PlayerID, ClientAction{Type: "start_game"})
	if err == nil || err.Error() != "выберите хотя бы одну колоду" {
		t.Fatalf("start with zero decks: want clear error, got %v", err)
	}
	if room.Phase() != PhaseLobby {
		t.Fatalf("room should stay in lobby")
	}
	if err := room.HandleAction(j1.PlayerID, ClientAction{Type: "update_settings", DeckIDs: []string{"demo"}}); err != nil {
		t.Fatal(err)
	}
	if err := room.HandleAction(j1.PlayerID, ClientAction{Type: "start_game"}); err != nil {
		t.Fatal(err)
	}
}
