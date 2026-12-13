package services

import (
	"backend/models"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestComputeSearchRadiusMeters(t *testing.T) {
	cases := []struct {
		name       string
		distanceKm float64
		wantMeters float64
	}{
		{"2km", 2, 2000},
		{"5km", 5, 5000},
		{"10km", 10, 10000},
		{"15km", 15, 15000},
		{"below_min_clamped_to_1000", 0.25, 1000},
		{"above_max_clamped_to_50000", 80, 50000},
		{"zero_uses_default_fallback", 0, 10000},
		{"negative_uses_default_fallback", -3, 10000},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ComputeSearchRadiusMeters(tc.distanceKm); got != tc.wantMeters {
				t.Errorf("ComputeSearchRadiusMeters(%v) = %v, want %v", tc.distanceKm, got, tc.wantMeters)
			}
		})
	}
}

func TestSearchPlacesNearby_RadiusPayload(t *testing.T) {
	cases := []struct {
		name       string
		distanceKm float64
		wantRadius float64
	}{
		{"2km_to_2000m", 2, 2000},
		{"10km_to_10000m", 10, 10000},
		{"15km_to_15000m", 15, 15000},
		{"clamps_low_to_1000m", 0.5, 1000},
		{"clamps_high_to_50000m", 100, 50000},
		{"fallback_when_non_positive", 0, 10000},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var captured models.PlacesSearchRequest
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if err := json.NewDecoder(r.Body).Decode(&captured); err != nil {
					t.Errorf("failed to decode request body: %v", err)
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"places":[]}`))
			}))
			defer srv.Close()

			prevURL := placesSearchURL
			placesSearchURL = srv.URL
			defer func() { placesSearchURL = prevURL }()

			_, err := SearchPlacesNearby(context.Background(), "test-key", "soto", -6.2, 106.8, tc.distanceKm, nil)
			if err != nil {
				t.Fatalf("SearchPlacesNearby failed: %v", err)
			}
			if captured.LocationBias.Circle.Radius != tc.wantRadius {
				t.Errorf("expected LocationBias.Circle.Radius=%v, got %v", tc.wantRadius, captured.LocationBias.Circle.Radius)
			}
		})
	}
}
