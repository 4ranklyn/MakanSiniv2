package handlers

import (
	"backend/database"
	"backend/middleware"
	"backend/models"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func setupCommunityTestDB(t *testing.T) {
	t.Helper()
	prevDB := database.DB
	dbPath := filepath.Join(t.TempDir(), "community_test.db")
	db, err := database.InitDB(dbPath)
	if err != nil {
		t.Fatalf("InitDB failed: %v", err)
	}
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
		database.DB = prevDB
	})
}

func resetTrendsTestState(t *testing.T) {
	t.Helper()
	prevAnalyze := analyzeCommunityTrendsFunc
	prevCache := communityTrendsCache
	communityTrendsCache = newTrendsCache(communityTrendsCacheTTL)
	t.Cleanup(func() {
		analyzeCommunityTrendsFunc = prevAnalyze
		communityTrendsCache = prevCache
	})
}

func TestHandleCommunityTrends_CachePerLanguageAndInvalidationOnPost(t *testing.T) {
	setupCommunityTestDB(t)
	resetTrendsTestState(t)

	var calls atomic.Int32
	analyzeCommunityTrendsFunc = func(ctx context.Context, posts []models.CommunityPost, lang string) (models.TrendsResponse, error) {
		n := calls.Add(1)
		return models.TrendsResponse{
			Summary: fmt.Sprintf("summary-%s-%d", lang, n),
			Tags:    []string{"tag-" + lang, "spicy"},
		}, nil
	}

	// 1. First GET ?lang=id invokes analyzer
	req1 := httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=id", nil)
	w1 := httptest.NewRecorder()
	HandleCommunityTrends(w1, req1)
	if w1.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w1.Code)
	}
	var res1 models.TrendsResponse
	if err := json.NewDecoder(w1.Body).Decode(&res1); err != nil {
		t.Fatalf("decode res1 failed: %v", err)
	}
	if res1.Summary != "summary-id-1" || len(res1.Tags) != 2 || res1.Tags[0] != "tag-id" {
		t.Fatalf("unexpected res1: %+v", res1)
	}

	// 2. Second consecutive GET ?lang=id hits cache (analyzer still called once)
	req2 := httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=id", nil)
	w2 := httptest.NewRecorder()
	HandleCommunityTrends(w2, req2)
	if w2.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w2.Code)
	}
	var res2 models.TrendsResponse
	if err := json.NewDecoder(w2.Body).Decode(&res2); err != nil {
		t.Fatalf("decode res2 failed: %v", err)
	}
	if res2.Summary != res1.Summary {
		t.Fatalf("expected cached summary %q, got %q", res1.Summary, res2.Summary)
	}
	if got := calls.Load(); got != 1 {
		t.Fatalf("expected analyzer to be called once for consecutive lang=id requests, got %d", got)
	}

	// 3. GET ?lang=en uses separate cache key
	reqEn := httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=en", nil)
	wEn := httptest.NewRecorder()
	HandleCommunityTrends(wEn, reqEn)
	if wEn.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", wEn.Code)
	}
	var resEn models.TrendsResponse
	if err := json.NewDecoder(wEn.Body).Decode(&resEn); err != nil {
		t.Fatalf("decode resEn failed: %v", err)
	}
	if resEn.Summary != "summary-en-2" {
		t.Fatalf("expected lang=en summary, got %+v", resEn)
	}
	if got := calls.Load(); got != 2 {
		t.Fatalf("expected analyzer call count 2 after lang=en, got %d", got)
	}

	// 4. POST /api/community/posts invalidates the cache
	postBody := bytes.NewBufferString(`{"user_name":"Budi","review_text":"Bakso enak banget!","restaurant_name":"Bakso Mantap"}`)
	reqPost := httptest.NewRequest(http.MethodPost, "/api/community/posts", postBody)
	reqPost = reqPost.WithContext(context.WithValue(reqPost.Context(), middleware.UserIDContextKey, "user-123"))
	wPost := httptest.NewRecorder()
	HandleCommunityPosts(wPost, reqPost)
	if wPost.Code != http.StatusCreated {
		t.Fatalf("expected 201 on POST /api/community/posts, got %d: %s", wPost.Code, wPost.Body.String())
	}

	// 5. Next GET ?lang=id recomputes after invalidation
	req3 := httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=id", nil)
	w3 := httptest.NewRecorder()
	HandleCommunityTrends(w3, req3)
	if w3.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w3.Code)
	}
	var res3 models.TrendsResponse
	if err := json.NewDecoder(w3.Body).Decode(&res3); err != nil {
		t.Fatalf("decode res3 failed: %v", err)
	}
	if res3.Summary != "summary-id-3" {
		t.Fatalf("expected refreshed summary-id-3 after POST invalidation, got %q", res3.Summary)
	}
	if got := calls.Load(); got != 3 {
		t.Fatalf("expected analyzer call count 3 after invalidation, got %d", got)
	}
}

func TestHandleCommunityTrends_SingleflightDeduplication(t *testing.T) {
	setupCommunityTestDB(t)
	resetTrendsTestState(t)

	var calls atomic.Int32
	started := make(chan struct{})
	release := make(chan struct{})

	analyzeCommunityTrendsFunc = func(ctx context.Context, posts []models.CommunityPost, lang string) (models.TrendsResponse, error) {
		if calls.Add(1) == 1 {
			close(started)
		}
		<-release
		return models.TrendsResponse{
			Summary: "deduped-summary",
			Tags:    []string{"noodles", "soup", "warm"},
		}, nil
	}

	const concurrency = 5
	var wg sync.WaitGroup
	results := make([]models.TrendsResponse, concurrency)
	statuses := make([]int, concurrency)

	// Start leader request first so it enters the singleflight call
	wg.Add(1)
	go func() {
		defer wg.Done()
		req := httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=id", nil)
		w := httptest.NewRecorder()
		HandleCommunityTrends(w, req)
		statuses[0] = w.Code
		_ = json.NewDecoder(w.Body).Decode(&results[0])
	}()

	<-started

	// Launch concurrent followers
	for i := 1; i < concurrency; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			req := httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=id", nil)
			w := httptest.NewRecorder()
			HandleCommunityTrends(w, req)
			statuses[idx] = w.Code
			_ = json.NewDecoder(w.Body).Decode(&results[idx])
		}(i)
	}

	// Give followers a brief moment to join the inflight call, then release
	time.Sleep(25 * time.Millisecond)
	close(release)
	wg.Wait()

	if got := calls.Load(); got != 1 {
		t.Fatalf("expected singleflight to invoke analyzer once for %d concurrent requests, got %d", concurrency, got)
	}
	for i := 0; i < concurrency; i++ {
		if statuses[i] != http.StatusOK {
			t.Errorf("request %d: expected status 200, got %d", i, statuses[i])
		}
		if results[i].Summary != "deduped-summary" {
			t.Errorf("request %d: expected summary 'deduped-summary', got %q", i, results[i].Summary)
		}
	}
}

func TestHandleCommunityTrends_DoesNotCacheFallbackErrors(t *testing.T) {
	setupCommunityTestDB(t)
	resetTrendsTestState(t)

	var calls atomic.Int32
	analyzeCommunityTrendsFunc = func(ctx context.Context, posts []models.CommunityPost, lang string) (models.TrendsResponse, error) {
		n := calls.Add(1)
		if n == 1 {
			return models.TrendsResponse{}, errors.New("gemini temporary failure")
		}
		return models.TrendsResponse{
			Summary: "recovered-summary",
			Tags:    []string{"soto"},
		}, nil
	}

	// First request fails -> fallback returned, NOT cached
	req1 := httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=en", nil)
	w1 := httptest.NewRecorder()
	HandleCommunityTrends(w1, req1)
	if w1.Code != http.StatusOK {
		t.Fatalf("expected 200 fallback, got %d", w1.Code)
	}
	var fallback models.TrendsResponse
	if err := json.NewDecoder(w1.Body).Decode(&fallback); err != nil {
		t.Fatalf("decode fallback failed: %v", err)
	}
	if fallback.Summary != "Analyzing recent flavor trends... Try again in a few moments." {
		t.Fatalf("unexpected fallback summary: %q", fallback.Summary)
	}

	// Second request retries analyzer and succeeds
	req2 := httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=en", nil)
	w2 := httptest.NewRecorder()
	HandleCommunityTrends(w2, req2)
	var recovered models.TrendsResponse
	if err := json.NewDecoder(w2.Body).Decode(&recovered); err != nil {
		t.Fatalf("decode recovered failed: %v", err)
	}
	if recovered.Summary != "recovered-summary" {
		t.Fatalf("expected recovered summary, got %q", recovered.Summary)
	}

	// Third request hits cache
	req3 := httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=en", nil)
	w3 := httptest.NewRecorder()
	HandleCommunityTrends(w3, req3)
	if got := calls.Load(); got != 2 {
		t.Fatalf("expected 2 total analyzer calls (1 failed + 1 cached success), got %d", got)
	}
}

func TestHandleCommunityTrends_TTLExpiration(t *testing.T) {
	setupCommunityTestDB(t)
	resetTrendsTestState(t)

	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	communityTrendsCache.now = func() time.Time { return now }

	var calls atomic.Int32
	analyzeCommunityTrendsFunc = func(ctx context.Context, posts []models.CommunityPost, lang string) (models.TrendsResponse, error) {
		n := calls.Add(1)
		return models.TrendsResponse{Summary: fmt.Sprintf("v%d", n), Tags: []string{"tag"}}, nil
	}

	// Populate cache
	w1 := httptest.NewRecorder()
	HandleCommunityTrends(w1, httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=id", nil))
	if calls.Load() != 1 {
		t.Fatalf("expected 1 call, got %d", calls.Load())
	}

	// Still valid at 4m59s
	now = now.Add(4*time.Minute + 59*time.Second)
	w2 := httptest.NewRecorder()
	HandleCommunityTrends(w2, httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=id", nil))
	if calls.Load() != 1 {
		t.Fatalf("expected cache hit before TTL, got %d calls", calls.Load())
	}

	// Expired at 5m01s
	now = now.Add(2 * time.Second)
	w3 := httptest.NewRecorder()
	HandleCommunityTrends(w3, httptest.NewRequest(http.MethodGet, "/api/community/trends?lang=id", nil))
	if calls.Load() != 2 {
		t.Fatalf("expected cache refresh after TTL, got %d calls", calls.Load())
	}
}

func TestHandleCommunityPosts_PaginationAndValidation(t *testing.T) {
	setupCommunityTestDB(t)

	baseTime := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for i := 1; i <= 55; i++ {
		post := models.CommunityPost{
			ID:         fmt.Sprintf("post-%02d", i),
			UserID:     "user-1",
			UserName:   "Tester",
			ReviewText: fmt.Sprintf("Review #%d", i),
			CreatedAt:  baseTime.Add(time.Duration(i) * time.Minute),
		}
		if err := database.DB.Create(&post).Error; err != nil {
			t.Fatalf("failed to seed post %d: %v", i, err)
		}
	}

	t.Run("default_limit_20_ordered_desc", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/community/posts", nil)
		w := httptest.NewRecorder()
		HandleCommunityPosts(w, req)

		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", w.Code)
		}
		var posts []models.CommunityPost
		if err := json.NewDecoder(w.Body).Decode(&posts); err != nil {
			t.Fatalf("decode failed: %v", err)
		}
		if len(posts) != 20 {
			t.Fatalf("expected default 20 posts, got %d", len(posts))
		}
		if posts[0].ID != "post-55" || posts[19].ID != "post-36" {
			t.Fatalf("unexpected ordering: first=%s last=%s", posts[0].ID, posts[19].ID)
		}
	})

	t.Run("explicit_limit_10", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/community/posts?limit=10", nil)
		w := httptest.NewRecorder()
		HandleCommunityPosts(w, req)

		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", w.Code)
		}
		var posts []models.CommunityPost
		if err := json.NewDecoder(w.Body).Decode(&posts); err != nil {
			t.Fatalf("decode failed: %v", err)
		}
		if len(posts) != 10 {
			t.Fatalf("expected 10 posts, got %d", len(posts))
		}
		if posts[0].ID != "post-55" || posts[9].ID != "post-46" {
			t.Fatalf("unexpected slice: first=%s last=%s", posts[0].ID, posts[9].ID)
		}
	})

	t.Run("limit_with_offset", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/community/posts?limit=10&offset=5", nil)
		w := httptest.NewRecorder()
		HandleCommunityPosts(w, req)

		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", w.Code)
		}
		var posts []models.CommunityPost
		if err := json.NewDecoder(w.Body).Decode(&posts); err != nil {
			t.Fatalf("decode failed: %v", err)
		}
		if len(posts) != 10 {
			t.Fatalf("expected 10 posts, got %d", len(posts))
		}
		if posts[0].ID != "post-50" || posts[9].ID != "post-41" {
			t.Fatalf("unexpected offset slice: first=%s last=%s", posts[0].ID, posts[9].ID)
		}
	})

	t.Run("limit_clamped_to_max_50", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/community/posts?limit=100", nil)
		w := httptest.NewRecorder()
		HandleCommunityPosts(w, req)

		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", w.Code)
		}
		var posts []models.CommunityPost
		if err := json.NewDecoder(w.Body).Decode(&posts); err != nil {
			t.Fatalf("decode failed: %v", err)
		}
		if len(posts) != 50 {
			t.Fatalf("expected limit clamped to 50, got %d", len(posts))
		}
	})

	t.Run("offset_past_end_returns_empty_array", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/community/posts?offset=200", nil)
		w := httptest.NewRecorder()
		HandleCommunityPosts(w, req)

		if w.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", w.Code)
		}
		if body := bytes.TrimSpace(w.Body.Bytes()); string(body) != "[]" {
			t.Fatalf("expected JSON empty array [], got %q", string(body))
		}
	})

	invalidQueries := []string{
		"/api/community/posts?limit=-1",
		"/api/community/posts?limit=0",
		"/api/community/posts?limit=abc",
		"/api/community/posts?offset=-5",
		"/api/community/posts?offset=xyz",
		"/api/community/posts?limit=-10&offset=-2",
	}
	for _, query := range invalidQueries {
		t.Run("rejects_"+query, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, query, nil)
			w := httptest.NewRecorder()
			HandleCommunityPosts(w, req)
			if w.Code != http.StatusBadRequest {
				t.Errorf("query %s: expected 400 Bad Request, got %d", query, w.Code)
			}
		})
	}
}
