package background

import (
	"context"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestTracker_WaitBlocksUntilAllGoroutinesFinish(t *testing.T) {
	tr := NewTracker()
	var completed atomic.Int32

	for range 5 {
		tr.Go(func() {
			time.Sleep(20 * time.Millisecond)
			completed.Add(1)
		})
	}

	err := tr.Wait(t.Context())

	assert.NoError(t, err)
	assert.Equal(t, int32(5), completed.Load())
}

func TestTracker_WaitReturnsWhenNothingWasTracked(t *testing.T) {
	tr := NewTracker()

	err := tr.Wait(t.Context())

	assert.NoError(t, err)
}

func TestTracker_WaitReturnsContextErrorOnDeadline(t *testing.T) {
	tr := NewTracker()
	block := make(chan struct{})
	t.Cleanup(func() { close(block) })

	tr.Go(func() {
		<-block // never finishes within the test's deadline
	})

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Millisecond)
	defer cancel()

	err := tr.Wait(ctx)

	assert.ErrorIs(t, err, context.DeadlineExceeded)
}
