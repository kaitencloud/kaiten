package usageledger

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestPurgeCutoff(t *testing.T) {
	now := time.Date(2027, 5, 20, 13, 0, 0, 0, time.UTC)
	wholeMonth := time.Date(2025, 11, 1, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name            string
		external        bool
		ceiling, months int
		horizon         time.Duration
		want            time.Time
	}{
		{"legacy leaves ceiling to dropping", false, 18, 18, 0, time.Time{}},
		{"external respects whole-month boundary", true, 18, 18, 0, wholeMonth},
		{"external keeps the effective ceiling for longer windows", true, 12, 24, 0, wholeMonth},
		{"unlimited is never capped", true, 18, 0, 0, time.Time{}},
		{"no ceiling means precise cutoff", true, 0, 18, 0, now.AddDate(0, -18, 0)},
		{"shorter window keeps precise cutoff", true, 18, 3, 0, now.AddDate(0, -3, 0)},
		{"idempotency on a shorter licensed window", true, 18, 1, 60 * 24 * time.Hour, now.Add(-60 * 24 * time.Hour)},
		{"idempotency on ceiling replacement", true, 18, 18, 600 * 24 * time.Hour, now.Add(-600 * 24 * time.Hour)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := Config{
				ExternalPartitions: tc.external,
				Settings: Settings{
					RetentionMonths:    18,
					MaxRetentionMonths: tc.ceiling,
					IdempotencyWindow:  tc.horizon,
				},
			}
			cutoff, purge := c.purgeCutoff(now, tc.months)
			require.Equal(t, !tc.want.IsZero(), purge)
			require.Equal(t, tc.want, cutoff)
		})
	}
}
