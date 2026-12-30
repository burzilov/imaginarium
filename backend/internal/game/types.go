package game

import (
	"time"

	"imaginarium/internal/decks"
)

type Phase string

const (
	PhaseLobby           Phase = "lobby"
	PhaseStorytellerPick Phase = "storyteller_pick"
	PhasePlayersPick     Phase = "players_pick"
	PhaseVoting          Phase = "voting"
	PhaseReveal          Phase = "reveal"
	PhaseGameOver        Phase = "game_over"
)

const (
	MinPlayers = 3
	MaxPlayers = 8
	HandSize   = 6
)

var ValidColors = []string{
	"coral",
	"gold",
	"emerald",
	"sky",
	"violet",
	"rose",
	"teal",
	"amber",
}

type Settings struct {
	DeckIDs      []string `json:"deckIds"`
	TurnTimerSec int      `json:"turnTimerSec"` // 0 = off, 60, 90
	TargetScore  int      `json:"targetScore"`  // 30, 20, or 0 = until deck exhausted
}

type Player struct {
	ID          string       `json:"id"`
	Name        string       `json:"name"`
	Color       string       `json:"color"`
	Score       int          `json:"score"`
	Connected   bool         `json:"connected"`
	IsHost      bool         `json:"isHost"`
	IsSpectator bool         `json:"isSpectator"`
	Token       string       `json:"-"`
	Hand        []decks.Card `json:"-"`
}

type TableCard struct {
	Card          decks.Card `json:"card"`
	Index         int        `json:"index"` // 1-based display number
	OwnerID       string     `json:"ownerId,omitempty"`
	OwnerName     string     `json:"ownerName,omitempty"`
	OwnerColor    string     `json:"ownerColor,omitempty"`
	IsStoryteller bool       `json:"isStoryteller,omitempty"`
	IsOwn         bool       `json:"isOwn,omitempty"`
	VoterIDs      []string   `json:"voterIds,omitempty"`
}

type ScoreChange struct {
	PlayerID    string   `json:"playerId"`
	PlayerName  string   `json:"playerName"`
	PlayerColor string   `json:"playerColor"`
	PrevScore   int      `json:"prevScore"`
	NewScore    int      `json:"newScore"`
	Delta       int      `json:"delta"`
	Reasons     []string `json:"reasons"`
}

type RoundSummary struct {
	RoundNumber     int           `json:"roundNumber"`
	StorytellerID   string        `json:"storytellerId"`
	Association     string        `json:"association"`
	Outcome         string        `json:"outcome"` // "all", "none", "partial"
	StorytellerCard string        `json:"storytellerCardId"`
	ScoreChanges    []ScoreChange `json:"scoreChanges"`
}

type PlayerPublicView struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Color       string `json:"color"`
	Score       int    `json:"score"`
	Connected   bool   `json:"connected"`
	IsHost      bool   `json:"isHost"`
	IsSpectator bool   `json:"isSpectator"`
	Ready       bool   `json:"ready"`
	HandCount   int    `json:"handCount"` // number only; card identities remain private
}

// ClientState is the sanitized per-recipient snapshot pushed over WebSocket.
type ClientState struct {
	RoomCode          string             `json:"roomCode"`
	Phase             Phase              `json:"phase"`
	Settings          Settings           `json:"settings"`
	Players           []PlayerPublicView `json:"players"`
	SpectatorCount    int                `json:"spectatorCount"`
	BoardCount        int                `json:"boardCount"`
	RoundNumber       int                `json:"roundNumber"`
	StorytellerID     string             `json:"storytellerId"`
	Association       string             `json:"association"`
	TableCards        []TableCard        `json:"tableCards"`
	LastReveal        *RoundSummary      `json:"lastReveal,omitempty"`
	WinnerIDs         []string           `json:"winnerIds,omitempty"`
	DrawPileRemaining int                `json:"drawPileRemaining"`
	PhaseDeadlineUnix int64              `json:"phaseDeadlineUnix"` // 0 if no timer
	ServerTimeUnix    int64              `json:"serverTimeUnix"`
	// Recipient-specific fields (empty for board / spectators)
	ViewerRole        string       `json:"viewerRole"` // "player", "spectator", "board"
	MeID              string       `json:"meId,omitempty"`
	MyHand            []decks.Card `json:"myHand,omitempty"`
	MySubmittedCardID string       `json:"mySubmittedCardId,omitempty"`
	MyVotedCardID     string       `json:"myVotedCardId,omitempty"`
}

type WSMessage struct {
	Type    string      `json:"type"`
	Payload interface{} `json:"payload,omitempty"`
	Error   string      `json:"error,omitempty"`
}

type ClientAction struct {
	Type           string   `json:"type"`
	DeckIDs        []string `json:"deckIds,omitempty"`
	TurnTimerSec   *int     `json:"turnTimerSec,omitempty"`
	TargetScore    *int     `json:"targetScore,omitempty"`
	CardID         string   `json:"cardId,omitempty"`
	Association    string   `json:"association,omitempty"`
	TargetPlayerID string   `json:"targetPlayerId,omitempty"`
	Color          string   `json:"color,omitempty"`
}

type internalSubmission struct {
	PlayerID string
	Card     decks.Card
}

type nowFunc func() time.Time
