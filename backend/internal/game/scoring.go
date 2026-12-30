package game

import "fmt"

type ScoringInput struct {
	StorytellerID string
	// ActivePlayers in round order (must include StorytellerID).
	ActivePlayers []*Player
	// CardOwner maps cardID -> ownerPlayerID for all cards on the table.
	CardOwner map[string]string
	// Votes maps voterPlayerID -> votedCardID (only non-storytellers).
	Votes map[string]string
}

type ScoringResult struct {
	Outcome      string // "all", "none", "partial"
	ScoreChanges []ScoreChange
}

// ComputeRoundScores calculates «Новая классика» scores without mutating players.
// Scores only increase; no outcome moves a player backwards.
func ComputeRoundScores(in ScoringInput) ScoringResult {
	var storytellerCardID string
	for cid, oid := range in.CardOwner {
		if oid == in.StorytellerID {
			storytellerCardID = cid
			break
		}
	}

	nonStorytellerCount := 0
	for _, p := range in.ActivePlayers {
		if p.ID != in.StorytellerID {
			nonStorytellerCount++
		}
	}

	correctVoters := make(map[string]bool)
	votesOnPlayerCard := make(map[string]int)

	for voterID, cardID := range in.Votes {
		if voterID == in.StorytellerID {
			continue
		}
		if cardID == storytellerCardID {
			correctVoters[voterID] = true
		} else if ownerID, ok := in.CardOwner[cardID]; ok && ownerID != in.StorytellerID && ownerID != voterID {
			votesOnPlayerCard[ownerID]++
		}
	}

	correctCount := len(correctVoters)
	outcome := "partial"
	if nonStorytellerCount > 0 && correctCount == nonStorytellerCount {
		outcome = "all"
	} else if correctCount == 0 {
		outcome = "none"
	}

	changes := make([]ScoreChange, 0, len(in.ActivePlayers))
	for _, p := range in.ActivePlayers {
		prev := p.Score
		rawDelta := 0
		var reasons []string

		if p.ID == in.StorytellerID {
			switch outcome {
			case "all":
				reasons = append(reasons, "Все угадали (0)")
			case "none":
				reasons = append(reasons, "Никто не угадал (0)")
			default:
				rawDelta += 3 + correctCount
				reasons = append(reasons, "Удачная ассоциация (+3)", fmt.Sprintf("Угадавшие (+%d)", correctCount))
			}
		} else {
			switch outcome {
			case "all":
				rawDelta += 3
				reasons = append(reasons, "Все угадали (+3)")
			case "none":
				// Only votes on the player's own card count.
			default:
				if correctVoters[p.ID] {
					rawDelta += 3
					reasons = append(reasons, "Угадал карту ведущего (+3)")
				}
			}
			if outcome != "all" {
				if decoys := votesOnPlayerCard[p.ID]; decoys > 0 {
					rawDelta += decoys
					reasons = append(reasons, fmt.Sprintf("Голоса за вашу карту (+%d)", decoys))
				}
			}
		}

		newScore := prev + rawDelta
		if len(reasons) == 0 {
			reasons = append(reasons, "Без изменений (0)")
		}

		changes = append(changes, ScoreChange{
			PlayerID:    p.ID,
			PlayerName:  p.Name,
			PlayerColor: p.Color,
			PrevScore:   prev,
			NewScore:    newScore,
			Delta:       newScore - prev,
			Reasons:     reasons,
		})
	}

	return ScoringResult{
		Outcome:      outcome,
		ScoreChanges: changes,
	}
}
