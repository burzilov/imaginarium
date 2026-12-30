package game

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func TestNewClassicScoring(t *testing.T) {
	tests := []struct {
		name    string
		outcome string
		votes   map[string]string
		deltas  []int
		reasons [][]string
	}{
		{
			name:    "all guessed",
			outcome: "all",
			votes:   map[string]string{"p2": "c1", "p3": "c1", "p4": "c1", "p5": "c1"},
			deltas:  []int{0, 3, 3, 3, 3},
			reasons: [][]string{{"Все угадали (0)"}, {"Все угадали (+3)"}, {"Все угадали (+3)"}, {"Все угадали (+3)"}, {"Все угадали (+3)"}},
		},
		{
			name:    "nobody guessed",
			outcome: "none",
			votes:   map[string]string{"p2": "c3", "p3": "c2", "p4": "c3", "p5": "c3"},
			deltas:  []int{0, 1, 3, 0, 0},
			reasons: [][]string{{"Никто не угадал (0)"}, {"Голоса за вашу карту (+1)"}, {"Голоса за вашу карту (+3)"}, {"Без изменений (0)"}, {"Без изменений (0)"}},
		},
		{
			name:    "partial",
			outcome: "partial",
			votes:   map[string]string{"p2": "c1", "p3": "c1", "p4": "c5", "p5": "c2"},
			deltas:  []int{5, 4, 3, 0, 1},
			reasons: [][]string{
				{"Удачная ассоциация (+3)", "Угадавшие (+2)"},
				{"Угадал карту ведущего (+3)", "Голоса за вашу карту (+1)"},
				{"Угадал карту ведущего (+3)"},
				{"Без изменений (0)"},
				{"Голоса за вашу карту (+1)"},
			},
		},
		{
			name:    "invalid and self votes ignored",
			outcome: "partial",
			votes:   map[string]string{"p1": "c1", "p2": "c1", "p3": "c3", "p4": "unknown", "p5": "c2"},
			deltas:  []int{4, 4, 0, 0, 0},
			reasons: [][]string{
				{"Удачная ассоциация (+3)", "Угадавшие (+1)"},
				{"Угадал карту ведущего (+3)", "Голоса за вашу карту (+1)"},
				{"Без изменений (0)"},
				{"Без изменений (0)"},
				{"Без изменений (0)"},
			},
		},
	}
	for _, initial := range []int{0, 29, 35, 65} {
		for _, tc := range tests {
			t.Run(fmt.Sprintf("%s/start%d", tc.name, initial), func(t *testing.T) {
				var players []*Player
				owners := map[string]string{}
				for i := 1; i <= 5; i++ {
					id := fmt.Sprintf("p%d", i)
					players = append(players, &Player{ID: id, Score: initial})
					owners[fmt.Sprintf("c%d", i)] = id
				}
				res := ComputeRoundScores(ScoringInput{StorytellerID: "p1", ActivePlayers: players, CardOwner: owners, Votes: tc.votes})
				if res.Outcome != tc.outcome {
					t.Fatalf("outcome = %s, want %s", res.Outcome, tc.outcome)
				}
				if len(res.ScoreChanges) != len(players) {
					t.Fatalf("got %d changes", len(res.ScoreChanges))
				}
				for i, ch := range res.ScoreChanges {
					if ch.Delta < 0 || ch.Delta != tc.deltas[i] || ch.NewScore != initial+tc.deltas[i] || ch.PrevScore != initial {
						t.Errorf("p%d: unexpected change %+v, want delta %d", i+1, ch, tc.deltas[i])
					}
					if !reflect.DeepEqual(ch.Reasons, tc.reasons[i]) {
						t.Errorf("p%d: reasons %v, want %v", i+1, ch.Reasons, tc.reasons[i])
					}
					if players[i].Score != initial {
						t.Errorf("scoring mutated player %d", i+1)
					}
				}
			})
		}
	}
}

func TestLegacyRulesPresetIgnoredAndGameBeyondTrack(t *testing.T) {
	for _, target := range []int{0, 20, 30} {
		for _, preset := range []string{jsonQuote("classic"), jsonQuote("dixit"), jsonQuote("unknown"), "null"} {
			t.Run(fmt.Sprintf("target%d/%s", target, preset), func(t *testing.T) {
				room, players := setupRoom(t, 200, target)
				var act ClientAction
				payload := fmt.Sprintf(`{"type":"update_settings","rulesPreset":%s,"turnTimerSec":60}`, preset)
				if err := json.Unmarshal([]byte(payload), &act); err != nil {
					t.Fatalf("legacy action rejected: %v", err)
				}
				if err := room.HandleAction(players[0], act); err != nil {
					t.Fatalf("legacy preset rejected: %v", err)
				}
				state := room.StateFor("player", players[0])
				if state.Settings.TurnTimerSec != 60 {
					t.Fatalf("other settings were not applied: %+v", state.Settings)
				}
				b, _ := json.Marshal(state.Settings)
				if strings.Contains(string(b), "rulesPreset") {
					t.Fatalf("settings still expose rules preset: %s", b)
				}
				if err := room.HandleAction(players[0], ClientAction{Type: "start_game"}); err != nil {
					t.Fatal(err)
				}

				maxScore := 0
				rounds := 0
				for room.Phase() != PhaseGameOver {
					if target == 0 && maxScore > 62 {
						break
					}
					rounds++
					if rounds > 100 {
						t.Fatal("game did not finish")
					}
					before := map[string]int{}
					for _, p := range room.StateFor("board", "").Players {
						before[p.ID] = p.Score
					}
					st := room.StateFor("board", "").StorytellerID
					playOneRound(t, room, players)
					maxScore = 0
					for _, p := range room.StateFor("board", "").Players {
						want := 0
						if p.ID == st {
							want = 4 // 3 + one correct guesser
						}
						if d := p.Score - before[p.ID]; d < 0 || (p.ID == st && d != want) {
							t.Fatalf("round %d: unexpected score change for %s: %d -> %d", rounds, p.ID, before[p.ID], p.Score)
						}
						if p.Score > maxScore {
							maxScore = p.Score
						}
					}
					if target > 0 && (room.Phase() == PhaseGameOver) != (maxScore >= target) {
						t.Fatalf("round %d: phase %s with real max score %d, target %d", rounds, room.Phase(), maxScore, target)
					}
				}
				if target == 0 {
					if room.Phase() == PhaseGameOver || maxScore <= 62 {
						t.Fatalf("unlimited game ended early or scores stopped: phase %s, max %d", room.Phase(), maxScore)
					}
				} else {
					final := room.StateFor("board", "")
					if len(final.WinnerIDs) == 0 {
						t.Fatal("no winner")
					}
					for _, p := range final.Players {
						for _, w := range final.WinnerIDs {
							if p.ID == w && p.Score != maxScore {
								t.Fatalf("winner does not have the highest real score")
							}
						}
					}
				}
				if preset == jsonQuote("classic") {
					var scores []int
					for _, p := range room.StateFor("board", "").Players {
						scores = append(scores, p.Score)
					}
					t.Logf("target %d: %d rounds, final scores %v", target, rounds, scores)
				}
			})
		}
	}
}

func jsonQuote(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}
