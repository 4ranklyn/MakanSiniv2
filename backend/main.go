package main

import (
	"backend/config"
	"backend/database"
	"backend/handlers"
	"backend/middleware"
	"backend/services"
	"context"
	"log"
	"net/http"
	"time"
)

func main() {
	log.Println("Starting MakanSini Backend Server...")

	// 1. Load config
	if err := config.LoadConfig(); err != nil {
		log.Fatalf("Fatal: Failed to load config: %v", err)
	}

	// 2. Initialize Database
	_, err := database.InitDB(config.AppConfig.DBPath)
	if err != nil {
		log.Fatalf("Fatal: Failed to initialize SQLite database: %v", err)
	}

	// 3. Initialize Google GenAI Client
	ctx := context.Background()
	err = services.InitGenAIClient(ctx, config.AppConfig.GeminiAPIKey, config.AppConfig.VertexProject, config.AppConfig.VertexRegion)
	if err != nil {
		log.Fatalf("Fatal: Failed to initialize Google GenAI Client: %v", err)
	}

	// 4. Setup Rate Limiters
	// Paid/expensive AI & Places endpoints: 10 requests/min (burst 10)
	expensiveLimiter := middleware.NewRateLimiter(10.0/60.0, 10)
	// Write endpoints (swipes, room joins, community posts/comments): 30 requests/min (burst 30)
	writeLimiter := middleware.NewRateLimiter(30.0/60.0, 30)
	// Session issuance endpoint: 15 requests/min per IP (burst 15)
	authSessionLimiter := middleware.NewRateLimiter(15.0/60.0, 15)
	// Photo proxy endpoint: 60 requests/min per IP (burst 60) for <img> loads
	photoLimiter := middleware.NewRateLimiter(60.0/60.0, 60)
	// Room status polling endpoint: 120 requests/min (burst 120) to support 2.5s polling across shared Wi-Fi
	roomStatusLimiter := middleware.NewRateLimiter(120.0/60.0, 120)

	limitExpensive := middleware.RateLimitMiddleware(expensiveLimiter)
	limitWrite := middleware.RateLimitMiddleware(writeLimiter)
	limitWriteMethods := middleware.WriteRateLimitMiddleware(writeLimiter)
	limitAuthSession := middleware.RateLimitMiddleware(authSessionLimiter)
	limitPhoto := middleware.RateLimitMiddleware(photoLimiter)
	limitRoomStatus := middleware.RateLimitMiddleware(roomStatusLimiter)

	// 5. Setup Routes
	http.HandleFunc("/api/auth/session", middleware.EnableCORS(limitAuthSession(handlers.HandleAuthSession)))
	http.HandleFunc("/api/places/photo", middleware.EnableCORS(limitPhoto(handlers.HandlePlacePhoto)))
	http.HandleFunc("/api/recommendations", middleware.EnableCORS(middleware.AuthMiddleware(limitExpensive(handlers.HandleRecommendations))))
	http.HandleFunc("/api/history/swipe", middleware.EnableCORS(middleware.AuthMiddleware(limitWrite(handlers.HandleSwipeHistory))))
	http.HandleFunc("/api/rooms/create", middleware.EnableCORS(middleware.AuthMiddleware(limitExpensive(handlers.HandleRoomCreate))))
	http.HandleFunc("/api/rooms/join", middleware.EnableCORS(middleware.AuthMiddleware(limitWrite(handlers.HandleRoomJoin))))
	http.HandleFunc("/api/rooms/swipe", middleware.EnableCORS(middleware.AuthMiddleware(limitWrite(handlers.HandleRoomSwipe))))
	http.HandleFunc("/api/rooms/status", middleware.EnableCORS(middleware.AuthMiddleware(limitRoomStatus(handlers.HandleRoomStatus))))
	http.HandleFunc("/api/community/posts", middleware.EnableCORS(middleware.AuthWriteMiddleware(limitWriteMethods(handlers.HandleCommunityPosts))))
	http.HandleFunc("/api/community/posts/{id}/comments", middleware.EnableCORS(middleware.AuthWriteMiddleware(limitWriteMethods(handlers.HandleCommunityPostComments))))
	http.HandleFunc("/api/community/trends", middleware.EnableCORS(middleware.AuthMiddleware(limitExpensive(handlers.HandleCommunityTrends))))

	// 6. Start Server
	// WAJIB menggunakan "0.0.0.0" agar router Cloud Run bisa menembus masuk ke dalam kontainer Go
	srv := &http.Server{
		Addr:              "0.0.0.0:" + config.AppConfig.Port,
		Handler:           nil,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	log.Printf("Server listening on port %s...\n", config.AppConfig.Port)
	if err := srv.ListenAndServe(); err != nil {
		log.Fatalf("Fatal: Server failed to start: %v", err)
	}
}
