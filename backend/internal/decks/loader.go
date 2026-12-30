package decks

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type Card struct {
	ID     string `json:"id"`
	DeckID string `json:"deckId"`
	Thumb  string `json:"thumb"`
	Full   string `json:"full"`
	Title  string `json:"title,omitempty"`
	Author string `json:"author,omitempty"`
	Year   string `json:"year,omitempty"`
}

type Deck struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Cover       string `json:"cover"`
	CardCount   int    `json:"cardCount"`
	Cards       []Card `json:"-"`
}

type rawDeckJSON struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Cover       string `json:"cover"`
	Cards       []struct {
		ID     string `json:"id"`
		Thumb  string `json:"thumb"`
		Full   string `json:"full"`
		Title  string `json:"title"`
		Author string `json:"author"`
		Year   string `json:"year"`
	} `json:"cards"`
}

type Loader struct {
	dir string
}

func NewLoader(dir string) *Loader {
	return &Loader{dir: dir}
}

func (l *Loader) Dir() string {
	return l.dir
}

func normalizeAssetURL(deckID, rel string) string {
	rel = strings.TrimSpace(rel)
	if rel == "" {
		return ""
	}
	if strings.HasPrefix(rel, "/decks/") || strings.HasPrefix(rel, "http://") || strings.HasPrefix(rel, "https://") {
		return rel
	}
	rel = strings.TrimPrefix(rel, "./")
	rel = strings.TrimPrefix(rel, "/")
	return "/decks/" + deckID + "/" + rel
}

// List scans the decks directory dynamically and returns all valid decks sorted by ID.
func (l *Loader) List() ([]Deck, error) {
	entries, err := os.ReadDir(l.dir)
	if err != nil {
		if os.IsNotExist(err) {
			return []Deck{}, nil
		}
		return nil, fmt.Errorf("read decks dir: %w", err)
	}

	var result []Deck
	for _, entry := range entries {
		if !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		deckDir := filepath.Join(l.dir, entry.Name())
		manifestPath := filepath.Join(deckDir, "deck.json")
		data, err := os.ReadFile(manifestPath)
		if err != nil {
			continue
		}
		var raw rawDeckJSON
		if err := json.Unmarshal(data, &raw); err != nil {
			continue
		}
		deckID := strings.TrimSpace(raw.ID)
		if deckID == "" {
			deckID = entry.Name()
		}
		// Ensure deck folder matches safe ID
		folderName := entry.Name()
		cards := make([]Card, 0, len(raw.Cards))
		for i, rc := range raw.Cards {
			if rc.Thumb == "" || rc.Full == "" {
				continue
			}
			cid := strings.TrimSpace(rc.ID)
			if cid == "" {
				cid = fmt.Sprintf("%s-%03d", deckID, i+1)
			}
			cards = append(cards, Card{
				ID:     cid,
				DeckID: deckID,
				Thumb:  normalizeAssetURL(folderName, rc.Thumb),
				Full:   normalizeAssetURL(folderName, rc.Full),
				Title:  rc.Title,
				Author: rc.Author,
				Year:   rc.Year,
			})
		}
		if len(cards) == 0 {
			continue
		}
		cover := normalizeAssetURL(folderName, raw.Cover)
		if cover == "" {
			cover = cards[0].Thumb
		}
		name := strings.TrimSpace(raw.Name)
		if name == "" {
			name = deckID
		}
		result = append(result, Deck{
			ID:          deckID,
			Name:        name,
			Description: raw.Description,
			Cover:       cover,
			CardCount:   len(cards),
			Cards:       cards,
		})
	}

	sort.Slice(result, func(i, j int) bool {
		return result[i].ID < result[j].ID
	})
	return result, nil
}

// CollectCards returns all cards from the requested deck IDs (deduplicated by card ID).
func (l *Loader) CollectCards(deckIDs []string) ([]Card, error) {
	all, err := l.List()
	if err != nil {
		return nil, err
	}
	want := make(map[string]bool, len(deckIDs))
	for _, id := range deckIDs {
		want[id] = true
	}
	seen := make(map[string]bool)
	var cards []Card
	for _, d := range all {
		if !want[d.ID] {
			continue
		}
		for _, c := range d.Cards {
			if seen[c.ID] {
				continue
			}
			seen[c.ID] = true
			cards = append(cards, c)
		}
	}
	return cards, nil
}
