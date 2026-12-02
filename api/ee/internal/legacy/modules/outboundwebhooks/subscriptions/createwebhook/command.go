package createwebhook

import "github.com/kaitencloud/kaiten/api/ee/internal/legacy/modules/outboundwebhooks/subscriptions/schema"

// Command represents the command to create a webhook.
type Command struct {
	URL        string
	EventTypes []string
}

// NewCommand creates a new CreateWebhook command from the input.
func NewCommand(input *schema.CreateWebhookInput) *Command {
	return &Command{
		URL:        input.URL,
		EventTypes: input.EventTypes,
	}
}
