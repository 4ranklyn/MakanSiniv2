package handlers

import (
	"backend/database"
	"backend/middleware"
	"backend/models"
	"encoding/json"
	"log"
	"net/http"
	"time"

	"github.com/google/uuid"
)

// EnsureUserExists guarantees a matching row exists in the users table for the
// verified userID so foreign-keyed tables (such as swipe_histories) succeed.
func EnsureUserExists(userID string) error {
	if database.DB == nil || userID == "" {
		return nil
	}
	user := models.User{
		ID:        userID,
		Email:     userID + "@guest.makansini.local",
		Name:      "Guest",
		CreatedAt: time.Now(),
	}
	return database.DB.Where(models.User{ID: userID}).Attrs(user).FirstOrCreate(&user).Error
}

// HandleAuthSession issues a server-signed guest session JWT with a unique userID.
func HandleAuthSession(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusMethodNotAllowed)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Method not allowed"})
		return
	}

	userID := "guest_" + uuid.NewString()
	if err := EnsureUserExists(userID); err != nil {
		log.Printf("Failed to persist guest session user: %v\n", err)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Failed to create session"})
		return
	}

	token, expiresAt, err := middleware.IssueSessionToken(userID, middleware.DefaultSessionTTL)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Failed to issue session token"})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"token":      token,
		"user_id":    userID,
		"expires_at": expiresAt.Unix(),
	})
}
