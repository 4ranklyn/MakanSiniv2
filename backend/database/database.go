package database

import (
	"backend/models"
	"log"
	"strings"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

// DB is the global database instance
var DB *gorm.DB

// InitDB initializes the SQLite database with foreign keys, WAL mode, busy timeout, and runs automigrations
func InitDB(dbPath string) (*gorm.DB, error) {
	log.Printf("Connecting to SQLite database at: %s\n", dbPath)
	sep := "?"
	if strings.Contains(dbPath, "?") {
		sep = "&"
	}
	dsn := dbPath + sep + "_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)"
	var err error
	DB, err = gorm.Open(sqlite.Open(dsn), &gorm.Config{})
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
