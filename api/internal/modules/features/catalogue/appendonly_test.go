package catalogue

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

// historyWrite matches a statement that writes feature_history.
var historyWrite = regexp.MustCompile(`(?i)\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|MERGE\s+INTO)\s+(ONLY\s+)?"?feature_history"?(\s|\(|$)`)

// sqlComment is a comment to the end of its line.
var sqlComment = regexp.MustCompile(`--[^\n]*`)

// The history is append-only by convention, not by trigger: InsertFeatureHistory
// is the one statement of the module that writes feature_history, and no
// query updates or deletes an entry. The CASCADE from a deleted Feature and
// the SET NULL from a deleted Release are the only other changes, and
// neither is a query of this module.
func TestOnlyInsertFeatureHistoryWritesTheHistory(t *testing.T) {
	files, err := filepath.Glob(filepath.Join("..", "infrastructure", "db", "queries", "*.sql"))
	require.NoError(t, err)
	require.NotEmpty(t, files, "found no query files: the glob is stale")

	var writers []string
	for _, file := range files {
		content, err := os.ReadFile(file)
		require.NoError(t, err)
		queries := strings.Split(string(content), "-- name: ")
		for _, query := range queries[1:] {
			name := strings.Fields(query)[0]
			if historyWrite.MatchString(sqlComment.ReplaceAllString(query, "")) {
				writers = append(writers, name)
			}
		}
	}
	require.Equal(t, []string{"InsertFeatureHistory"}, writers)
}

// The guard above is only as good as its pattern: it must see each kind of
// write, however spelled, and nothing in a comment.
func TestHistoryWriteSeesEveryWrite(t *testing.T) {
	for _, statement := range []string{
		"INSERT INTO feature_history (id) VALUES ($1)",
		`insert into "feature_history"(id) values ($1)`,
		"UPDATE feature_history SET note = NULL",
		"UPDATE ONLY feature_history h SET note = NULL",
		"DELETE FROM feature_history WHERE id = $1",
		"DELETE\nFROM feature_history\nWHERE id = $1",
		"MERGE INTO feature_history h USING x ON true WHEN MATCHED THEN DELETE",
	} {
		require.True(t, historyWrite.MatchString(statement), statement)
	}
	for _, statement := range []string{
		"UPDATE feature f SET name = $1",
		"DELETE FROM feature WHERE id = $1",
		"SELECT * FROM feature_history h",
		sqlComment.ReplaceAllString("SELECT 1 -- nothing ever does UPDATE feature_history", ""),
	} {
		require.False(t, historyWrite.MatchString(statement), statement)
	}
}
