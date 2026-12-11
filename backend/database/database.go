package database

import (
	"log"
	"backend/models"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

// DB is the global database instance
var DB *gorm.DB

// InitDB initializes the SQLite database with foreign keys and runs automigrations
func InitDB(dbPath string) (*gorm.DB, error) {
	log.Printf("Connecting to SQLite database at: %s\n", dbPath)
	var err error
	DB, err = gorm.Open(sqlite.Open(dbPath+"?_pragma=foreign_keys(1)"), &gorm.Config{})
	if err != nil {
		return nil, err
	}

	log.Println("Running AutoMigrations...")
	if err = DB.AutoMigrate(
		&models.User{},
		&models.SwipeHistory{},
		&models.VibeRoom{},
		&models.RoomMember{},
		&models.RoomSwipe{},
		&models.CommunityPost{},
		&models.PostComment{},
	); err != nil {
		return nil, err
	}

	log.Println("Database initialization complete.")

	return DB, nil
}
