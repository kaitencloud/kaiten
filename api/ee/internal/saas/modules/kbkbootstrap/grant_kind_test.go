package kbkbootstrap

import (
	"encoding/json"
	"testing"

	sdk "github.com/kaitencloud/sdk-go"
	"github.com/stretchr/testify/require"
)

func TestStoredGrantKindUsesCoreValueDiscriminators(t *testing.T) {
	for _, tc := range []struct {
		name  string
		grant LicenseGrant
		raw   string
	}{
		{"configuration", LicenseGrant{IsConfig: true}, `{"value":{"type":"object","value":{"region":"eu"}}}`},
		{"boolean", LicenseGrant{IsBoolean: true}, `{"value":{"type":"boolean","value":false}}`},
		{"number", LicenseGrant{}, `{"value":{"type":"number","value":19}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var held sdk.LicenseEntitlement
			require.NoError(t, json.Unmarshal([]byte(tc.raw), &held))
			require.True(t, sameGrantKind(tc.grant, held))
		})
	}
}
