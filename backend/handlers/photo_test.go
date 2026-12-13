package handlers

import (
	"backend/config"
	"bytes"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestHandlePlacePhoto_ProxiesValidPhotoWithHeaderAndCacheControl(t *testing.T) {
	const testAPIKey = "AIzaSyPROXY_SECRET_KEY"
	fakeJPEG := []byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 'J', 'F', 'I', 'F'}

	var gotPath, gotQuery, gotAPIKeyHeader string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotQuery = r.URL.RawQuery
		gotAPIKeyHeader = r.Header.Get("X-Goog-Api-Key")
		w.Header().Set("Content-Type", "image/jpeg")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(fakeJPEG)
	}))
	defer upstream.Close()

	prevBase := placesPhotoBaseURL
	prevKey := config.AppConfig.PlacesAPIKey
	placesPhotoBaseURL = upstream.URL + "/v1"
	config.AppConfig.PlacesAPIKey = testAPIKey
	defer func() {
		placesPhotoBaseURL = prevBase
		config.AppConfig.PlacesAPIKey = prevKey
	}()

	photoName := "places/ChIJN1t_tDeuEmsRUsoyG83frY4/photos/AUGGfZl_abc-123"
	req := httptest.NewRequest(http.MethodGet, "/api/places/photo?name="+url.QueryEscape(photoName), nil)
	w := httptest.NewRecorder()

	HandlePlacePhoto(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d: %s", w.Code, w.Body.String())
	}
	if gotPath != "/v1/"+photoName+"/media" {
		t.Errorf("unexpected upstream path: got %q", gotPath)
	}
	if gotQuery != "maxHeightPx=800&maxWidthPx=800" {
		t.Errorf("unexpected upstream query: got %q", gotQuery)
	}
	if gotAPIKeyHeader != testAPIKey {
		t.Errorf("expected X-Goog-Api-Key=%q, got %q", testAPIKey, gotAPIKeyHeader)
	}
	if strings.Contains(gotQuery, "key=") {
		t.Errorf("API key must not be sent in upstream query string: %q", gotQuery)
	}
	if ct := w.Header().Get("Content-Type"); ct != "image/jpeg" {
		t.Errorf("expected Content-Type image/jpeg, got %q", ct)
	}
	if cc := w.Header().Get("Cache-Control"); cc != "public, max-age=86400" {
		t.Errorf("expected Cache-Control 'public, max-age=86400', got %q", cc)
	}
	if !bytes.Equal(w.Body.Bytes(), fakeJPEG) {
		t.Errorf("proxied image bytes mismatch")
	}
	if strings.Contains(w.Body.String(), testAPIKey) {
		t.Errorf("response body must never contain API key")
	}
}

func TestHandlePlacePhoto_StripsAPIKeyOnCrossHostRedirect(t *testing.T) {
	const testAPIKey = "AIzaSyREDIRECT_SECRET_KEY"
	fakePNG := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}

	var cdnSawKey string
	cdn := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cdnSawKey = r.Header.Get("X-Goog-Api-Key")
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(fakePNG)
	}))
	defer cdn.Close()

	placesAPI := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Goog-Api-Key") != testAPIKey {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		http.Redirect(w, r, cdn.URL+"/image.png", http.StatusFound)
	}))
	defer placesAPI.Close()

	prevBase := placesPhotoBaseURL
	prevKey := config.AppConfig.PlacesAPIKey
	placesPhotoBaseURL = placesAPI.URL + "/v1"
	config.AppConfig.PlacesAPIKey = testAPIKey
	defer func() {
		placesPhotoBaseURL = prevBase
		config.AppConfig.PlacesAPIKey = prevKey
	}()

	req := httptest.NewRequest(http.MethodGet, "/api/places/photo?name="+url.QueryEscape("places/abc/photos/xyz"), nil)
	w := httptest.NewRecorder()
	HandlePlacePhoto(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 OK after redirect, got %d: %s", w.Code, w.Body.String())
	}
	if cdnSawKey != "" {
		t.Errorf("expected X-Goog-Api-Key to be stripped on cross-host redirect, but CDN received %q", cdnSawKey)
	}
	if !bytes.Equal(w.Body.Bytes(), fakePNG) {
		t.Errorf("proxied PNG bytes mismatch")
	}
}

func TestHandlePlacePhoto_RejectsInvalidAndSSRFNames(t *testing.T) {
	upstreamCalled := false
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCalled = true
		w.WriteHeader(http.StatusOK)
	}))
	defer upstream.Close()

	prevBase := placesPhotoBaseURL
	prevKey := config.AppConfig.PlacesAPIKey
	placesPhotoBaseURL = upstream.URL + "/v1"
	config.AppConfig.PlacesAPIKey = "test-key"
	defer func() {
		placesPhotoBaseURL = prevBase
		config.AppConfig.PlacesAPIKey = prevKey
	}()

	invalidNames := []string{
		"",
		"../etc/passwd",
		"places/../secret/photos/123",
		"places/abc/photos/../../secret",
		"places/abc/photos/123?key=evil",
		"places/abc/photos/123&maxWidthPx=99999",
		"places/abc/photos/123#fragment",
		"https://evil.example.com/places/abc/photos/123",
		"http://169.254.169.254/latest/meta-data/",
		"other/abc/photos/123",
		"places/abc/photos/123/extra",
		"places/abc/photos/123\n",
	}

	for _, name := range invalidNames {
		t.Run("rejects_"+name, func(t *testing.T) {
			target := "/api/places/photo"
			if name != "" {
				target += "?name=" + url.QueryEscape(name)
			}
			req := httptest.NewRequest(http.MethodGet, target, nil)
			w := httptest.NewRecorder()
			HandlePlacePhoto(w, req)

			if w.Code != http.StatusBadRequest {
				t.Errorf("name=%q: expected 400 Bad Request, got %d (%s)", name, w.Code, w.Body.String())
			}
		})
	}

	if upstreamCalled {
		t.Fatalf("upstream must never be called for invalid photo resource names")
	}
}

func TestHandlePlacePhoto_RejectsUnsafeContentTypeAndBadMethods(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/svg+xml")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`<svg onload="alert(1)"/>`))
	}))
	defer upstream.Close()

	prevBase := placesPhotoBaseURL
	prevKey := config.AppConfig.PlacesAPIKey
	placesPhotoBaseURL = upstream.URL + "/v1"
	config.AppConfig.PlacesAPIKey = "test-key"
	defer func() {
		placesPhotoBaseURL = prevBase
		config.AppConfig.PlacesAPIKey = prevKey
	}()

	t.Run("rejects_svg_xss_content_type", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/places/photo?name="+url.QueryEscape("places/abc/photos/xyz"), nil)
		w := httptest.NewRecorder()
		HandlePlacePhoto(w, req)
		if w.Code != http.StatusBadGateway {
			t.Errorf("expected 502 Bad Gateway for image/svg+xml, got %d", w.Code)
		}
	})

	t.Run("rejects_post_method", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/api/places/photo?name="+url.QueryEscape("places/abc/photos/xyz"), nil)
		w := httptest.NewRecorder()
		HandlePlacePhoto(w, req)
		if w.Code != http.StatusMethodNotAllowed {
			t.Errorf("expected 405 Method Not Allowed, got %d", w.Code)
		}
	})
}
