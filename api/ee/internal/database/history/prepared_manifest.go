package history

import (
	"slices"
	"strings"
)

const preparedSchema = "kaiten_ee_delivery"

// Manifest of the PG17 catalog forms for legacy 1–3 and candidates 00004/5.
// Match the full CHECK expressions and partial-index predicates, not counts,
// names or SQL substrings. pg_get_expr uses non-pretty, parenthesized output;
// notably the parser expands BETWEEN and resolves these IN lists to text ANY.
// Structurally different DDL is not accepted as an equivalent candidate.
var preparedTables = func() map[qualifiedTable]preparedShape {
	tables := make(map[qualifiedTable]preparedShape)
	add := func(schema, name, columns, primary string, checks ...string) {
		shape := preparedShape{columns: strings.Split(columns, "|"), constraints: []string{"p:" + schema + "." + name + "_pkey"},
			indexes: []string{name + "_pkey:p:" + primary}}
		for _, expr := range checks {
			shape.constraints = append(shape.constraints, "check:"+expr)
		}
		tables[qualifiedTable{schema, name}] = shape
	}
	journal := func(name, columns, primary string, checks ...string) {
		add(preparedSchema, name, columns, primary, checks...)
	}
	unique := func(schema, table, index, keys, predicate string) {
		key := qualifiedTable{schema, table}
		shape := tables[key]
		signature := index + ":u:" + keys
		if predicate == "" {
			shape.constraints = append(shape.constraints, "u:"+schema+"."+index)
		} else {
			signature += " WHERE " + predicate
		}
		shape.indexes = append(shape.indexes, signature)
		tables[key] = shape
	}

	add("public", ledger, "id:integer!#identity|version_id:bigint!|is_applied:boolean!|tstamp:timestamp without time zone!=now()", "id")
	add("public", demo, "external_organization_id:text!@default|status:text!@default|started_at:timestamp with time zone!=now()|finished_at:timestamp with time zone|entities:jsonb", "external_organization_id",
		textAny("status", "running", "succeeded", "failed"))
	add("public", inbox, "id:uuid!=gen_random_uuid()|organization_id:text!@default|source:text!@default|message_id:text!@default|processed_at:timestamp with time zone!=now()", "id")
	unique("public", inbox, "inbox_events_org_source_message_key", "organization_id,source,message_id", "")

	const rows = "max_rows:integer!|reserved_rows:integer!=0"
	const singleton = "singleton:boolean!=true"
	rowChecks := []string{"singleton", "(max_rows > 0)", between("reserved_rows", "0", "max_rows")}
	journal("control", singleton+"|store_id:uuid!|evidence_key_tag:bytea!|writer_generation:uuid"+"|"+rows+"|max_evidence_bytes:bigint!|reserved_evidence_bytes:bigint!=0",
		"singleton", append(slices.Clone(rowChecks), "(octet_length(evidence_key_tag) = 32)", "(max_evidence_bytes > 0)", between("reserved_evidence_bytes", "0", "max_evidence_bytes"))...)
	journal("resend_budget", singleton+"|"+rows, "singleton", rowChecks...)

	const binding = "vendor_organization_id:uuid!|instance_id:uuid!|deployment_id:uuid!|entitlement_id:uuid!|provider_app:text!@C|writer_generation:uuid!"
	const delivery = "organization_id:text!@C|source:text!@C|message_id:text!@C|" + binding
	const deliveryKey = "organization_id,source,message_id"
	deliveryChecks := []string{
		"(organization_id = ((organization_id)::uuid)::text)",
		"(source = 'debezium:outbox_events:webhook-delivery'::text)",
		boundedText("message_id"), boundedText("provider_app"),
	}
	journal("new_work", delivery, deliveryKey, deliveryChecks...)
	journal("attempt", delivery+"|attempt_id:uuid!|evidence_tag:bytea!|sealed_envelope:bytea|state:text!@default='claimed'::text|debit_result:text!@default=''::text|send_result:text!@default=''::text|"+
		"claimed_at:timestamp with time zone!=statement_timestamp()|debit_intent_at:timestamp with time zone|send_intent_at:timestamp with time zone|finished_at:timestamp with time zone|reason:text@default", deliveryKey,
		append(slices.Clone(deliveryChecks),
			"(octet_length(evidence_tag) = 32)", between("octet_length(sealed_envelope)", "29", "262172"),
			textAny("debit_result", "", "accepted", "soft_overuse", "refused", "unknown"),
			textAny("send_result", "", "accepted", "refused", "unknown"),
			textAny("reason", "ineligible", "authority_unavailable", "debit_refused", "debit_unknown", "send_accepted", "send_refused", "send_unknown", "send_intent_unconfirmed"),
			textAny("state", "claimed", "debit_intent", "send_intent", "delivered", "suppressed", "held"),
			"((state = 'claimed'::text) = (debit_intent_at IS NULL))",
			"((send_intent_at IS NULL) OR "+acceptedDebit+")",
			"("+textAllExcept("debit_result", "accepted", "soft_overuse")+" OR (send_intent_at IS NOT NULL) OR ((state = 'held'::text) AND (reason = 'send_intent_unconfirmed'::text)))",
			"((reason IS DISTINCT FROM 'send_intent_unconfirmed'::text) OR ((state = 'held'::text) AND (send_result = ''::text) AND "+acceptedDebit+"))",
			"("+textAny("state", "delivered", "suppressed", "held")+" = (finished_at IS NOT NULL))",
			"((reason IS NOT NULL) = (finished_at IS NOT NULL))",
			"((sealed_envelope IS NULL) = "+textAny("state", "delivered", "suppressed")+")",
			"("+textAllExcept("state", "claimed", "debit_intent")+" OR ((debit_result = ''::text) AND (send_result = ''::text)))",
			"((state <> 'send_intent'::text) OR ((send_intent_at IS NOT NULL) AND (send_result = ''::text)))",
			"((send_result = ''::text) OR (send_intent_at IS NOT NULL))",
			"((state = 'delivered'::text) = (send_result = 'accepted'::text))",
			"((state <> 'suppressed'::text) OR "+textAny("debit_result", "", "refused")+")",
		)...)
	unique(preparedSchema, "attempt", "attempt_attempt_id_key", "attempt_id", "")

	const resendTarget = "endpoint_id:text!@C|message_id:text!@C"
	const resend = "request_id:uuid!|organization_id:uuid!|actor_id:uuid!|request_endpoint:text!@C|request_message:text!@C|" + binding + "|" + resendTarget
	resendTargetChecks := []string{boundedText("provider_app"), boundedText("endpoint_id"), boundedText("message_id")}
	resendChecks := append(slices.Clone(resendTargetChecks), boundedText("request_endpoint"), boundedText("request_message"))
	journal("resend_legacy_hold", "provider_app:text!@C|"+resendTarget, "provider_app,endpoint_id,message_id", resendTargetChecks...)
	journal("resend_admission", resend+"|basis:text!@default", "request_id,writer_generation",
		append(slices.Clone(resendChecks), textAny("basis", "new_after_fence", "verified_never_started"))...)
	journal("resend_attempt", resend+"|attempt_id:uuid!|phase:text!@default='claimed'::text|outcome:text!@default=''::text|"+
		"claimed_at:timestamp with time zone!=statement_timestamp()|intent_at:timestamp with time zone|finished_at:timestamp with time zone", "request_id",
		append(slices.Clone(resendChecks),
			"((phase = 'intent'::text) = (intent_at IS NOT NULL))",
			"((outcome = ''::text) = (finished_at IS NULL))",
			"(((phase = 'claimed'::text) AND "+textAny("outcome", "", "webhook_not_found", "message_not_found", "not_delivered_to_endpoint", "payload_unavailable", "rate_limited", "precheck_unavailable")+
				") OR ((phase = 'intent'::text) AND "+textAny("outcome", "", "queued", "not_delivered_to_endpoint", "refused", "rate_limited", "ineligible", "precheck_unavailable", "held")+"))",
		)...)
	unique(preparedSchema, "resend_attempt", "resend_attempt_attempt_id_key", "attempt_id", "")
	pending := textAny("outcome", "", "held")
	unique(preparedSchema, "resend_attempt", "resend_attempt_pending_delivery", "provider_app,endpoint_id,message_id", pending)
	unique(preparedSchema, "resend_attempt", "resend_attempt_pending_alias", "organization_id,request_endpoint,request_message", pending)

	for _, shape := range tables {
		slices.Sort(shape.columns)
		slices.Sort(shape.constraints)
		slices.Sort(shape.indexes)
	}
	return tables
}()

const acceptedDebit = "(debit_result = ANY (ARRAY['accepted'::text, 'soft_overuse'::text]))"

func between(expr, min, max string) string {
	return "((" + expr + " >= " + min + ") AND (" + expr + " <= " + max + "))"
}

func boundedText(column string) string { return between("octet_length("+column+")", "1", "255") }

func textAny(column string, values ...string) string {
	return textComparison(column, " = ANY ", values)
}

func textAllExcept(column string, values ...string) string {
	return textComparison(column, " <> ALL ", values)
}

func textComparison(column, comparison string, values []string) string {
	quoted := make([]string, len(values))
	for i, value := range values {
		quoted[i] = "'" + value + "'::text"
	}
	return "(" + column + comparison + "(ARRAY[" + strings.Join(quoted, ", ") + "]))"
}
