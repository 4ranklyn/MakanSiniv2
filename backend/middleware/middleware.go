package middleware

import (
	"backend/config"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
)

// ContextKey represents a type for keys in context.
type ContextKey string

const UserIDContextKey ContextKey = "userID"

// DefaultSessionTTL is the lifetime of a server-issued session token.
const DefaultSessionTTL = 30 * 24 * time.Hour

var (
	ErrMissingSecret = errors.New("auth signing secret is not configured")
	ErrInvalidToken  = errors.New("invalid or tampered token")
	ErrExpiredToken  = errors.New("token has expired")
)

type jwtHeader struct {
	Alg string `json:"alg"`
	Typ string `json:"typ"`
}

// SessionClaims represents the verified payload of a signed session JWT.
type SessionClaims struct {
	Sub string `json:"sub"`
	Iat int64  `json:"iat"`
	Exp int64  `json:"exp"`
}

func getSigningSecret() ([]byte, error) {
	secret := strings.TrimSpace(config.AppConfig.AuthSecret)
	if secret == "" {
		return nil, ErrMissingSecret
	}
	return []byte(secret), nil
}

func computeHS256(signingInput string, secret []byte) []byte {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(signingInput))
	return mac.Sum(nil)
}

// IssueSessionToken mints a server-signed HS256 JWT for the given userID.
func IssueSessionToken(userID string, ttl time.Duration) (string, time.Time, error) {
	if strings.TrimSpace(userID) == "" {
		return "", time.Time{}, errors.New("userID is required")
	}
	secret, err := getSigningSecret()
	if err != nil {
		return "", time.Time{}, err
	}
	if ttl <= 0 {
		ttl = DefaultSessionTTL
	}

	now := time.Now().UTC()
	exp := now.Add(ttl)

	headerBytes, err := json.Marshal(jwtHeader{Alg: "HS256", Typ: "JWT"})
	if err != nil {
		return "", time.Time{}, err
	}
	claimsBytes, err := json.Marshal(SessionClaims{
		Sub: userID,
		Iat: now.Unix(),
		Exp: exp.Unix(),
	})
	if err != nil {
		return "", time.Time{}, err
	}

	encodedHeader := base64.RawURLEncoding.EncodeToString(headerBytes)
	encodedClaims := base64.RawURLEncoding.EncodeToString(claimsBytes)
	signingInput := encodedHeader + "." + encodedClaims

	sig := computeHS256(signingInput, secret)
	encodedSig := base64.RawURLEncoding.EncodeToString(sig)

	return signingInput + "." + encodedSig, exp, nil
}

// VerifySessionToken validates a server-signed HS256 JWT and returns its claims.
func VerifySessionToken(token string) (*SessionClaims, error) {
	secret, err := getSigningSecret()
	if err != nil {
		return nil, err
	}

	parts := strings.Split(token, ".")
	if len(parts) != 3 || parts[0] == "" || parts[1] == "" || parts[2] == "" {
		return nil, ErrInvalidToken
	}

	// Verify HMAC-SHA256 signature in constant time before trusting payload.
	providedSig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return nil, ErrInvalidToken
	}
	expectedSig := computeHS256(parts[0]+"."+parts[1], secret)
	if !hmac.Equal(providedSig, expectedSig) {
		return nil, ErrInvalidToken
	}

	headerBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil, ErrInvalidToken
	}
	var hdr jwtHeader
	if err := json.Unmarshal(headerBytes, &hdr); err != nil {
		return nil, ErrInvalidToken
	}
	if hdr.Alg != "HS256" {
		return nil, ErrInvalidToken
	}

	claimsBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, ErrInvalidToken
	}
	var claims SessionClaims
	if err := json.Unmarshal(claimsBytes, &claims); err != nil {
		return nil, ErrInvalidToken
	}
	if strings.TrimSpace(claims.Sub) == "" {
		return nil, ErrInvalidToken
	}

	now := time.Now().UTC().Unix()
	if claims.Exp <= now {
		return nil, ErrExpiredToken
	}
	// Allow up to 60 seconds of clock skew on iat.
	if claims.Iat > now+60 {
		return nil, ErrInvalidToken
	}

	return &claims, nil
}

// IsOriginAllowed checks whether origin matches the configured CORS allowlist.
func IsOriginAllowed(origin string) bool {
	if origin == "" {
		return false
	}
	normalized := strings.TrimRight(strings.TrimSpace(origin), "/")
	allowed := config.AppConfig.AllowedOrigins
	if len(allowed) == 0 {
		allowed = config.DefaultAllowedOrigins()
	}
	for _, candidate := range allowed {
		if normalized == candidate {
			return true
		}
	}
	return false
}

func applySecurityHeaders(w http.ResponseWriter) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
}

// applyCORSAndSecurityHeaders sets security headers and allowlisted CORS headers.
// It returns true if the request was a preflight OPTIONS request and has already been handled.
func applyCORSAndSecurityHeaders(w http.ResponseWriter, r *http.Request) bool {
	applySecurityHeaders(w)
	w.Header().Add("Vary", "Origin")

	origin := r.Header.Get("Origin")
	originAllowed := IsOriginAllowed(origin)
	if originAllowed {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept-Language")
	}

	if r.Method == http.MethodOptions {
		if origin != "" && !originAllowed {
			w.WriteHeader(http.StatusForbidden)
			return true
		}
		w.WriteHeader(http.StatusNoContent)
		return true
	}

	return false
}

// EnableCORS sets security headers and enforces the configured CORS origin allowlist.
func EnableCORS(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if applyCORSAndSecurityHeaders(w, r) {
			return
		}
		next(w, r)
	}
}

func extractBearerToken(r *http.Request) (string, bool) {
	authHeader := strings.TrimSpace(r.Header.Get("Authorization"))
	if authHeader == "" {
		return "", false
	}
	parts := strings.SplitN(authHeader, " ", 2)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return "", false
	}
	token := strings.TrimSpace(parts[1])
	if token == "" {
		return "", false
	}
	return token, true
}

func writeUnauthorized(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusUnauthorized)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": "Unauthorized"})
}

// AuthMiddleware verifies the Bearer token and injects the verified userID into context.
// Missing, malformed, tampered, or expired tokens are rejected with HTTP 401.
func AuthMiddleware(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if applyCORSAndSecurityHeaders(w, r) {
			return
		}

		token, ok := extractBearerToken(r)
		if !ok {
			writeUnauthorized(w)
			return
		}

		claims, err := VerifySessionToken(token)
		if err != nil {
			writeUnauthorized(w)
			return
		}

		ctx := context.WithValue(r.Context(), UserIDContextKey, claims.Sub)
		next(w, r.WithContext(ctx))
	}
}

// AuthWriteMiddleware requires verified Bearer token authentication on state-changing
// HTTP methods (POST, PUT, PATCH, DELETE) while allowing public GET/HEAD reads.
func AuthWriteMiddleware(next http.HandlerFunc) http.HandlerFunc {
	protected := AuthMiddleware(next)
	return func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
			protected(w, r)
			return
		default:
			if applyCORSAndSecurityHeaders(w, r) {
				return
			}
			next(w, r)
		}
	}
}
