package config

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strings"

	"github.com/joho/godotenv"
)

// Config holds the application configuration.
type Config struct {
	Port           string
	PlacesAPIKey   string
	VertexProject  string
	VertexRegion   string
	DBPath         string
	GeminiAPIKey   string
	AuthSecret     string
	AllowedOrigins []string
}

// DefaultAllowedOrigins returns the built-in CORS allowlist for local web dev
// and Capacitor Android/iOS WebView origins.
func DefaultAllowedOrigins() []string {
	return []string{
		"http://localhost:5173",
		"http://127.0.0.1:5173",
		"http://localhost:4173",
		"http://127.0.0.1:4173",
		"http://localhost:3000",
		"https://localhost",
		"capacitor://localhost",
	}
}

// ParseAllowedOrigins parses a comma-separated list of allowed origins.
// Wildcard "*" entries are ignored to prevent accidental open CORS.
// When raw is empty or yields no valid origins, DefaultAllowedOrigins is returned.
func ParseAllowedOrigins(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return DefaultAllowedOrigins()
	}

	parts := strings.Split(raw, ",")
	origins := make([]string, 0, len(parts))
	seen := make(map[string]struct{}, len(parts))

	for _, part := range parts {
		origin := strings.TrimRight(strings.TrimSpace(part), "/")
		if origin == "" || origin == "*" {
			continue
		}
		if _, exists := seen[origin]; !exists {
			seen[origin] = struct{}{}
			origins = append(origins, origin)
		}
	}

	if len(origins) == 0 {
		return DefaultAllowedOrigins()
	}
	return origins
}

// ServiceAccount is used to parse the GCP project_id from the service account credentials file.
type ServiceAccount struct {
	ProjectID string `json:"project_id"`
}

// AppConfig holds the global configuration state.
var AppConfig Config

// LoadConfig loads configuration from environment variables and .env file.
func LoadConfig() error {
	if err := godotenv.Load(); err != nil {
		log.Println("Note: .env file not found, reading from environment variables")
	}

	AppConfig.Port = os.Getenv("PORT")
	if AppConfig.Port == "" {
		AppConfig.Port = "8080"
	}

	AppConfig.PlacesAPIKey = os.Getenv("PLACES_API_KEY")
	if AppConfig.PlacesAPIKey == "" {
		return fmt.Errorf("PLACES_API_KEY environment variable is required")
	}

	AppConfig.DBPath = os.Getenv("DB_PATH")
	if AppConfig.DBPath == "" {
		AppConfig.DBPath = "makansini.db"
	}

	projectID := os.Getenv("VERTEX_PROJECT_ID")
	credsPath := os.Getenv("GOOGLE_APPLICATION_CREDENTIALS")

	if projectID == "" && credsPath != "" {
		id, err := GetProjectIDFromCredentials(credsPath)
		if err == nil {
			projectID = id
			log.Printf("Successfully auto-detected GCP Project ID from service account JSON: %s\n", projectID)
		} else {
			log.Printf("Warning: Failed to read project_id from service account file: %v. Will rely on ambient ADC project identification.", err)
		}
	}

	AppConfig.VertexProject = projectID
	AppConfig.VertexRegion = os.Getenv("VERTEX_LOCATION")
	if AppConfig.VertexRegion == "" {
		AppConfig.VertexRegion = "us-central1"
	}

	AppConfig.GeminiAPIKey = os.Getenv("GEMINI_API_KEY")
	if AppConfig.GeminiAPIKey == "" {
		AppConfig.GeminiAPIKey = AppConfig.PlacesAPIKey
	}

	AppConfig.AuthSecret = strings.TrimSpace(os.Getenv("AUTH_TOKEN_SECRET"))
	if AppConfig.AuthSecret == "" {
		AppConfig.AuthSecret = strings.TrimSpace(os.Getenv("JWT_SECRET"))
	}
	if AppConfig.AuthSecret == "" {
		randomBytes := make([]byte, 32)
		if _, err := rand.Read(randomBytes); err != nil {
			return fmt.Errorf("failed to generate ephemeral AUTH_TOKEN_SECRET: %w", err)
		}
		AppConfig.AuthSecret = hex.EncodeToString(randomBytes)
		log.Println("Warning: AUTH_TOKEN_SECRET not set; generated ephemeral signing key for this process")
	}

	AppConfig.AllowedOrigins = ParseAllowedOrigins(os.Getenv("CORS_ALLOWED_ORIGINS"))

	return nil
}

// GetProjectIDFromCredentials parses a service account JSON file to extract the project ID.
func GetProjectIDFromCredentials(path string) (string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	var sa ServiceAccount
	if err := json.Unmarshal(data, &sa); err != nil {
		return "", err
	}
	if sa.ProjectID == "" {
		return "", fmt.Errorf("project_id not found in service account json")
	}
	return sa.ProjectID, nil
}
