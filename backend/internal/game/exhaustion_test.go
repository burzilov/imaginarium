package game

import (
	"fmt"
	"testing"

	"imaginarium/internal/decks"
)

func mustAct(t *testing.T, room *Room, id string, act ClientAction) {
	t.Helper()
	if err := room.HandleAction(id, act); err != nil {
		t.Fatalf("%s: %v", act.Type, err)
	}
}

// playToReveal plays all phases of a round without advancing to the next one.
func playToReveal(t *testing.T, room *Room, players []string, auto bool) {
	t.Helper()
	expire := func() {
		room.mu.Lock()
		gen := room.timerGen
		room.mu.Unlock()
		room.onTimerExpired(gen)
	}
	st := room.StateFor("board", "").StorytellerID
	if auto {
		expire()
		expire()
		expire()
	} else {
		for _, id := range players {
			if id == st {
				h := handOf(room, id)
				if len(h) == 0 {
					t.Fatal("storyteller has no cards")
				}
				mustAct(t, room, id, ClientAction{Type: "storyteller_submit", CardID: h[0].ID, Association: "Космос"})
			}
		}
		for _, id := range players {
			if id != st {
				h := handOf(room, id)
				if len(h) == 0 {
					t.Fatalf("player %s has no cards", id)
				}
				mustAct(t, room, id, ClientAction{Type: "player_submit", CardID: h[0].ID})
			}
		}
		if room.Phase() != PhaseVoting {
			t.Fatalf("expected voting, got %s", room.Phase())
		}
		for _, id := range players {
			if id == st {
				continue
			}
			s := room.StateFor("player", id)
			for _, c := range s.TableCards {
				if !c.IsOwn {
					mustAct(t, room, id, ClientAction{Type: "vote", CardID: c.Card.ID})
					break
				}
			}
		}
	}
	if room.Phase() != PhaseReveal {
		t.Fatalf("expected reveal, got %s", room.Phase())
	}
}

func checkReplay(t *testing.T, room *Room, players []string, deckSize int) {
	t.Helper()
	mustAct(t, room, players[0], ClientAction{Type: "play_again"})
	if room.Phase() != PhaseLobby {
		t.Fatalf("expected lobby, got %s", room.Phase())
	}
	assertNoDuplicates(t, room, deckSize)
	draw, discard := snapshotPiles(room)
	if len(draw)+len(discard) != deckSize {
		t.Fatalf("play again collected %d cards, want %d", len(draw)+len(discard), deckSize)
	}
	for _, id := range players {
		if n := len(handOf(room, id)); n != 0 {
			t.Fatalf("lobby hand has %d cards", n)
		}
	}
	mustAct(t, room, players[0], ClientAction{Type: "start_game"})
	assertNoDuplicates(t, room, deckSize)
	for _, id := range players {
		if n := len(handOf(room, id)); n != HandSize {
			t.Fatalf("new game hand has %d cards, want %d", n, HandSize)
		}
	}
}

func TestDeckExhaustionAndGameOver(t *testing.T) {
	for _, size := range []int{18, 19, 20, 21, 22, 23, 100} {
		t.Run(fmt.Sprintf("deck%d", size), func(t *testing.T) {
			room, players := setupRoom(t, size, 0)
			mustAct(t, room, players[0], ClientAction{Type: "start_game"})
			total := size / len(players)
			wantHand := HandSize
			played := map[string]bool{}
			for round := 1; round <= total; round++ {
				if room.Phase() != PhaseStorytellerPick {
					t.Fatalf("round %d: unexpected phase %s", round, room.Phase())
				}
				board := room.StateFor("board", "")
				if len(board.MyHand) != 0 {
					t.Fatal("board received private hand")
				}
				for _, p := range board.Players {
					if p.HandCount != wantHand {
						t.Fatalf("round %d: handCount=%d, want %d", round, p.HandCount, wantHand)
					}
				}
				drawBefore, _ := snapshotPiles(room)
				playToReveal(t, room, players, round == total && size%2 == 0)
				for _, p := range room.StateFor("board", "").Players {
					if p.HandCount != wantHand-1 {
						t.Fatalf("round %d reveal: handCount=%d, want %d", round, p.HandCount, wantHand-1)
					}
				}
				for _, c := range room.StateFor("board", "").TableCards {
					if played[c.Card.ID] {
						t.Fatalf("card %s played twice", c.Card.ID)
					}
					played[c.Card.ID] = true
				}
				assertNoDuplicates(t, room, size)
				mustAct(t, room, players[0], ClientAction{Type: "next_round"})
				assertNoDuplicates(t, room, size)

				drawAfter, _ := snapshotPiles(room)
				if round == total {
					if room.Phase() != PhaseGameOver {
						t.Fatalf("expected game over after %d rounds, got %s", total, room.Phase())
					}
					if fmt.Sprint(drawAfter) != fmt.Sprint(drawBefore) {
						t.Fatal("draw pile changed after final round")
					}
					break
				}
				if room.Phase() != PhaseStorytellerPick {
					t.Fatalf("round %d ended prematurely: %s", round, room.Phase())
				}
				if len(drawBefore) >= len(players) {
					if fmt.Sprint(drawAfter) != fmt.Sprint(drawBefore[len(players):]) {
						t.Fatalf("round %d: expected each player to draw", round)
					}
				} else {
					if fmt.Sprint(drawAfter) != fmt.Sprint(drawBefore) {
						t.Fatalf("round %d: insufficient draw pile changed or reshuffled", round)
					}
					wantHand--
				}
			}
			if len(played) != total*len(players) {
				t.Fatalf("played %d cards, want %d", len(played), total*len(players))
			}
			fin := room.StateFor("board", "")
			if len(fin.WinnerIDs) == 0 {
				t.Fatal("expected a winner")
			}
			for _, id := range players {
				if n := len(handOf(room, id)); n != 0 {
					t.Fatalf("final hand has %d cards", n)
				}
			}
			if fin.DrawPileRemaining != size%len(players) {
				t.Fatalf("final draw pile has %d cards, want %d", fin.DrawPileRemaining, size%len(players))
			}
			checkReplay(t, room, players, size)
		})
	}
}

func TestDeckExhaustionLastCardTimer(t *testing.T) {
	room, players := setupRoom(t, 20, 0)
	mustAct(t, room, players[0], ClientAction{Type: "start_game"})
	for round := 1; round <= 5; round++ {
		playOneRound(t, room, players)
	}
	for _, id := range players {
		if n := len(handOf(room, id)); n != 1 {
			t.Fatalf("expected last card, got %d", n)
		}
	}
	playToReveal(t, room, players, true)
	mustAct(t, room, players[0], ClientAction{Type: "next_round"})
	if room.Phase() != PhaseGameOver {
		t.Fatalf("expected game over, got %s", room.Phase())
	}
	checkReplay(t, room, players, 20)
}

func TestDeckExhaustionKickMidGame(t *testing.T) {
	for _, phase := range []Phase{PhaseStorytellerPick, PhasePlayersPick, PhaseVoting, PhaseReveal} {
		for _, kickStoryteller := range []bool{false, true} {
			for _, final := range []bool{false, true} {
				name := fmt.Sprintf("%s/storyteller=%v/final=%v", phase, kickStoryteller, final)
				t.Run(name, func(t *testing.T) {
					const size = 32 // 4 players: 24 dealt, 8 in draw pile
					room, players := setupRoom(t, size+3, 0)
					d, err := room.JoinPlayer("D", "violet")
					if err != nil {
						t.Fatal(err)
					}
					players = append(players, d.PlayerID)
					mustAct(t, room, players[0], ClientAction{Type: "start_game"})

					// Leave a remainder too small for four players, but play
					// through the hands until the desired round.
					room.mu.Lock()
					room.discardPile = append(room.discardPile, room.drawPile[2:]...)
					room.drawPile = room.drawPile[:2]
					room.mu.Unlock()

					rounds := 3
					if final {
						rounds = HandSize - 1
					}
					for i := 0; i < rounds; i++ {
						playToReveal(t, room, players, false)
						mustAct(t, room, players[0], ClientAction{Type: "next_round"})
					}
					st := room.StateFor("board", "").StorytellerID
					target := st
					if !kickStoryteller {
						target = players[3]
						if target == st {
							target = players[2]
						}
					}
					before := len(handOf(room, players[0]))

					if phase == PhaseReveal {
						playToReveal(t, room, players, false)
					} else if phase == PhasePlayersPick || phase == PhaseVoting {
						mustAct(t, room, st, ClientAction{Type: "storyteller_submit", CardID: handOf(room, st)[0].ID, Association: "тест"})
						for _, id := range players {
							if id == st {
								continue
							}
							if phase == PhasePlayersPick && (id == players[0] || id == target) {
								continue
							}
							mustAct(t, room, id, ClientAction{Type: "player_submit", CardID: handOf(room, id)[0].ID})
						}
					}
					if room.Phase() != phase {
						t.Fatalf("setup phase %s, want %s", room.Phase(), phase)
					}

					host := players[0]
					if target == host {
						// Rotate host so the storyteller can be kicked.
						host = players[1]
					}
					room.mu.Lock()
					room.findPlayerLocked(target).Connected = false
					for _, pl := range room.players {
						pl.IsHost = pl.ID == host
					}
					room.mu.Unlock()
					mustAct(t, room, host, ClientAction{Type: "kick_player", TargetPlayerID: target})

					var remaining []string
					remaining = append(remaining, host)
					for _, id := range players {
						if id != target && id != host {
							remaining = append(remaining, id)
						}
					}
					assertNoDuplicates(t, room, size+3)

					if kickStoryteller && phase != PhaseReveal {
						if room.Phase() != PhaseStorytellerPick {
							t.Fatalf("expected restarted round, got %s", room.Phase())
						}
						for _, id := range remaining {
							if n := len(handOf(room, id)); n != before {
								t.Fatalf("restarted round: hand has %d cards, want %d", n, before)
							}
						}
					}
					if phase == PhaseReveal && room.Phase() != PhaseReveal {
						t.Fatalf("reveal lost after kick: %s", room.Phase())
					}

					for guard := 0; room.Phase() != PhaseGameOver; guard++ {
						if guard > 20 {
							t.Fatal("game did not finish")
						}
						switch room.Phase() {
						case PhaseStorytellerPick:
							playToReveal(t, room, remaining, true)
						case PhasePlayersPick:
							room.mu.Lock()
							gen := room.timerGen
							room.mu.Unlock()
							room.onTimerExpired(gen)
						case PhaseVoting:
							room.mu.Lock()
							gen := room.timerGen
							room.mu.Unlock()
							room.onTimerExpired(gen)
						case PhaseReveal:
							empty := false
							for _, id := range remaining {
								if len(handOf(room, id)) == 0 {
									empty = true
								}
							}
							mustAct(t, room, host, ClientAction{Type: "next_round"})
							if empty && room.Phase() != PhaseGameOver {
								t.Fatalf("expected game over with empty hands, got %s", room.Phase())
							}
						}
						assertNoDuplicates(t, room, size+3)
					}
					for _, id := range remaining {
						if n := len(handOf(room, id)); n != 0 {
							t.Fatalf("game ended with %d cards in hand", n)
						}
					}
					checkReplay(t, room, remaining, size+3)
				})
			}
		}
	}
}

func TestDeckExhaustionEmptyHandFinishes(t *testing.T) {
	room, players := setupRoom(t, 40, 0)
	mustAct(t, room, players[0], ClientAction{Type: "start_game"})
	playToReveal(t, room, players, false)
	room.mu.Lock()
	pl := room.findPlayerLocked(players[1])
	room.discardPile = append(room.discardPile, pl.Hand...)
	pl.Hand = []decks.Card{}
	room.mu.Unlock()
	mustAct(t, room, players[0], ClientAction{Type: "next_round"})
	if room.Phase() != PhaseGameOver {
		t.Fatalf("expected game over, got %s", room.Phase())
	}
	checkReplay(t, room, players, 40)
}
