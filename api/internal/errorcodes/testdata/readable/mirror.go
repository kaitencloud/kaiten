package readable

import (
	"github.com/kaitencloud/kaiten/api/internal/modules/publicsdk/sessions"
)

// A session route answers a Core operation's refusals under its own name.
func mirrored(err error) error {
	for _, core := range []string{"Readable"} {
		err = sessions.Rename(err, core, "ReadableSession")
	}
	return sessions.Rename(err, "ReadableSession", "ReadableSessionTwice")
}
