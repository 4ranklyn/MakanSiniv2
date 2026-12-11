package middleware

import (
	"backend/config"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func setupTestConfig(t *testing.T) func() {
	t.Helper()
	prevSecret := config.AppConfig.AuthSecret
	prevOrigins := config.AppConfig.AllowedOrigins

	config.AppConfig.AuthSecret = "unit-test-super-secret-signing-key-32bytes"
	config.AppConfig.AllowedOrigins = config.DefaultAllowedOrigins()

	return func() {
		config.AppConfig.AuthSecret = prevSecret
		config.AppConfig.AllowedOrigins = prevOrigins
	}
}

func assertSecurityHeaders(t *testing.T, resp *http.Response) {
	t.Helper()
	if got := resp.Header.Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("Expected X-Content-Type-Options=nosniff, got %q", got)
	}
	if got := resp.Header.Get("X-Frame-Options"); got != "DENY" {
		t.Errorf("Expected X-Frame-Options=DENY, got %q", got)
	}
	if got := resp.Header.Get("Referrer-Policy"); got != "strict-origin-when-cross-origin" {
		t.Errorf("Expected Referrer-Policy=strict-origin-when-cross-origin, got %q", got)
	}
}

func TestEnableCORS(t *testing.T) {
	cleanup := setupTestConfig(t)
	defer cleanup()

	dummyHandler := func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("OK"))
	}
	handler := EnableCORS(dummyHandler)

	allowedOrigins := []string{
		"http://localhost:5173",
		"https://localhost",
		"capacitor://localhost",
	}

	for _, origin := range allowedOrigins {
		t.Run("allowed_origin_"+origin, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/api/recommendations", nil)
			req.Header.Set("Origin", origin)
			w := httptest.NewRecorder()
			handler(w, req)

			resp := w.Result()
			assertSecurityHeaders(t, resp)
			if got := resp.Header.Get("Access-Control-Allow-Origin"); got != origin {
				t.Errorf("Expected Access-Control-Allow-Origin=%q, got %q", origin, got)
			}
			if got := resp.Header.Get("Access-Control-Allow-Methods"); got != "GET, POST, OPTIONS" {
				t.Errorf("Expected Access-Control-Allow-Methods='GET, POST, OPTIONS', got %q", got)
			}
			if got := resp.Header.Get("Access-Control-Allow-Headers"); !strings.Contains(got, "Authorization") {
				t.Errorf("Expected Access-Control-Allow-Headers to include Authorization, got %q", got)
			}

			// Preflight OPTIONS
			reqOpt := httptest.NewRequest(http.MethodOptions, "/api/recommendations", nil)
			reqOpt.Header.Set("Origin", origin)
			wOpt := httptest.NewRecorder()
			handler(wOpt, reqOpt)

			respOpt := wOpt.Result()
			assertSecurityHeaders(t, respOpt)
			if respOpt.StatusCode != http.StatusNoContent {
				t.Errorf("Expected OPTIONS status %d, got %d", http.StatusNoContent, respOpt.StatusCode)
			}
			if got := respOpt.Header.Get("Access-Control-Allow-Origin"); got != origin {
				t.Errorf("Expected OPTIONS Access-Control-Allow-Origin=%q, got %q", origin, got)
			}
		})
	}

	t.Run("disallowed_origin_rejected", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/api/recommendations", nil)
		req.Header.Set("Origin", "https://evil.example")
		w := httptest.NewRecorder()
		handler(w, req)

		resp := w.Result()
		assertSecurityHeaders(t, resp)
		if got := resp.Header.Get("Access-Control-Allow-Origin"); got != "" {
			t.Errorf("Expected empty Access-Control-Allow-Origin for disallowed origin, got %q", got)
		}

		// Preflight OPTIONS from disallowed origin should return 403
		reqOpt := httptest.NewRequest(http.MethodOptions, "/api/recommendations", nil)
		reqOpt.Header.Set("Origin", "https://evil.example")
		wOpt := httptest.NewRecorder()
		handler(wOpt, reqOpt)

		respOpt := wOpt.Result()
		assertSecurityHeaders(t, respOpt)
		if respOpt.StatusCode != http.StatusForbidden {
			t.Errorf("Expected disallowed OPTIONS status %d, got %d", http.StatusForbidden, respOpt.StatusCode)
		}
		if got := respOpt.Header.Get("Access-Control-Allow-Origin"); got != "" {
			t.Errorf("Expected empty ACAO on disallowed OPTIONS, got %q", got)
		}
	})
}

func TestAuthMiddleware_ValidToken(t *testing.T) {
	cleanup := setupTestConfig(t)
	defer cleanup()

	token, _, err := IssueSessionToken("guest_user_abc", time.Hour)
	if err != nil {
		t.Fatalf("IssueSessionToken failed: %v", err)
	}

	var gotUserID string
	handler := AuthMiddleware(func(w http.ResponseWriter, r *http.Request) {
		gotUserID, _ = r.Context().Value(UserIDContextKey).(string)
		w.WriteHeader(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodPost, "/api/history/swipe", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	handler(w, req)

	resp := w.Result()
	assertSecurityHeaders(t, resp)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("Expected status 200 for valid token, got %d", resp.StatusCode)
	}
	if gotUserID != "guest_user_abc" {
		t.Errorf("Expected userID 'guest_user_abc' in context, got %q", gotUserID)
	}
}

func TestAuthMiddleware_RejectsInvalidTokens(t *testing.T) {
	cleanup := setupTestConfig(t)
	defer cleanup()

	validToken, _, err := IssueSessionToken("guest_user_1", time.Hour)
	if err != nil {
		t.Fatalf("IssueSessionToken failed: %v", err)
	}

	// Build a tampered token by modifying the claims segment
	parts := strings.Split(validToken, ".")
	tamperedClaims, _ := json.Marshal(SessionClaims{
		Sub: "admin_forged",
		Iat: time.Now().Unix(),
		Exp: time.Now().Add(time.Hour).Unix(),
	})
	tamperedPayloadToken := parts[0] + "." + base64.RawURLEncoding.EncodeToString(tamperedClaims) + "." + parts[2]

	// Build a token signed with a different secret
	config.AppConfig.AuthSecret = "different-secret-key"
	wrongSecretToken, _, err := IssueSessionToken("guest_user_2", time.Hour)
	if err != nil {
		t.Fatalf("IssueSessionToken failed: %v", err)
	}
	config.AppConfig.AuthSecret = "unit-test-super-secret-signing-key-32bytes"

	// Build an expired token directly
	headerBytes, _ := json.Marshal(jwtHeader{Alg: "HS256", Typ: "JWT"})
	expiredClaimsBytes, _ := json.Marshal(SessionClaims{
		Sub: "guest_expired",
		Iat: time.Now().Add(-2 * time.Hour).Unix(),
		Exp: time.Now().Add(-time.Minute).Unix(),
	})
	signingInput := base64.RawURLEncoding.EncodeToString(headerBytes) + "." + base64.RawURLEncoding.EncodeToString(expiredClaimsBytes)
	sig := computeHS256(signingInput, []byte(config.AppConfig.AuthSecret))
	expiredToken := signingInput + "." + base64.RawURLEncoding.EncodeToString(sig)

	cases := []struct {
		name       string
		authHeader string
	}{
		{"missing_header", ""},
		{"non_bearer_scheme", "Basic dXNlcjpwYXNz"},
		{"empty_bearer", "Bearer "},
		{"legacy_mock_token", "Bearer mock_token"},
		{"malformed_jwt", "Bearer not.a.valid.jwt.token"},
		{"tampered_payload", "Bearer " + tamperedPayloadToken},
		{"tampered_signature", "Bearer " + validToken + "x"},
		{"wrong_secret", "Bearer " + wrongSecretToken},
		{"expired_token", "Bearer " + expiredToken},
	}

	handler := AuthMiddleware(func(w http.ResponseWriter, r *http.Request) {
		t.Error("Protected handler should not have been called")
		w.WriteHeader(http.StatusOK)
	})

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/api/history/swipe", nil)
			if tc.authHeader != "" {
				req.Header.Set("Authorization", tc.authHeader)
			}
			w := httptest.NewRecorder()
			handler(w, req)

			resp := w.Result()
			assertSecurityHeaders(t, resp)
			if resp.StatusCode != http.StatusUnauthorized {
				t.Errorf("Case %s: expected status 401, got %d", tc.name, resp.StatusCode)
			}
		})
	}
}

func TestAuthWriteMiddleware(t *testing.T) {
	cleanup := setupTestConfig(t)
	defer cleanup()

	token, _, err := IssueSessionToken("guest_writer", time.Hour)
	if err != nil {
		t.Fatalf("IssueSessionToken failed: %v", err)
	}

	handler := AuthWriteMiddleware(func(w http.ResponseWriter, r *http.Request) {
		userID, _ := r.Context().Value(UserIDContextKey).(string)
		w.Header().Set("X-Test-User", userID)
		w.WriteHeader(http.StatusOK)
	})

	// GET without token should succeed
	reqGet := httptest.NewRequest(http.MethodGet, "/api/community/posts", nil)
	wGet := httptest.NewRecorder()
	handler(wGet, reqGet)
	if wGet.Result().StatusCode != http.StatusOK {
		t.Errorf("Expected GET without token to return 200, got %d", wGet.Result().StatusCode)
	}

	// POST without token should return 401
	reqPostNoAuth := httptest.NewRequest(http.MethodPost, "/api/community/posts", nil)
	wPostNoAuth := httptest.NewRecorder()
	handler(wPostNoAuth, reqPostNoAuth)
	if wPostNoAuth.Result().StatusCode != http.StatusUnauthorized {
		t.Errorf("Expected POST without token to return 401, got %d", wPostNoAuth.Result().StatusCode)
	}

	// POST with valid token should succeed and inject userID
	reqPostAuth := httptest.NewRequest(http.MethodPost, "/api/community/posts", nil)
	reqPostAuth.Header.Set("Authorization", "Bearer "+token)
	wPostAuth := httptest.NewRecorder()
	handler(wPostAuth, reqPostAuth)
	if wPostAuth.Result().StatusCode != http.StatusOK {
		t.Errorf("Expected POST with valid token to return 200, got %d", wPostAuth.Result().StatusCode)
	}
	if got := wPostAuth.Result().Header.Get("X-Test-User"); got != "guest_writer" {
		t.Errorf("Expected X-Test-User='guest_writer', got %q", got)
	}
}

func TestRateLimitMiddleware_PerIPAndPerUser(t *testing.T) {
	cleanup := setupTestConfig(t)
	defer cleanup()

	// Allow burst of 2, slow refill (1 per 10 seconds)
	limiter := NewRateLimiter(0.1, 2)
	handler := EnableCORS(AuthMiddleware(RateLimitMiddleware(limiter)(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})))

	tokenA, _, err := IssueSessionToken("guest_rate_a", time.Hour)
	if err != nil {
		t.Fatalf("IssueSessionToken failed: %v", err)
	}
	tokenB, _, err := IssueSessionToken("guest_rate_b", time.Hour)
	if err != nil {
		t.Fatalf("IssueSessionToken failed: %v", err)
	}

	// First 2 requests from IP 10.0.0.1 with user A succeed
	for i := 0; i < 2; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/recommendations", nil)
		req.RemoteAddr = "10.0.0.1:12345"
		req.Header.Set("Authorization", "Bearer "+tokenA)
		w := httptest.NewRecorder()
		handler(w, req)
		if w.Result().StatusCode != http.StatusOK {
			t.Fatalf("Request %d: expected 200, got %d", i+1, w.Result().StatusCode)
		}
	}

	// 3rd request from same IP (even with a different user B) is rejected by IP bucket with 429 + Retry-After
	reqIPBlocked := httptest.NewRequest(http.MethodPost, "/api/recommendations", nil)
	reqIPBlocked.RemoteAddr = "10.0.0.1:12345"
	reqIPBlocked.Header.Set("Authorization", "Bearer "+tokenB)
	wIPBlocked := httptest.NewRecorder()
	handler(wIPBlocked, reqIPBlocked)

	respIP := wIPBlocked.Result()
	if respIP.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("Expected 429 for per-IP rate limit, got %d", respIP.StatusCode)
	}
	retryAfterStr := respIP.Header.Get("Retry-After")
	retryAfter, err := strconv.Atoi(retryAfterStr)
	if err != nil || retryAfter < 1 {
		t.Errorf("Expected numeric Retry-After >= 1, got %q", retryAfterStr)
	}

	// Request from a NEW IP 10.0.0.2 with user A (who already exhausted their user bucket) is also rejected with 429
	reqUserBlocked := httptest.NewRequest(http.MethodPost, "/api/recommendations", nil)
	reqUserBlocked.RemoteAddr = "10.0.0.2:54321"
	reqUserBlocked.Header.Set("Authorization", "Bearer "+tokenA)
	wUserBlocked := httptest.NewRecorder()
	handler(wUserBlocked, reqUserBlocked)

	respUser := wUserBlocked.Result()
	if respUser.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("Expected 429 for per-user rate limit across IPs, got %d", respUser.StatusCode)
	}
	if respUser.Header.Get("Retry-After") == "" {
		t.Error("Expected Retry-After header on per-user 429 response")
	}

	// Request from a NEW IP 10.0.0.3 with user B (fresh user bucket) succeeds
	reqFresh := httptest.NewRequest(http.MethodPost, "/api/recommendations", nil)
	reqFresh.RemoteAddr = "10.0.0.3:54321"
	reqFresh.Header.Set("Authorization", "Bearer "+tokenB)
	wFresh := httptest.NewRecorder()
	handler(wFresh, reqFresh)
	if wFresh.Result().StatusCode != http.StatusOK {
		t.Errorf("Expected 200 for fresh IP and user, got %d", wFresh.Result().StatusCode)
	}
}
