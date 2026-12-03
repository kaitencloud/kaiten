package callback

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/kaitencloud/kaiten/api/ee/internal/outboundwebhooks/delivery"
	"github.com/kaitencloud/kaiten/api/pkg/debezium"
)

var errEvent = errors.New("unrecognized or ambiguous EE CDC event")

func parseEvent(body []byte, expected RouteBinding) (delivery.Work, error) {
	if !utf8.Valid(body) {
		return delivery.Work{}, errEvent
	}
	ce, err := object(body)
	if err != nil || text(ce["specversion"]) != "1.0" || !id(text(ce["id"])) || !id(text(ce["source"])) ||
		!id(text(ce["type"])) || text(ce["type"]) == debezium.HeartbeatType || ce["data_base64"] != nil ||
		text(ce["pubsubname"]) != expected.Component || text(ce["topic"]) != expected.Topic {
		return delivery.Work{}, errEvent
	}
	cdc, err := object(ce["data"])
	if err != nil {
		return delivery.Work{}, errEvent
	}
	row, err := object(cdc["payload"])
	if err != nil {
		return delivery.Work{}, errEvent
	}
	dataColumn := "payload"
	if row["after"] != nil {
		// Do not choose one interpretation of a hybrid raw/routed record.
		for _, f := range []string{"payload", "data", "id", "organization_id", "event_name", "event_type"} {
			if row[f] != nil {
				return delivery.Work{}, errEvent
			}
		}
		row, err = object(row["after"])
		if err != nil || row["payload"] != nil || row["after"] != nil {
			return delivery.Work{}, errEvent
		}
		dataColumn = "data"
	} else if row["data"] != nil {
		return delivery.Work{}, errEvent
	}
	out := delivery.EventEvidence{
		ID:             text(row["id"]),
		OrganizationID: text(row["organization_id"]),
		EventName:      text(row["event_name"]),
		EventType:      text(row["event_type"]),
		Data:           text(row[dataColumn]),
	}
	org, err := uuid.Parse(out.OrganizationID)
	if err != nil || org == uuid.Nil || org.String() != out.OrganizationID ||
		!id(out.ID) || !label(out.EventName) || !label(out.EventType) {
		return delivery.Work{}, errEvent
	}
	if _, err := object([]byte(out.Data)); err != nil {
		return delivery.Work{}, errEvent
	}
	// Compare the same projection in both CDC wrapper shapes. Only the
	// authenticated row can supply audit/trace hints, not its transport headers.
	var headers map[string]json.RawMessage
	if debezium.UnmarshalHeaders(row["headers"], &headers) == nil {
		decoded := make(map[string]string, len(headers))
		for key, raw := range headers {
			decoded[key] = text(raw)
		}
		out.Headers = delivery.ProjectOutboxHeaders(decoded)
	}
	envelope, err := json.Marshal(out)
	if err != nil || len(envelope) > maxBodyBytes {
		return delivery.Work{}, errEvent
	}
	return delivery.Work{
		Key:               delivery.Key{Organization: org, MessageID: out.ID},
		InboxOrganization: out.OrganizationID,
		Envelope:          envelope,
	}, nil
}

// object rejects duplicate keys in the structural objects we interpret. Use
// exact JSON keys, not struct decoding's case-insensitive field matching.
func object(raw []byte) (map[string]json.RawMessage, error) {
	d := json.NewDecoder(bytes.NewReader(raw))
	if token, err := d.Token(); err != nil || token != json.Delim('{') {
		return nil, errEvent
	}
	m := make(map[string]json.RawMessage)
	for d.More() {
		token, err := d.Token()
		if err != nil {
			return nil, errEvent
		}
		key, ok := token.(string)
		if !ok || m[key] != nil {
			return nil, errEvent
		}
		var value json.RawMessage
		if err := d.Decode(&value); err != nil {
			return nil, errEvent
		}
		m[key] = value
	}
	if token, err := d.Token(); err != nil || token != json.Delim('}') {
		return nil, errEvent
	}
	if _, err := d.Token(); err != io.EOF {
		return nil, errEvent
	}
	return m, nil
}

func text(raw json.RawMessage) string {
	var s string
	if json.Unmarshal(raw, &s) != nil {
		return ""
	}
	return s
}
