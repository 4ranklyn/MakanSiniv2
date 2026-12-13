package services

import (
	"net/url"
	"regexp"
	"strings"
)

var (
	// photoResourceNameRegex strictly matches Google Places API (New) photo resource names:
	// places/<place_id>/photos/<photo_id>
	photoResourceNameRegex = regexp.MustCompile(`^places/[A-Za-z0-9_-]+/photos/[A-Za-z0-9_-]+$`)

	// legacyPlacesMediaPathRegex extracts the photo resource name from legacy Places media paths:
	// /v1/places/<place_id>/photos/<photo_id>/media
	legacyPlacesMediaPathRegex = regexp.MustCompile(`^/v1/(places/[A-Za-z0-9_-]+/photos/[A-Za-z0-9_-]+)/media$`)
)

// IsValidPhotoResourceName reports whether name strictly matches
// ^places/[A-Za-z0-9_-]+/photos/[A-Za-z0-9_-]+$.
func IsValidPhotoResourceName(name string) bool {
	return photoResourceNameRegex.MatchString(name)
}

// BuildPhotoProxyURL returns the relative backend proxy path for a valid Google Places
// photo resource name, or an empty string if the name is invalid.
func BuildPhotoProxyURL(photoName string) string {
	if !IsValidPhotoResourceName(photoName) {
		return ""
	}
	return "/api/places/photo?name=" + url.QueryEscape(photoName)
}

// SanitizeImageURL ensures no API key query parameter is ever returned to clients.
// Legacy Google Places media URLs are converted to the backend photo proxy path;
// any other URL has its "key" query parameter stripped.
func SanitizeImageURL(rawURL string) string {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return ""
	}

	parsed, err := url.Parse(trimmed)
	if err != nil {
		if strings.Contains(strings.ToLower(trimmed), "key=") {
			return ""
		}
		return trimmed
	}

	// Convert legacy Google Places media URLs into relative proxy URLs.
	if strings.EqualFold(parsed.Host, "places.googleapis.com") {
		if matches := legacyPlacesMediaPathRegex.FindStringSubmatch(parsed.Path); len(matches) == 2 {
			return BuildPhotoProxyURL(matches[1])
		}
	}

	// Strip any "key" query parameter (case-insensitive) from any URL.
	if parsed.RawQuery != "" {
		q := parsed.Query()
		removed := false
		for k := range q {
			if strings.EqualFold(k, "key") {
				q.Del(k)
				removed = true
			}
		}
		if removed {
			parsed.RawQuery = q.Encode()
		}
	}

	sanitized := parsed.String()
	if strings.Contains(strings.ToLower(sanitized), "key=") {
		return ""
	}
	return sanitized
}
