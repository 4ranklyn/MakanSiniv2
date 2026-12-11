package middleware

import (
	"encoding/json"
	"math"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

type tokenBucket struct {
	tokens     float64
	lastRefill time.Time
	lastSeen   time.Time
}

// RateLimiter enforces per-IP and per-user token-bucket rate limits.
type RateLimiter struct {
	mu           sync.Mutex
	buckets      map[string]*tokenBucket
	ratePerSec   float64
	burst        float64
	staleAfter   time.Duration
	lastCleanup  time.Time
	nowFunc      func() time.Time
}

// NewRateLimiter creates a token-bucket RateLimiter with the given refill rate
// (requests per second) and maximum burst capacity.
func NewRateLimiter(ratePerSec float64, burst int) *RateLimiter {
	if ratePerSec <= 0 {
		ratePerSec = 1
	}
	if burst <= 0 {
		burst = 1
	}
	now := time.Now()
	return &RateLimiter{
		buckets:     make(map[string]*tokenBucket),
		ratePerSec:  ratePerSec,
		burst:       float64(burst),
		staleAfter:  15 * time.Minute,
		lastCleanup: now,
		nowFunc:     time.Now,
	}
}

// Allow checks both the IP bucket and (when non-empty) the user bucket.
// If denied, it returns allowed=false and retryAfterSeconds (>= 1).
func (rl *RateLimiter) Allow(ip, userID string) (bool, int) {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := rl.nowFunc()
	if now.Sub(rl.lastCleanup) > 5*time.Minute {
		rl.cleanupLocked(now)
		rl.lastCleanup = now
	}

	keys := make([]string, 0, 2)
	if ip != "" {
		keys = append(keys, "ip:"+ip)
	}
	if userID != "" {
		keys = append(keys, "user:"+userID)
	}
	if len(keys) == 0 {
		return true, 0
	}

	// Refill and check all applicable buckets before consuming tokens so a denial
	// on the second bucket does not unfairly penalize the first bucket.
	buckets := make([]*tokenBucket, len(keys))
	var maxRetrySec int
	for i, key := range keys {
		b := rl.getAndRefillLocked(key, now)
		buckets[i] = b
		if b.tokens < 1.0 {
			deficit := 1.0 - b.tokens
			waitSec := int(math.Ceil(deficit / rl.ratePerSec))
			if waitSec < 1 {
				waitSec = 1
			}
			if waitSec > maxRetrySec {
				maxRetrySec = waitSec
			}
		}
	}

	if maxRetrySec > 0 {
		return false, maxRetrySec
	}

	for _, b := range buckets {
		b.tokens -= 1.0
		b.lastSeen = now
	}
	return true, 0
}

func (rl *RateLimiter) getAndRefillLocked(key string, now time.Time) *tokenBucket {
	b, exists := rl.buckets[key]
	if !exists {
		b = &tokenBucket{
			tokens:     rl.burst,
			lastRefill: now,
			lastSeen:   now,
		}
		rl.buckets[key] = b
		return b
	}

	elapsed := now.Sub(b.lastRefill).Seconds()
	if elapsed > 0 {
		b.tokens = math.Min(rl.burst, b.tokens+elapsed*rl.ratePerSec)
		b.lastRefill = now
	}
	b.lastSeen = now
	return b
}

func (rl *RateLimiter) cleanupLocked(now time.Time) {
	for key, b := range rl.buckets {
		if now.Sub(b.lastSeen) > rl.staleAfter {
			delete(rl.buckets, key)
		}
	}
}

// ClientIP extracts the caller IP address from proxy headers or RemoteAddr.
func ClientIP(r *http.Request) string {
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		parts := strings.Split(xff, ",")
		if first := strings.TrimSpace(parts[0]); first != "" {
			return first
		}
	}
	if xri := strings.TrimSpace(r.Header.Get("X-Real-IP")); xri != "" {
		return xri
	}
	host, _, err := net.SplitHostPort(strings.TrimSpace(r.RemoteAddr))
	if err == nil && host != "" {
		return host
	}
	return strings.TrimSpace(r.RemoteAddr)
}

func writeRateLimited(w http.ResponseWriter, retryAfterSec int) {
	w.Header().Set("Retry-After", strconv.Itoa(retryAfterSec))
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusTooManyRequests)
	_ = json.NewEncoder(w).Encode(map[string]string{
		"error": "Too many requests. Please try again later.",
	})
}

// RateLimitMiddleware enforces per-IP and per-user token-bucket rate limits.
func RateLimitMiddleware(limiter *RateLimiter) func(http.HandlerFunc) http.HandlerFunc {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodOptions {
				next(w, r)
				return
			}

			ip := ClientIP(r)
			userID, _ := r.Context().Value(UserIDContextKey).(string)

			if allowed, retryAfter := limiter.Allow(ip, userID); !allowed {
				writeRateLimited(w, retryAfter)
				return
			}

			next(w, r)
		}
	}
}

// WriteRateLimitMiddleware enforces rate limits on state-changing HTTP methods only.
func WriteRateLimitMiddleware(limiter *RateLimiter) func(http.HandlerFunc) http.HandlerFunc {
	limited := RateLimitMiddleware(limiter)
	return func(next http.HandlerFunc) http.HandlerFunc {
		wrapped := limited(next)
		return func(w http.ResponseWriter, r *http.Request) {
			switch r.Method {
			case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
				wrapped(w, r)
				return
			default:
				next(w, r)
			}
		}
	}
}
