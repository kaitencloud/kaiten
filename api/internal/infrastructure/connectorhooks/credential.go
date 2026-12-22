package connectorhooks

// CredentialRefusalReason is why a connector's hooks refused a credential.
type CredentialRefusalReason string

const (
	// CredentialRejected: the provider refused the credential.
	CredentialRejected CredentialRefusalReason = "REJECTED"
	// CredentialProviderUnavailable: the provider could not be reached to
	// check it; retrying later may succeed.
	CredentialProviderUnavailable CredentialRefusalReason = "PROVIDER_UNAVAILABLE"
	// CredentialAccountChanged: the credential reaches another account, or
	// another mode, than the one the organization's customers live in.
	CredentialAccountChanged CredentialRefusalReason = "ACCOUNT_CHANGED"
)

// CredentialRefusal is a credential a connector's hooks refused, checked
// outside a settings write. It carries no problem code: the caller answers
// it under its own operation, in its own words.
type CredentialRefusal struct {
	Reason CredentialRefusalReason
	// ProviderCode, ProviderRequestID and ProviderMessage are the provider's
	// own, for a REJECTED credential.
	ProviderCode      string
	ProviderRequestID string
	ProviderMessage   string
	// Err is the provider failure behind the refusal, if any.
	Err error
}

func (e *CredentialRefusal) Error() string { return "credential refused: " + string(e.Reason) }

func (e *CredentialRefusal) Unwrap() error { return e.Err }
