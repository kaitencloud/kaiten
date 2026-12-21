package common

import "sort"

// ReadOnlyFields lists the settings members the schema marks readOnly: the
// ones the server writes and the client only reads back, such as how a
// connection was made. Sorted, like SecretFields.
func ReadOnlyFields(settingsSchema map[string]any) []string {
	properties, ok := settingsSchema["properties"].(map[string]any)
	if !ok {
		return nil
	}

	fields := make([]string, 0, len(properties))
	for name, raw := range properties {
		property, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		if readOnly, ok := property["readOnly"].(bool); ok && readOnly {
			fields = append(fields, name)
		}
	}

	sort.Strings(fields)

	return fields
}

// KeepServerOwned is the incoming settings with the readOnly members as they
// are stored: whatever a client sends for one is dropped, so that no write
// through the settings route can set what only the server may, and a write
// that omits them keeps them. A connector's hooks may then set them
// (connectorhooks.Hooks.PrepareSettings).
func KeepServerOwned(incoming, stored map[string]any, readOnlyFields []string) map[string]any {
	if len(readOnlyFields) == 0 {
		return incoming
	}

	kept := make(map[string]any, len(incoming)+len(readOnlyFields))
	for key, value := range incoming {
		kept[key] = value
	}

	for _, field := range readOnlyFields {
		delete(kept, field)
		if value, ok := stored[field]; ok {
			kept[field] = value
		}
	}

	return kept
}
