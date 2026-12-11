package handlers

import (
	"backend/config"
	"backend/services"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net/http"
	"strings"
	"time"
)

const (
	maxPhotoResponseBytes = 10 * 1024 * 1024 // 10 MiB
	maxPhotoRedirects     = 5
)

var (
	placesPhotoBaseURL = "https://places.googleapis.com/v1"
	photoHTTPClient    = &http.Client{
		Timeout: 15 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= maxPhotoRedirects {
				return errors.New("stopped after too many redirects")
			}
			// Never forward X-Goog-Api-Key across hosts (e.g. redirect to lh3.googleusercontent.com).
			if len(via) > 0 && !strings.EqualFold(req.URL.Host, via[0].URL.Host) {
				req.Header.Del("X-Goog-Api-Key")
			}
			return nil
		},
	}

	allowedPhotoContentTypes = map[string]bool{
		"image/jpeg": true,
		"image/jpg":  true,
		"image/png":  true,
		"image/webp": true,
		"image/gif":  true,
		"image/avif": true,
	}
)

// HandlePlacePhoto proxies Google Places photo media server-side so PLACES_API_KEY
// is never exposed to clients.
func HandlePlacePhoto(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusMethodNotAllowed)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Method not allowed"})
		return
	}

	photoName := r.URL.Query().Get("name")
	if !services.IsValidPhotoResourceName(photoName) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Invalid photo resource name"})
		return
	}

	apiKey := strings.TrimSpace(config.AppConfig.PlacesAPIKey)
	if apiKey == "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Photo proxy is not configured"})
		return
	}

	upstreamURL := fmt.Sprintf("%s/%s/media?maxHeightPx=800&maxWidthPx=800", strings.TrimRight(placesPhotoBaseURL, "/"), photoName)
	upstreamReq, err := http.NewRequestWithContext(r.Context(), http.MethodGet, upstreamURL, nil)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Failed to build upstream photo request"})
		return
	}
	upstreamReq.Header.Set("X-Goog-Api-Key", apiKey)

	resp, err := photoHTTPClient.Do(upstreamReq)
	if err != nil {
		log.Printf("[PhotoProxy] Upstream fetch failed for %q: %v\n", photoName, err)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadGateway)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Failed to fetch place photo"})
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Photo not found"})
		return
	}
	if resp.StatusCode != http.StatusOK {
		log.Printf("[PhotoProxy] Upstream returned status %d for %q\n", resp.StatusCode, photoName)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadGateway)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Upstream photo service error"})
		return
	}

	mediaType, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if err != nil || !allowedPhotoContentTypes[strings.ToLower(mediaType)] {
		log.Printf("[PhotoProxy] Rejected unexpected Content-Type %q for %q\n", resp.Header.Get("Content-Type"), photoName)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadGateway)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Unsupported upstream media type"})
		return
	}

	w.Header().Set("Content-Type", strings.ToLower(mediaType))
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)

	if _, err := io.Copy(w, io.LimitReader(resp.Body, maxPhotoResponseBytes)); err != nil {
		log.Printf("[PhotoProxy] Error streaming photo %q: %v\n", photoName, err)
	}
}
