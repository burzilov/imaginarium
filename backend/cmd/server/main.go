package main

import (
	"context"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"imaginarium/internal/decks"
	"imaginarium/internal/game"
	"imaginarium/internal/server"
)

func main() {
	addr := flag.String("addr", ":8080", "HTTP listen address")
	webDir := flag.String("web-dir", "../frontend/dist", "Path to built frontend static directory")
	decksDir := flag.String("decks-dir", "../decks", "Path to decks directory")
	roomTTL := flag.Duration("room-ttl", 4*time.Hour, "Idle room expiration TTL")
	flag.Parse()

	loader := decks.NewLoader(*decksDir)
	if list, err := loader.List(); err == nil {
		log.Printf("Loaded %d deck(s) from %s", len(list), *decksDir)
	} else {
		log.Printf("Warning: could not scan decks dir %s: %v", *decksDir, err)
	}

	hub := game.NewHub(loader, *roomTTL)
	defer hub.Close()

	srv := server.New(hub, loader, *webDir, *decksDir)
	httpSrv := &http.Server{
		Addr:              *addr,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("Imaginarium server listening on %s (web=%s, decks=%s)", *addr, *webDir, *decksDir)
		errCh <- httpSrv.ListenAndServe()
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	select {
	case err := <-errCh:
		if err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	case sig := <-sigCh:
		log.Printf("Received %v, shutting down...", sig)
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = httpSrv.Shutdown(ctx)
	}
}
