# KbK and fleet webhook authority — unmounted

There are two provisioned modes of the same narrow read: KbK itself uses
`LocalKbKAuthority` and its typed owner-side service, without calling itself
back over HTTP. A standalone fleet uses `FleetKbKAuthority` and its own
dedicated read credential to the configured KbK HTTPS origin. Both pin one
vendor organization and one deployment. Neither gets the request principal,
bearer, cookies, ambient DB transaction, or a caller-selected destination.

One request contains the immutable instance and entitlement IDs, the
installation/vendor pins, the server-bound provider app UID, and exactly one
operation (debit, send, manual resend or an endpoint write). The prospective
`POST /internal/kbk/v1/webhook-authority/read` must independently verify the
credential, binding and operation. It returns the exact verified binding and
operation, assignment ID and revision, commercial state, bounded term, fresh
observation time and the effective NUMBER grant (explicit null for absent,
`-1` for unlimited). The proposed wire contract is not a deployed KbK API.
It does not change the existing Plan & usage transport or Core SDK.

Only a coherent lookup owned by KbK can produce a positive snapshot. The
existing Core term and grant facts are inputs, not proof of commercial
assignment or placement. Do not substitute a `PAID` catalogue, a generic
metric read, a broad fleet token, or an echoed request for that evidence.
Neither mode caches admission. `ReadAdmission` verifies freshness and the
active term at the start of a **single** effect. A successful debit read
cannot authorize the later send; revocation or an unavailable second read
must block new sends without proving that the earlier debit did not occur.

The fixture suite exercises the two paths, cross-installation rejection,
context scrubbing, stale/cancelled reads, malformed/oversized or wrong-binding
replies, and refusal of redirects and legacy credentials. There are no real
network requests. The owner-side assignment/binding store, KbK service
credential issuance and operation, binding generation across retained work,
installed Dapr retention, split rollback and Cloud serving selection remain
required before enabling any paid action. Neither Cloud image links this
package in the preview.
