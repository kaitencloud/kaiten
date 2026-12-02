package updatewebhook

import "github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"

// Command represents the command to update a webhook.
type Command struct {
	URL        string
	EventTypes []string
}

// NewCommand creates a new UpdateWebhook command from the input.
func NewCommand(input *schema.UpdateWebhookInput) *Command {
	return &Command{
		URL:        input.URL,
		EventTypes: input.EventTypes,
	}
}
