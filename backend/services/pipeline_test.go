package services

import (
	"backend/models"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIsValidPhotoResourceName(t *testing.T) {
	valid := []string{
		"places/ChIJN1t_tDeuEmsRUsoyG83frY4/photos/AUGGfZl_abc-123",
		"places/abc123/photos/def456",
		"places/A_B-1/photos/Z_9-0",
	}
	for _, name := range valid {
		if !IsValidPhotoResourceName(name) {
			t.Errorf("expected valid photo resource name %q to pass", name)
		}
	}

	invalid := []string{
		"",
		"places/../secret/photos/123",
		"places/abc/photos/../../etc/passwd",
		"places/abc/photos/123?key=evil",
		"places/abc/photos/123#frag",
		"places/abc/photos/123/extra",
		"https://places.googleapis.com/v1/places/abc/photos/123",
		"other/abc/photos/123",
		"places//photos/123",
		"places/abc/photos/",
		"places/abc/photos/123\n",
		"places/abc%2Fdef/photos/123",
	}
	for _, name := range invalid {
		if IsValidPhotoResourceName(name) {
			t.Errorf("expected invalid photo resource name %q to be rejected", name)
		}
	}
}

func TestSanitizeImageURL(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{
			name: "empty",
			in:   "",
			want: "",
		},
		{
			name: "legacy_places_media_url_with_key",
			in:   "https://places.googleapis.com/v1/places/ChIJ123/photos/Photo_456/media?maxHeightPx=800&maxWidthPx=800&key=AIzaSySECRET",
			want: "/api/places/photo?name=places%2FChIJ123%2Fphotos%2FPhoto_456",
		},
		{
			name: "already_proxied_url",
			in:   "/api/places/photo?name=places%2FChIJ123%2Fphotos%2FPhoto_456",
			want: "/api/places/photo?name=places%2FChIJ123%2Fphotos%2FPhoto_456",
		},
		{
			name: "other_url_strips_key_param",
			in:   "https://cdn.example.com/photo.jpg?size=large&key=SUPER_SECRET&v=1",
			want: "https://cdn.example.com/photo.jpg?size=large&v=1",
		},
		{
			name: "other_url_strips_uppercase_key_param",
			in:   "https://cdn.example.com/photo.jpg?KEY=SUPER_SECRET",
			want: "https://cdn.example.com/photo.jpg",
		},
		{
			name: "clean_external_url_unchanged",
			in:   "https://cdn.example.com/photo.jpg",
			want: "https://cdn.example.com/photo.jpg",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := SanitizeImageURL(tc.in)
			if got != tc.want {
				t.Errorf("SanitizeImageURL(%q) = %q, want %q", tc.in, got, tc.want)
			}
			if strings.Contains(strings.ToLower(got), "key=") {
				t.Errorf("SanitizeImageURL(%q) leaked key= in %q", tc.in, got)
			}
		})
	}
}

func TestRunRecommendationPipeline_UsesPhotoProxyAndNeverLeaksKey(t *testing.T) {
	const secretAPIKey = "AIzaSyTEST_SECRET_DO_NOT_LEAK"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("X-Goog-Api-Key"); got != secretAPIKey {
			t.Errorf("expected X-Goog-Api-Key=%q, got %q", secretAPIKey, got)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"places": [
				{
					"id": "place-1",
					"displayName": {"text": "Warung Soto Mantap"},
					"rating": 4.7,
					"formattedAddress": "Jl. Slamet Riyadi No. 1",
					"location": {"latitude": -7.5595, "longitude": 110.8565},
					"googleMapsUri": "https://maps.google.com/?cid=1",
					"photos": [{"name": "places/ChIJ123_abc/photos/Photo_456-xyz"}]
				},
				{
					"id": "place-2",
					"displayName": {"text": "Bakso Tanpa Foto"},
					"rating": 4.4,
					"formattedAddress": "Jl. Ir. Sutami No. 2",
					"location": {"latitude": -7.5600, "longitude": 110.8570},
					"googleMapsUri": "https://maps.google.com/?cid=2",
					"photos": []
				}
			]
		}`))
	}))
	defer srv.Close()

	prevSearchURL := placesSearchURL
	prevExtract := extractTagsFunc
	prevRerank := rerankPlacesFunc
	placesSearchURL = srv.URL
	extractTagsFunc = func(ctx context.Context, craving, tasteProfile, lang string) (string, error) {
		return "soto, hangat", nil
	}
	rerankPlacesFunc = func(ctx context.Context, candidates []models.PlaceCandidate, rawCraving, tasteProfile, lang string) map[string]float64 {
		scores := make(map[string]float64, len(candidates))
		for _, c := range candidates {
			scores[c.Item.ID] = 8.0
		}
		return scores
	}
	defer func() {
		placesSearchURL = prevSearchURL
		extractTagsFunc = prevExtract
		rerankPlacesFunc = prevRerank
	}()

	results, err := RunRecommendationPipeline(context.Background(), "soto hangat", -7.5595, 110.8565, "", 5.0, nil, secretAPIKey, "id")
	if err != nil {
		t.Fatalf("RunRecommendationPipeline failed: %v", err)
	}
	if len(results) != 2 {
		t.Fatalf("expected 2 results, got %d", len(results))
	}

	rawJSON, err := json.Marshal(results)
	if err != nil {
		t.Fatalf("json.Marshal failed: %v", err)
	}
	body := string(rawJSON)
	if strings.Contains(strings.ToLower(body), "key=") {
		t.Fatalf("pipeline response must not contain key=: %s", body)
	}
	if strings.Contains(body, secretAPIKey) {
		t.Fatalf("pipeline response must not contain API key: %s", body)
	}

	wantPhotoURL := "/api/places/photo?name=places%2FChIJ123_abc%2Fphotos%2FPhoto_456-xyz"
	if results[0].ImageURL != wantPhotoURL {
		t.Errorf("expected ImageURL %q, got %q", wantPhotoURL, results[0].ImageURL)
	}
	if results[1].ImageURL != "" {
		t.Errorf("expected empty ImageURL for place without photos, got %q", results[1].ImageURL)
	}
}
