package handlers

import (
	"backend/database"
	"backend/middleware"
	"backend/models"
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func setupRoomsTestDB(t *testing.T) {
	t.Helper()
	prevDB := database.DB
	dbPath := filepath.Join(t.TempDir(), "rooms_test.db")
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

func TestHandleRoomJoin_SanitizesLegacyStoredAPIKeys(t *testing.T) {
	setupRoomsTestDB(t)

	legacyRestaurants := []models.RecommendationResponse{
		{
			ID:       "rest-1",
			Name:     "Soto Legacy",
			Rating:   4.6,
			Distance: 1.2,
			ImageURL: "https://places.googleapis.com/v1/places/ChIJLegacyPlace/photos/PhotoLegacy123/media?maxHeightPx=800&maxWidthPx=800&key=AIzaSyLEAKED_LEGACY_KEY",
		},
		{
			ID:       "rest-2",
			Name:     "Warung Other",
			Rating:   4.2,
			Distance: 2.0,
			ImageURL: "https://cdn.example.com/pic.jpg?size=md&key=OTHER_SECRET_KEY",
		},
	}
	rawRestaurants, err := json.Marshal(legacyRestaurants)
	if err != nil {
		t.Fatalf("marshal legacy restaurants failed: %v", err)
	}

	room := models.VibeRoom{
		ID:             "TEST01",
		CreatorID:      "creator-1",
		CravingContext: "soto",
		Latitude:       -7.5595,
		Longitude:      110.8565,
		IsActive:       true,
		Restaurants:    string(rawRestaurants),
		CreatedAt:      time.Now(),
	}
	if err := database.DB.Create(&room).Error; err != nil {
		t.Fatalf("seed room failed: %v", err)
	}

	reqBody := bytes.NewBufferString(`{"room_id":"TEST01"}`)
	req := httptest.NewRequest(http.MethodPost, "/api/rooms/join", reqBody)
	req = req.WithContext(context.WithValue(req.Context(), middleware.UserIDContextKey, "joiner-1"))
	w := httptest.NewRecorder()

	HandleRoomJoin(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d: %s", w.Code, w.Body.String())
	}

	respStr := w.Body.String()
	if strings.Contains(strings.ToLower(respStr), "key=") {
		t.Fatalf("room join response must not contain key=: %s", respStr)
	}
	if strings.Contains(respStr, "AIzaSyLEAKED_LEGACY_KEY") || strings.Contains(respStr, "OTHER_SECRET_KEY") {
		t.Fatalf("room join response leaked secret key: %s", respStr)
	}

	var parsed struct {
		RoomID      string                          `json:"room_id"`
		Restaurants []models.RecommendationResponse `json:"restaurants"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("unmarshal response failed: %v", err)
	}
	if len(parsed.Restaurants) != 2 {
		t.Fatalf("expected 2 restaurants, got %d", len(parsed.Restaurants))
	}

	wantFirst := "/api/places/photo?name=places%2FChIJLegacyPlace%2Fphotos%2FPhotoLegacy123"
	if parsed.Restaurants[0].ImageURL != wantFirst {
		t.Errorf("expected sanitized proxy URL %q, got %q", wantFirst, parsed.Restaurants[0].ImageURL)
	}
	wantSecond := "https://cdn.example.com/pic.jpg?size=md"
	if parsed.Restaurants[1].ImageURL != wantSecond {
		t.Errorf("expected key-stripped URL %q, got %q", wantSecond, parsed.Restaurants[1].ImageURL)
	}
}

func TestHandleRoomSwipe_SanitizesMatchedRestaurantImageURL(t *testing.T) {
	setupRoomsTestDB(t)

	legacyRestaurants := []models.RecommendationResponse{
		{
			ID:       "rest-match",
			Name:     "Sate Klathak",
			Rating:   4.8,
			Distance: 0.9,
			ImageURL: "https://places.googleapis.com/v1/places/ChIJMatch/photos/PhotoMatch/media?maxHeightPx=800&maxWidthPx=800&key=AIzaSyMATCH_SECRET",
		},
	}
	rawRestaurants, _ := json.Marshal(legacyRestaurants)

	room := models.VibeRoom{
		ID:             "MTCH01",
		CreatorID:      "user-1",
		CravingContext: "sate",
		Latitude:       -7.5595,
		Longitude:      110.8565,
		IsActive:       true,
		Restaurants:    string(rawRestaurants),
		CreatedAt:      time.Now(),
	}
	if err := database.DB.Create(&room).Error; err != nil {
		t.Fatalf("seed room failed: %v", err)
	}
	if err := database.DB.Create(&models.RoomMember{RoomID: "MTCH01", UserID: "user-1"}).Error; err != nil {
		t.Fatalf("seed member 1 failed: %v", err)
	}
	if err := database.DB.Create(&models.RoomMember{RoomID: "MTCH01", UserID: "user-2"}).Error; err != nil {
		t.Fatalf("seed member 2 failed: %v", err)
	}

	// First member likes: no match yet
	reqBody1 := bytes.NewBufferString(`{"room_id":"MTCH01","restaurant_id":"rest-match","action":"like"}`)
	req1 := httptest.NewRequest(http.MethodPost, "/api/rooms/swipe", reqBody1)
	req1 = req1.WithContext(context.WithValue(req1.Context(), middleware.UserIDContextKey, "user-1"))
	w1 := httptest.NewRecorder()
	HandleRoomSwipe(w1, req1)
	if w1.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for user-1 swipe, got %d: %s", w1.Code, w1.Body.String())
	}

	// Second member likes: triggers match
	reqBody := bytes.NewBufferString(`{"room_id":"MTCH01","restaurant_id":"rest-match","action":"like"}`)
	req := httptest.NewRequest(http.MethodPost, "/api/rooms/swipe", reqBody)
	req = req.WithContext(context.WithValue(req.Context(), middleware.UserIDContextKey, "user-2"))
	w := httptest.NewRecorder()

	HandleRoomSwipe(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d: %s", w.Code, w.Body.String())
	}
	respStr := w.Body.String()
	if strings.Contains(strings.ToLower(respStr), "key=") || strings.Contains(respStr, "AIzaSyMATCH_SECRET") {
		t.Fatalf("room swipe match response leaked key: %s", respStr)
	}

	var parsed struct {
		Match      bool                           `json:"match"`
		Restaurant *models.RecommendationResponse `json:"restaurant"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("unmarshal swipe response failed: %v", err)
	}
	if !parsed.Match || parsed.Restaurant == nil {
		t.Fatalf("expected match=true with restaurant payload, got %+v", parsed)
	}
	wantURL := "/api/places/photo?name=places%2FChIJMatch%2Fphotos%2FPhotoMatch"
	if parsed.Restaurant.ImageURL != wantURL {
		t.Errorf("expected matched restaurant ImageURL %q, got %q", wantURL, parsed.Restaurant.ImageURL)
	}
}

func TestHandleRoomSwipe_SingleMemberNeverMatches(t *testing.T) {
	setupRoomsTestDB(t)

	restaurants := []models.RecommendationResponse{
		{
			ID:       "rest-solo",
			Name:     "Bakso Solo",
			Rating:   4.7,
			Distance: 1.1,
			ImageURL: "/api/places/photo?name=places%2FChIJSolo%2Fphotos%2FP1",
		},
	}
	rawRestaurants, _ := json.Marshal(restaurants)

	room := models.VibeRoom{
		ID:             "SOLO01",
		CreatorID:      "creator-1",
		CravingContext: "bakso",
		Latitude:       -7.5595,
		Longitude:      110.8565,
		IsActive:       true,
		Restaurants:    string(rawRestaurants),
		CreatedAt:      time.Now(),
	}
	if err := database.DB.Create(&room).Error; err != nil {
		t.Fatalf("seed room failed: %v", err)
	}
	if err := database.DB.Create(&models.RoomMember{RoomID: "SOLO01", UserID: "creator-1"}).Error; err != nil {
		t.Fatalf("seed member failed: %v", err)
	}

	// Creator swipes right alone — must NOT trigger a match
	req := httptest.NewRequest(http.MethodPost, "/api/rooms/swipe", bytes.NewBufferString(`{"room_id":"SOLO01","restaurant_id":"rest-solo","action":"like"}`))
	req = req.WithContext(context.WithValue(req.Context(), middleware.UserIDContextKey, "creator-1"))
	w := httptest.NewRecorder()
	HandleRoomSwipe(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d: %s", w.Code, w.Body.String())
	}
	var parsed struct {
		Match      bool                           `json:"match"`
		Restaurant *models.RecommendationResponse `json:"restaurant"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("unmarshal response failed: %v", err)
	}
	if parsed.Match {
		t.Fatalf("expected match=false for 1-member room, got match=true")
	}
	if parsed.Restaurant != nil {
		t.Fatalf("expected no restaurant in 1-member response, got %+v", parsed.Restaurant)
	}

	// Verify MatchedRestaurantID was not persisted
	var updatedRoom models.VibeRoom
	if err := database.DB.First(&updatedRoom, "id = ?", "SOLO01").Error; err != nil {
		t.Fatalf("reload room failed: %v", err)
	}
	if updatedRoom.MatchedRestaurantID != "" {
		t.Fatalf("expected empty MatchedRestaurantID, got %q", updatedRoom.MatchedRestaurantID)
	}
}

func TestHandleRoomSwipe_TwoMemberConsensusAndStatusPolling(t *testing.T) {
	setupRoomsTestDB(t)

	restaurants := []models.RecommendationResponse{
		{
			ID:       "rest-a",
			Name:     "Warung Mie Ayam",
			Rating:   4.9,
			Distance: 0.8,
			ImageURL: "https://places.googleapis.com/v1/places/ChIJPolled/photos/PhotoPolled/media?maxHeightPx=800&maxWidthPx=800&key=AIzaSyPOLL_SECRET",
		},
		{
			ID:       "rest-b",
			Name:     "Soto Lamongan",
			Rating:   4.5,
			Distance: 1.5,
			ImageURL: "/api/places/photo?name=places%2FChIJSoto%2Fphotos%2FP2",
		},
	}
	rawRestaurants, _ := json.Marshal(restaurants)

	room := models.VibeRoom{
		ID:             "POLL01",
		CreatorID:      "user-a",
		CravingContext: "noodles",
		Latitude:       -7.5595,
		Longitude:      110.8565,
		IsActive:       true,
		Restaurants:    string(rawRestaurants),
		CreatedAt:      time.Now(),
	}
	if err := database.DB.Create(&room).Error; err != nil {
		t.Fatalf("seed room failed: %v", err)
	}
	if err := database.DB.Create(&models.RoomMember{RoomID: "POLL01", UserID: "user-a"}).Error; err != nil {
		t.Fatalf("seed creator member failed: %v", err)
	}

	// 1. Before user-b joins, status reports member_count=1 and match=false
	statusReq1 := httptest.NewRequest(http.MethodGet, "/api/rooms/status?room_id=poll01", nil)
	statusReq1 = statusReq1.WithContext(context.WithValue(statusReq1.Context(), middleware.UserIDContextKey, "user-a"))
	statusW1 := httptest.NewRecorder()
	HandleRoomStatus(statusW1, statusReq1)

	if statusW1.Code != http.StatusOK {
		t.Fatalf("expected 200 OK from status, got %d: %s", statusW1.Code, statusW1.Body.String())
	}
	var statusResp1 struct {
		RoomID      string                         `json:"room_id"`
		MemberCount int64                          `json:"member_count"`
		Match       bool                           `json:"match"`
		Restaurant  *models.RecommendationResponse `json:"restaurant"`
	}
	if err := json.Unmarshal(statusW1.Body.Bytes(), &statusResp1); err != nil {
		t.Fatalf("unmarshal status 1 failed: %v", err)
	}
	if statusResp1.RoomID != "POLL01" || statusResp1.MemberCount != 1 || statusResp1.Match || statusResp1.Restaurant != nil {
		t.Fatalf("unexpected initial status: %+v", statusResp1)
	}

	// 2. user-a likes rest-a while alone -> no match
	swipeA := httptest.NewRequest(http.MethodPost, "/api/rooms/swipe", bytes.NewBufferString(`{"room_id":"POLL01","restaurant_id":"rest-a","action":"like"}`))
	swipeA = swipeA.WithContext(context.WithValue(swipeA.Context(), middleware.UserIDContextKey, "user-a"))
	swipeWA := httptest.NewRecorder()
	HandleRoomSwipe(swipeWA, swipeA)
	if swipeWA.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d", swipeWA.Code)
	}
	var swipeRespA struct {
		Match bool `json:"match"`
	}
	_ = json.Unmarshal(swipeWA.Body.Bytes(), &swipeRespA)
	if swipeRespA.Match {
		t.Fatalf("expected no match when only user-a has liked")
	}

	// 3. user-b joins the room
	joinReq := httptest.NewRequest(http.MethodPost, "/api/rooms/join", bytes.NewBufferString(`{"room_id":"POLL01"}`))
	joinReq = joinReq.WithContext(context.WithValue(joinReq.Context(), middleware.UserIDContextKey, "user-b"))
	joinW := httptest.NewRecorder()
	HandleRoomJoin(joinW, joinReq)
	if joinW.Code != http.StatusOK {
		t.Fatalf("expected 200 OK from join, got %d: %s", joinW.Code, joinW.Body.String())
	}

	// 4. Status now reports member_count=2, match=false
	statusReq2 := httptest.NewRequest(http.MethodGet, "/api/rooms/status?room_id=POLL01", nil)
	statusReq2 = statusReq2.WithContext(context.WithValue(statusReq2.Context(), middleware.UserIDContextKey, "user-a"))
	statusW2 := httptest.NewRecorder()
	HandleRoomStatus(statusW2, statusReq2)
	var statusResp2 struct {
		MemberCount int64 `json:"member_count"`
		Match       bool  `json:"match"`
	}
	_ = json.Unmarshal(statusW2.Body.Bytes(), &statusResp2)
	if statusResp2.MemberCount != 2 || statusResp2.Match {
		t.Fatalf("expected member_count=2 and match=false before user-b likes, got %+v", statusResp2)
	}

	// 5. user-a liking rest-a a second time still does NOT trigger a match
	swipeA2 := httptest.NewRequest(http.MethodPost, "/api/rooms/swipe", bytes.NewBufferString(`{"room_id":"POLL01","restaurant_id":"rest-a","action":"like"}`))
	swipeA2 = swipeA2.WithContext(context.WithValue(swipeA2.Context(), middleware.UserIDContextKey, "user-a"))
	swipeWA2 := httptest.NewRecorder()
	HandleRoomSwipe(swipeWA2, swipeA2)
	var swipeRespA2 struct {
		Match bool `json:"match"`
	}
	_ = json.Unmarshal(swipeWA2.Body.Bytes(), &swipeRespA2)
	if swipeRespA2.Match {
		t.Fatalf("duplicate like from user-a must not trigger a match")
	}

	// 6. user-b likes rest-a -> triggers match and persists MatchedRestaurantID
	swipeB := httptest.NewRequest(http.MethodPost, "/api/rooms/swipe", bytes.NewBufferString(`{"room_id":"POLL01","restaurant_id":"rest-a","action":"like"}`))
	swipeB = swipeB.WithContext(context.WithValue(swipeB.Context(), middleware.UserIDContextKey, "user-b"))
	swipeWB := httptest.NewRecorder()
	HandleRoomSwipe(swipeWB, swipeB)
	if swipeWB.Code != http.StatusOK {
		t.Fatalf("expected 200 OK from user-b swipe, got %d: %s", swipeWB.Code, swipeWB.Body.String())
	}
	var swipeRespB struct {
		Match      bool                           `json:"match"`
		Restaurant *models.RecommendationResponse `json:"restaurant"`
	}
	if err := json.Unmarshal(swipeWB.Body.Bytes(), &swipeRespB); err != nil {
		t.Fatalf("unmarshal user-b swipe failed: %v", err)
	}
	if !swipeRespB.Match || swipeRespB.Restaurant == nil || swipeRespB.Restaurant.ID != "rest-a" {
		t.Fatalf("expected match=true for rest-a, got %+v", swipeRespB)
	}

	var persistedRoom models.VibeRoom
	if err := database.DB.First(&persistedRoom, "id = ?", "POLL01").Error; err != nil {
		t.Fatalf("reload room failed: %v", err)
	}
	if persistedRoom.MatchedRestaurantID != "rest-a" {
		t.Fatalf("expected persisted MatchedRestaurantID='rest-a', got %q", persistedRoom.MatchedRestaurantID)
	}

	// 7. Earlier swiper (user-a) polls GET /api/rooms/status and receives match=true + sanitized restaurant
	statusReq3 := httptest.NewRequest(http.MethodGet, "/api/rooms/status?room_id=POLL01", nil)
	statusReq3 = statusReq3.WithContext(context.WithValue(statusReq3.Context(), middleware.UserIDContextKey, "user-a"))
	statusW3 := httptest.NewRecorder()
	HandleRoomStatus(statusW3, statusReq3)

	if statusW3.Code != http.StatusOK {
		t.Fatalf("expected 200 OK from post-match status, got %d: %s", statusW3.Code, statusW3.Body.String())
	}
	bodyStr := statusW3.Body.String()
	if strings.Contains(strings.ToLower(bodyStr), "key=") || strings.Contains(bodyStr, "AIzaSyPOLL_SECRET") {
		t.Fatalf("status response leaked secret key: %s", bodyStr)
	}
	var statusResp3 struct {
		RoomID      string                         `json:"room_id"`
		MemberCount int64                          `json:"member_count"`
		Match       bool                           `json:"match"`
		Restaurant  *models.RecommendationResponse `json:"restaurant"`
	}
	if err := json.Unmarshal(statusW3.Body.Bytes(), &statusResp3); err != nil {
		t.Fatalf("unmarshal post-match status failed: %v", err)
	}
	if !statusResp3.Match || statusResp3.MemberCount != 2 || statusResp3.Restaurant == nil {
		t.Fatalf("expected match=true, member_count=2, and restaurant, got %+v", statusResp3)
	}
	if statusResp3.Restaurant.ID != "rest-a" {
		t.Errorf("expected matched restaurant ID 'rest-a', got %q", statusResp3.Restaurant.ID)
	}
	wantURL := "/api/places/photo?name=places%2FChIJPolled%2Fphotos%2FPhotoPolled"
	if statusResp3.Restaurant.ImageURL != wantURL {
		t.Errorf("expected sanitized ImageURL %q, got %q", wantURL, statusResp3.Restaurant.ImageURL)
	}
}
