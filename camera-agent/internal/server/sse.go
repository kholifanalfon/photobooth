package server

import (
	"encoding/json"
	"fmt"
	"log"
	"sync"
)

// SSEHub fans out Server-Sent Events to connected HTTP clients without blocking.
type SSEHub struct {
	mu      sync.Mutex
	clients map[chan string]struct{}
}

// NewSSEHub creates an empty SSEHub.
func NewSSEHub() *SSEHub {
	return &SSEHub{clients: make(map[chan string]struct{})}
}

// Add registers a new client channel with a bounded buffer of 16 messages.
func (h *SSEHub) Add() chan string {
	ch := make(chan string, 16)
	h.mu.Lock()
	h.clients[ch] = struct{}{}
	h.mu.Unlock()
	return ch
}

// Remove unregisters and closes a client channel.
func (h *SSEHub) Remove(ch chan string) {
	h.mu.Lock()
	if _, ok := h.clients[ch]; ok {
		delete(h.clients, ch)
		close(ch)
	}
	h.mu.Unlock()
}

// Broadcast serializes payload and sends it non-blockingly to every client.
func (h *SSEHub) Broadcast(eventName string, payload any) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return
	}
	msg := fmt.Sprintf("event: %s\ndata: %s\n\n", eventName, string(raw))
	h.mu.Lock()
	count := len(h.clients)
	for ch := range h.clients {
		select {
		case ch <- msg:
		default:
		}
	}
	h.mu.Unlock()
	if eventName != "ping" {
		log.Printf("[sse] broadcast %s -> %d client(s)", eventName, count)
	}
}
