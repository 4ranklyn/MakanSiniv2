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
		t.Fatalf("seed member failed: %v", err)
	}

	reqBody := bytes.NewBufferString(`{"room_id":"MTCH01","restaurant_id":"rest-match","action":"like"}`)
	req := httptest.NewRequest(http.MethodPost, "/api/rooms/swipe", reqBody)
	req = req.WithContext(context.WithValue(req.Context(), middleware.UserIDContextKey, "user-1"))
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
