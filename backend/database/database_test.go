package database

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestInitDB_WALBusyTimeoutAndCreatedAtIndex(t *testing.T) {
	prevDB := DB
	dbPath := filepath.Join(t.TempDir(), "wal_test.db")
	db, err := InitDB(dbPath)
	if err != nil {
		t.Fatalf("InitDB failed: %v", err)
	}
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
		DB = prevDB
	})

	var journalMode string
	if err := db.Raw("PRAGMA journal_mode").Scan(&journalMode).Error; err != nil {
		t.Fatalf("failed to query journal_mode: %v", err)
	}
	if strings.ToLower(journalMode) != "wal" {
		t.Errorf("expected journal_mode=wal, got %q", journalMode)
	}

	var busyTimeout int
	if err := db.Raw("PRAGMA busy_timeout").Scan(&busyTimeout).Error; err != nil {
		t.Fatalf("failed to query busy_timeout: %v", err)
	}
	if busyTimeout != 5000 {
		t.Errorf("expected busy_timeout=5000, got %d", busyTimeout)
	}

	type indexRow struct {
		Name string `gorm:"column:name"`
	}
	var indexes []indexRow
	if err := db.Raw("PRAGMA index_list('community_posts')").Scan(&indexes).Error; err != nil {
		t.Fatalf("failed to query index_list: %v", err)
	}
	foundCreatedAtIndex := false
	for _, idx := range indexes {
		if strings.Contains(idx.Name, "created_at") {
			foundCreatedAtIndex = true
			break
		}
	}
	if !foundCreatedAtIndex {
		t.Errorf("expected an index on community_posts.created_at, got indexes: %+v", indexes)
	}
}
