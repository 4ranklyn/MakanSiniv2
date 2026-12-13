package handlers

import (
	"backend/database"
	"backend/middleware"
	"backend/models"
	"backend/services"
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

const (
	defaultCommunityPostsLimit = 20
	maxCommunityPostsLimit     = 50
	communityTrendsCacheTTL    = 5 * time.Minute
	trendsComputeTimeout       = 30 * time.Second
)

var (
	errTrendsDBQuery = errors.New("failed to query community posts for trends")

	// analyzeCommunityTrendsFunc allows tests to stub the Gemini trend analyzer.
	analyzeCommunityTrendsFunc = services.AnalyzeCommunityTrends

	// communityTrendsCache caches computed community trends per language with singleflight deduplication.
	communityTrendsCache = newTrendsCache(communityTrendsCacheTTL)
)

type cachedTrendsEntry struct {
	result    models.TrendsResponse
	expiresAt time.Time
}

type inflightTrendsCall struct {
	done chan struct{}
	val  models.TrendsResponse
	err  error
}

type trendsCache struct {
	mu         sync.Mutex
	ttl        time.Duration
	now        func() time.Time
	generation uint64
	entries    map[string]cachedTrendsEntry
	inflight   map[string]*inflightTrendsCall
}

func newTrendsCache(ttl time.Duration) *trendsCache {
	return &trendsCache{
		ttl:      ttl,
		now:      time.Now,
		entries:  make(map[string]cachedTrendsEntry),
		inflight: make(map[string]*inflightTrendsCall),
	}
}

func cloneTrendsResponse(in models.TrendsResponse) models.TrendsResponse {
	out := models.TrendsResponse{
		Summary: in.Summary,
	}
	if in.Tags != nil {
		out.Tags = append([]string(nil), in.Tags...)
	}
	return out
}

// GetOrCompute returns a cached TrendsResponse for lang if fresh, or coalesces concurrent
// computations via singleflight so fn runs at most once per language at a time.
// Error responses are never cached.
func (c *trendsCache) GetOrCompute(ctx context.Context, lang string, fn func(context.Context) (models.TrendsResponse, error)) (models.TrendsResponse, error) {
	c.mu.Lock()
	if entry, ok := c.entries[lang]; ok && c.now().Before(entry.expiresAt) {
		val := cloneTrendsResponse(entry.result)
		c.mu.Unlock()
		return val, nil
	}

	if call, ok := c.inflight[lang]; ok {
		c.mu.Unlock()
		select {
		case <-call.done:
			if call.err != nil {
				return models.TrendsResponse{}, call.err
			}
			return cloneTrendsResponse(call.val), nil
		case <-ctx.Done():
			return models.TrendsResponse{}, ctx.Err()
		}
	}

	call := &inflightTrendsCall{done: make(chan struct{})}
	gen := c.generation
	c.inflight[lang] = call
	c.mu.Unlock()

	// Detach from the initiating request's cancellation so waiting callers still complete.
	computeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), trendsComputeTimeout)
	defer cancel()

	val, err := fn(computeCtx)

	c.mu.Lock()
	call.val = val
	call.err = err
	delete(c.inflight, lang)
	if err == nil && c.generation == gen {
		c.entries[lang] = cachedTrendsEntry{
			result:    cloneTrendsResponse(val),
			expiresAt: c.now().Add(c.ttl),
		}
	}
	close(call.done)
	c.mu.Unlock()

	if err != nil {
		return models.TrendsResponse{}, err
	}
	return cloneTrendsResponse(val), nil
}

// Invalidate clears all cached trend entries and advances the generation so any
// in-flight computation from before the invalidation does not repopulate stale data.
func (c *trendsCache) Invalidate() {
	c.mu.Lock()
	c.generation++
	clear(c.entries)
	c.mu.Unlock()
}

func parsePostsPagination(r *http.Request) (limit int, offset int, err error) {
	limit = defaultCommunityPostsLimit
	offset = 0

	if rawLimit := strings.TrimSpace(r.URL.Query().Get("limit")); rawLimit != "" {
		parsed, parseErr := strconv.Atoi(rawLimit)
		if parseErr != nil || parsed <= 0 {
			return 0, 0, errors.New("limit must be a positive integer")
		}
		if parsed > maxCommunityPostsLimit {
			parsed = maxCommunityPostsLimit
		}
		limit = parsed
	}

	if rawOffset := strings.TrimSpace(r.URL.Query().Get("offset")); rawOffset != "" {
		parsed, parseErr := strconv.Atoi(rawOffset)
		if parseErr != nil || parsed < 0 {
			return 0, 0, errors.New("offset must be a non-negative integer")
		}
		offset = parsed
	}

	return limit, offset, nil
}

// HandleCommunityPosts handles GET and POST requests for /api/community/posts.
func HandleCommunityPosts(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		limit, offset, err := parsePostsPagination(r)
		if err != nil {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}

		posts := make([]models.CommunityPost, 0)
		if err := database.DB.Order("created_at DESC").Limit(limit).Offset(offset).Find(&posts).Error; err != nil {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": "Failed to fetch posts"})
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(posts)
		return
	}

	if r.Method == http.MethodPost {
		r.Body = http.MaxBytesReader(w, r.Body, 1048576)
		var req struct {
			UserName       string `json:"user_name"`
			ReviewText     string `json:"review_text"`
			RestaurantID   string `json:"restaurant_id"`
			RestaurantName string `json:"restaurant_name"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": "Invalid request payload"})
			return
		}
		if strings.TrimSpace(req.UserName) == "" || strings.TrimSpace(req.ReviewText) == "" {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": "user_name and review_text are required"})
			return
		}

		userID, ok := r.Context().Value(middleware.UserIDContextKey).(string)
		if !ok || userID == "" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			json.NewEncoder(w).Encode(map[string]string{"error": "Unauthorized"})
			return
		}

		post := models.CommunityPost{
			ID:             uuid.NewString(),
			UserID:         userID,
			UserName:       req.UserName,
			RestaurantID:   req.RestaurantID,
			RestaurantName: req.RestaurantName,
			ReviewText:     req.ReviewText,
			CreatedAt:      time.Now(),
		}
		if err := database.DB.Create(&post).Error; err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": "Failed to create post"})
			return
		}

		communityTrendsCache.Invalidate()

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(post)
		return
	}

	w.WriteHeader(http.StatusMethodNotAllowed)
}

// HandleCommunityPostComments handles GET and POST requests for /api/community/posts/{id}/comments.
func HandleCommunityPostComments(w http.ResponseWriter, r *http.Request) {
	postID := r.PathValue("id")
	if postID == "" {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": "Post ID is required"})
		return
	}

	if r.Method == http.MethodGet {
		var comments []models.PostComment
		if err := database.DB.Where("post_id = ?", postID).Order("created_at ASC").Find(&comments).Error; err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": "Failed to fetch comments"})
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(comments)
		return
	}

	if r.Method == http.MethodPost {
		r.Body = http.MaxBytesReader(w, r.Body, 1048576)
		var req struct {
			UserName    string `json:"user_name"`
			CommentText string `json:"comment_text"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": "Invalid request payload"})
			return
		}
		if strings.TrimSpace(req.UserName) == "" || strings.TrimSpace(req.CommentText) == "" {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": "user_name and comment_text are required"})
			return
		}

		// Verify post exists
		var count int64
		database.DB.Model(&models.CommunityPost{}).Where("id = ?", postID).Count(&count)
		if count == 0 {
			w.WriteHeader(http.StatusNotFound)
			json.NewEncoder(w).Encode(map[string]string{"error": "Post not found"})
			return
		}

		userID, ok := r.Context().Value(middleware.UserIDContextKey).(string)
		if !ok || userID == "" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			json.NewEncoder(w).Encode(map[string]string{"error": "Unauthorized"})
			return
		}

		comment := models.PostComment{
			PostID:      postID,
			UserID:      userID,
			UserName:    req.UserName,
			CommentText: req.CommentText,
			CreatedAt:   time.Now(),
		}
		if err := database.DB.Create(&comment).Error; err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": "Failed to create comment"})
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(comment)
		return
	}

	w.WriteHeader(http.StatusMethodNotAllowed)
}

// HandleCommunityTrends aggregates recent community reviews and asks Gemini
// to produce a short culinary trend summary with 3 trending tags.
// Results are cached per language with a 5-minute TTL and singleflight deduplication.
func HandleCommunityTrends(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	lang := parseLanguage(r)

	trendsResult, err := communityTrendsCache.GetOrCompute(r.Context(), lang, func(ctx context.Context) (models.TrendsResponse, error) {
		// 1. Fetch the latest 50 community posts
		var posts []models.CommunityPost
		if err := database.DB.Order("created_at DESC").Limit(50).Find(&posts).Error; err != nil {
			log.Printf("Trends: failed to query posts: %v", err)
			return models.TrendsResponse{}, errors.Join(errTrendsDBQuery, err)
		}

		// 2. Query Gemini trends helper
		res, err := analyzeCommunityTrendsFunc(ctx, posts, lang)
		if err != nil {
			log.Printf("Trends: Gemini API call failed: %v. Returning fallback.", err)
			return models.TrendsResponse{}, err
		}
		return res, nil
	})
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		var summary string
		if errors.Is(err, errTrendsDBQuery) {
			summary = "Belum cukup data untuk menganalisis tren kuliner saat ini."
			if lang == "en" {
				summary = "Not enough data to analyze current flavor trends."
			}
		} else {
			summary = "Menghitung tren rasa terbaru... Coba lagi dalam beberapa saat."
			if lang == "en" {
				summary = "Analyzing recent flavor trends... Try again in a few moments."
			}
		}
		json.NewEncoder(w).Encode(models.TrendsResponse{
			Summary: summary,
			Tags:    []string{},
		})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(trendsResult)
}
