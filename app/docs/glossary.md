# Glossary

The terms a contributor meets in the console's code and screens: first the product vocabulary, then the vocabulary of the codebase. Product terms are defined from the API contract (`app/openapi.yaml`) and the code that uses them. For React, TanStack and TypeScript terms in general, see their own documentation.

## Product

### Organization

The tenant. The Core API scopes every resource to the organization of the caller's credential, and slugs are unique per organization. The console shows the data of the organization of the signed-in session.

### Core API and Platform API

The **Core API** is the REST API for an organization's resources: customers, licenses, instances, feature flags and the rest. It is described by `app/openapi.yaml`, and the console's client is generated from it. The **Platform API** covers platform-wide operations (organizations, memberships, users, organization tokens, connector registration). It is described by `app/platform-openapi.yaml` and authenticated by a platform token that carries no organization; an operation that acts inside an organization names it in the path. The console builds no client from it. See [the API contract](./01-architecture/api-contract.md).

### Slug

The URL-friendly identifier of a resource, optional on create (the API generates one) and unique per organization. API paths take it (`{licenseSlug}`) and so do the routes (`$licenseSlug`). A token's slug is unique per service account. `generateSlug` in `app/src/functionals/slug/` turns a name into one.

### Customer

A customer of the organization: a name, an optional `domain`, an optional `externalCustomerId` (its identifier in another system) and its `integrations`. A customer has instances. Where billing is on, it also has an optional `billingEmail` that its invoices carry (cleared with the empty string) and the invoices composed for it. Feature: `app/src/features/customers/`.

### Instance

A customer's use of a license. It references one customer and one license version, has start and end license dates, an operational `status` (`HEALTHY`, `DEGRADED`, `INCIDENT` or `MAINTENANCE`), a free-form commercial `lifecycleStage` and typed `metadata`, and can be placed on a deployment zone. Its entitlement usage and its audit trail are read per instance, and where billing is on so is its [subscription](#subscription). Feature: `app/src/features/instances/`.

### Catalog

What the organization sells, as one entry of the side navigation: the licenses, the entitlements, the Features, and, where billing is on and the release ships them, the add-ons and the vouchers. The routes are under `/catalog` (`/catalog/licenses`, `/catalog/entitlements`, `/catalog/features`, `/catalog/addons`, `/catalog/vouchers`), and `/catalog` opens on the licenses. It is a section of the console, not a [feature module](#feature-module): each of its five entries keeps its own folder in `app/src/features/`. The section holds three entries on a deployment without billing, the licenses, the entitlements and the Features, and up to five where billing is on, the add-ons and the vouchers each showing by what the release ships and what the session may read.

### License

What an instance is on: a named set of entitlement grants. One license record is one **version** of a license family: it has a `version` number that the server assigns, an optional `versionName`, a `type` (`DEVELOPMENT`, `TRIAL`, `PAID` or `COMMUNITY`) and a lifecycle state. `DRAFT` is not on sale, `PUBLISHED` is on sale, `ARCHIVED` is withdrawn: instances already on it keep it, and no instance can be assigned to it. Publishing, archiving and unarchiving are dedicated operations. Feature: `app/src/features/licenses/`.

### License family

The product that several license versions belong to (`familyId`, `familySlug`), stable across renames and new versions. A family resolves to one version, its `currentVersion`: the version marked as default (at most one, and it must be published), otherwise its highest-numbered published version. The console groups versions by `familyId`, never by name.

### License price

One billable concern of a license version, which becomes one line of an invoice (`/licenses/{licenseSlug}/prices`). Its `billingModel` is `FLAT_FEE` (a fee each period, quantity 1), `USAGE_BASED` (metered from the first unit) or `OVERAGE` (metered above what the version grants, up to the cap its overage percent allows). Its `billingTiming` is `ADVANCE` or `ARREARS`, and a metered price is always in arrears; only a flat fee has a `billingPeriod`; a version bills in one `currency`. Its amount is `unitAmountDecimal`, a decimal string in the currency's minor units (`"7.5"` is 7.5 cents), per sale unit for a metered price, which names the entitlement it meters. The prices of a draft are edited; once the version is published they are immutable and can only be deprecated, and a deprecated price keeps billing what is pinned to it. Code: `app/src/features/licenses/components/prices/` and `app/src/domains/billing/`.

### Add-on

An extra quantity of an entitlement, sold per unit on top of a license: seats, instances, history. Like a license it has a **family** (`familySlug`, the product its versions share) and **versions**, each with a lifecycle state (`DRAFT`, `PUBLISHED`, `ARCHIVED`), an optional default flag per family, a `pricingType` (`FREE`, `PAID` or `CUSTOM`) and the most units an instance can hold (`maxQuantity`). A version grants entitlements per unit of quantity, combined with the license's by `ADD`, `OVERRIDE` or `MAX` (among several OVERRIDE grants of a number the one worth the most wins, a grant of 0 is ignored, and the console warns when an OVERRIDE is below the license's value); it is sold by flat-fee prices, of which the default active one of a period bills the subscriptions of that period; and it fits the license **families** it is declared compatible with (`/addons`, `/addon-families`). An instance holds a version with a quantity (`/instances/{instanceSlug}/addons`), one version per family at a time, while its subscription lives. A new version starts empty. Code: `app/src/features/addons/` and the add-ons card of `app/src/features/instances/`.

### Voucher

A code that gives an instance a discount on its invoices or a boost of its entitlements (`/vouchers`). It has a `voucherType` (`PRICE`, a percentage or an amount in one currency off the base price, the add-ons, both or chosen prices, counted in **invoices**; `ENTITLEMENT_BOOST`, which sets, adds to, multiplies or lifts the limit of numeric entitlements, counted in **billing periods**; `FLAG_GRANT` and `COMPOSITE` exist in the API and are not offered yet), a duration (`ONE_TIME`, `REPEATING` or `FOREVER`), a lifecycle state (`DRAFT`, `ACTIVE`, `EXPIRED`, `EXHAUSTED`, `ARCHIVED`) and optional eligibility (a customer, license and add-on versions, first-time customers, annual subscriptions, a minimum base price) and limits (a window in UTC, a maximum number of redemptions). The API sets `EXPIRED` once the end of an `ACTIVE` voucher has passed and `EXHAUSTED` with the redemption that reaches its maximum, so the console shows the state as the API stores it. The code is returned only to sessions that may read vouchers, matched without case or separators, and never appears in an address, a query key or a storage of the browser: a voucher is opened by its id, or by its code through a request that carries it in the body. Code: `app/src/features/vouchers/` and the vouchers card of `app/src/features/instances/`.

### Redemption

What an instance gets from a voucher once it redeems its code (`/instances/{instanceSlug}/vouchers`): the window it applies in (`effectiveStartsAt`, `effectiveExpiresAt`), for a discount the invoices it has discounted of the invoices it can discount (`applicationsCount` of `applicationsMax`), and a state (`ACTIVE`, `EXPIRED`, `REVOKED`, with the reason of a revocation). A boost changes the effective value of an entitlement at once; a discount becomes a negative `DISCOUNT` line of each invoice it applies to. An instance redeems a voucher once, with the code on its Billing tab or with its subscription, and a redemption is taken back by revoking it, which needs a reason and does not change the invoices already issued.

### Subscription

What bills an instance. It pins the instance to a flat-fee price of its license version and has a `status` (`TRIAL`, `ACTIVE`, `PAST_DUE` or `CANCELED`), a provider that collects its invoices (`NOOP`: the organization itself, through the [handoff queue](#handoff-queue)), a collection method and payment terms (its own, or the organization's defaults) and a billing period counted in UTC from the instant it started. An instance has one live subscription at most, and one that ended stays as `CANCELED` and can be subscribed again. While it lives, the customer and the license of the instance cannot change (`UpdateInstance.BillingActive`), and the instance cannot be deleted while it lives or an invoice of it is not settled (`DeleteInstance.BillingActive`). The **upcoming invoice** is what its next boundary will issue, composed from the usage so far and written to nothing. An instance can be started with a **trial**, a number of days in which nothing is billed and whose usage is never billed (`trialDays`, which the license version carries by default). A live subscription can be **canceled** at the end of its period, which is paid for, or at once, which issues a `FINAL` invoice for what was used in arrears and refunds nothing; a cancellation scheduled for the end of the period can be **reactivated** until then; a **plan change** to the price of another version takes effect at the next boundary, nothing prorated; and the **payment terms** of one contract can differ from the organization's. The console shows and starts it from the Billing tab of the instance (`GET` and `POST /instances/{instanceSlug}/billing`), and cancels, reactivates, moves and re-terms it from the dialogs and notices of that tab (`POST .../billing/cancel` and `.../billing/reactivate`, `PUT` and `DELETE .../billing/scheduled-change`, `PATCH .../billing`). Code: `app/src/features/instances/components/instance-detail/tabs/billing/`.

### Billing settings

The defaults of an organization for the subscriptions that name none of their own: how an invoice is collected, the days it is due and whether the invoices of a payment provider also enter the handoff queue (`GET` and `PUT /billing/settings`, a `PUT` replaces the three). The retention of usage is not one of them: the deployment says it in its capabilities. Code: `app/src/features/settings/billing/`.

### Usage history

The usage reports an instance sent for one of its counters, every one that was accepted, in the order it was accepted, with the counter before and after it and the limit in force (`GET /instances/{instanceSlug}/entitlements/{entitlementSlug}/usage/reports`). It belongs to the instances and not to billing, so it is read with billing off. The organization keeps it for a retention, and a period that reaches before what is kept is refused with `ListUsageReports.OutsideRetention`, which the console tells apart from a failure. Code: `app/src/features/instances/components/instance-detail/tabs/entitlements/usage-history/`.

### Invoice preview

The renewal invoice a subscription to a license version would be billed at its next boundary, composed by the API from a base flat fee and a sample usage (`POST /licenses/{licenseSlug}/invoice-preview`). It writes nothing and works on a draft. The console shows the lines, their arithmetic and the totals as the API sent them, and says it is a preview and not an invoice. Code: `app/src/domains/billing/` and `app/src/features/licenses/`.

### Commercial terms

How a license version is sold: its `pricingType` (`FREE`, `PAID` or `CUSTOM`), the `trialPeriodDays` a subscription starts with, whether sign-up captures a payment method (`requiresPaymentMethod`) and the `selfServeCtaUrl` a buyer is sent to when the version cannot be bought self-serve. They are fields of the version, written by `PUT /licenses/{licenseSlug}`, which keeps what an update leaves out: a trial is cleared with `0` and the URL with the empty string. Feature: `app/src/features/licenses/`.

### Frozen version

A license version whose grants and prices can no longer change where they are. A live subscription freezes the grants and the prices of the version it bills (`*.BillingActive`), the prices of a published version are immutable (`UpdateLicensePrice.VersionNotDraft`) and an archived version takes no new price (`CreateLicensePrice.VersionArchived`). Every such refusal has the same way out, a new version, which the console offers. No field of a version says it is billed, so the refusal is the only signal. An add-on version is frozen the same way, once an instance with a live subscription holds it (`AssignAddonEntitlement.BillingActive`, `CreateAddonPrice.BillingActive`, and the like) or, for its prices, when it is archived (`CreateAddonPrice.VersionArchived`).

### Invoice

What the API composes for a subscription at each boundary of its billing period (`/invoices`): a kind (`ACTIVATION`, `RENEWAL` or `FINAL`), the lines it bills with their service periods, and totals that are fields of the invoice, which the console never adds up. Its `status` is `DRAFT`, `MANUAL` (issued, for the organization to collect), `PUSHED`, `PUSH_FAILED`, `PAYMENT_FAILED`, `PAID`, `UNCOLLECTIBLE` or `VOID`; the console reads `MANUAL` as "Ready to bill", never as a failure, and derives "overdue" for an unpaid invoice past its due date. Who it was composed for (customer, instance, license) is a snapshot that outlives them. An issued invoice is never edited: a correction is a void invoice and its replacement, which point to each other. Code: `app/src/features/billing/` and `app/src/domains/billing/`.

### Hold

A draft whose usage journal failed a consistency check after the period closed (`holdReason`): it is composed but not issued, because billing does not bill an amount it cannot vouch for. It leaves the hold by being released (the amounts are accepted as composed, with a reason), recomposed from the journal as it is now, or voided. Code: `app/src/features/billing/components/invoice-detail/`.

### Handoff queue

How an invoice that no payment provider collects reaches the organization's accounting system: it waits in a queue (`PENDING`) that a job or the CLI reads and takes under a lease (a claim), and is acknowledged once booked, with the number the accounting system gave it (`externalReference`). The console shows the queue as two status views of the list of invoices (`/invoices?view=waiting` and `?view=acknowledged`) and lets a person acknowledge an invoice they booked themselves; it never claims one. Code: `app/src/features/billing/components/handoff/`.

### Line fingerprint

What an invoice keeps of the usage a metered line was measured from (`metering.ledger`): the numbers of the first and last report, how many there are and what they sum to. It still reads once the reports themselves are purged after the retention, which is what the usage page of a line shows instead of them. The reports are grouped by **reset window**, the period an entitlement counts over (a month, a day), and the quantity of a line is the sum of its windows, each floored at zero. Code: `app/src/features/billing/components/line-drilldown/`.

### Entitlement

A capability or a limit that a license can grant, defined once per organization. Its `type` is `BOOLEAN` (on or off), `NUMBER` (a quantity), `CONFIG` (a structured value) or `NUMBER_AI_CREDIT`. A license grants it with a value, which the contract calls a license entitlement. For a `NUMBER`, the value is a cap: unlimited, hard, or exceedable by a set percentage (`limitCapExceededOveragePercent`). The usage of a `NUMBER` entitlement is reported per instance, and can reset on a period (`resetPeriod`). Its `limitScope` says what the limit applies to: `INSTANCE` (the default, one counter per instance) or `RESOURCE` (see [Resource](#resource-of-a-per-resource-entitlement)). Feature: `app/src/features/entitlements/`.

A `NUMBER` entitlement says where its usage comes from (`usageSource`): `CALCULATED_USAGE`, the usage reported against it (the default, and the only source of `NUMBER_AI_CREDIT`), or `COMBINED_USAGE`, a **combined entitlement**. A combined entitlement is the weighted sum of the usage of other numbers, its `sources` (at least two, each with a `weight`, a rate that is a positive decimal and need not add up with the others to 1). Its usage and its limit are computed when it is read, so nothing is stored for it, no usage is reported against it and no license, add-on, voucher boost or price grants it: it is shown and never enforced, and the limits that hold are those of its sources. Its usage window is not its own either: the API derives it from its sources, which must share one cadence and anchor, a lifetime counter included. It is always summed, has no early-warning threshold, and cannot change where its usage comes from once it is created. It sums counters that apply to the whole instance, so it counts per instance itself and none of its sources counts per resource (`limitScope` `RESOURCE`). Code: `app/src/domains/entitlement-usage/combined-entitlements.ts`.

### Resource (of a per-resource entitlement)

What a `NUMBER` entitlement of `limitScope` `RESOURCE` counts for: one object of the vendor's product that the instance holds (a competitor, a source), named by a `resourceKey` the vendor chooses (1 to 128 characters of letters, digits and `. _ : -`, case-sensitive). Each resource has its own counter, measured against the same limit, the instance's effective value of the entitlement. A resource is not declared: its first accepted report creates its counter, and the vendor deletes it when the object is deleted (`DELETE /instances/{instanceSlug}/entitlements/{entitlementSlug}/resources/{resourceKey}`, which is idempotent). The entitlement's own usage on the instance reads the highest counter as its `value` and a `resources` block (how many counters, how many at the limit); the list of resources is `GET .../resources`, paged by cursor. The scope is chosen when the entitlement is created and cannot change, no price meters such an entitlement, and a combined entitlement cannot sum it. Code: `app/src/features/instances/components/instance-detail/tabs/entitlements/resources/` and `app/src/features/entitlements/components/form/entitlement-limit-scope-field.tsx`.

### Entitlement group

A named set of entitlements (`/entitlement-groups`). It groups entitlements for display and filtering, and its usage can be aggregated for an instance. Deleting a group does not delete its entitlements.

### Feature

What the product promises, ships and retires: one record for each capability of the product, so that the console can say where each stands. A Feature has a `name`, an immutable `slug`, a `description`, flat `tags`, and the `stage` it is at, `PLANNED`, `ALPHA`, `BETA`, `GA`, `DEPRECATED` or `ARCHIVED` in the order of the lifecycle, since when (`stageSince`). Any stage can follow any other. It may have a `target`: the stage it aims at and the period it aims at it for (`2027`, `2027-H1`, `2027-Q1` or `2027-03`), which is what was set and says nothing of whether it is late. Its history lists, newest first, each change of stage, with the Release it came with and a note if there are any, each change of target, each link to a feature flag or to an entitlement that was made, ended or given another role, and each Release linked, unlinked or deleted while linked. A Feature is created at the stage chosen, `PLANNED` unless said otherwise, and its `slug` cannot be changed afterwards; an update replaces the name, the description, the tags and the target as a whole and never the stage, which changes by a change of stage. A Feature that never left `PLANNED` can be deleted, and any other is archived by moving it to `ARCHIVED`. It is not an entitlement, a feature flag or a beta of the console: it grants nothing, is evaluated by nothing, and its record has no member that names a license, a flag, an entitlement or an instance. The API can link it to feature flags, which serve one Feature at a time and may carry a role (`GATING`, `ROLLOUT`, `AB_TEST` or `KILL_SWITCH`), and to entitlements, many to many (`/features/{featureSlug}/feature-flags` and `/features/{featureSlug}/entitlements`); it can also name the Releases that carry it, many to many (`/features/{featureSlug}/releases`). A link has its own dates and is kept once it ends, and deleting a flag, an entitlement or a Release ends its links instead of being refused. Moving a Feature to `ARCHIVED` warns, without refusing, when Instances are still granted an entitlement it is linked to, and when deployment zones currently run a Release linked to it. The page of a Feature lists them in three cards and, for a session that may write, makes, changes and ends them; the page of a flag shows the Feature it serves and makes, changes and ends that link too, the page of an entitlement shows the Features linked to it and makes and ends those links too, as the page of a Release does for its own, and the history of a Feature records each fact (see [Link](#link-of-a-feature)). An [entitlement](#entitlement) is what a license grants to an instance, with a value and a usage, and a [feature flag](#feature-flag) is a value evaluated at run time for a context. A beta is a stage a flag names (`private_beta`, `public_beta` or `open_beta`): a customer can turn on the public and the open ones, as the Beta features page of Settings lets them do for the console's own flags, and a `private_beta` is the vendor's to open. The `BETA` stage of a Feature turns nothing on. Some texts of the console still call an entitlement a feature ("Features and limits your licenses grant", the rule template "Feature granted by the license" of the CEL editor): they mean the entitlement. The feature grants of a voucher are not that: each one grants a variant of a feature flag. The word is also the name of a folder of `app/src/features/`, a code module with its pages (see [Feature module](#feature-module)): these docs write "Feature", with a capital letter, for the record of the catalogue, and "feature" or "feature module" for the folder. The screens write the word "Feature" in a title, a header or a button and "feature" inside a sentence, as they write "feature flag"; in French a Feature is "une fonctionnalité" and its stage "une étape". Feature: `app/src/features/feature-catalog/`, with its stage and its periods in `app/src/domains/feature-catalog/`.

### AI credit pool

An [entitlement](#entitlement) of type `NUMBER_AI_CREDIT`: a quantity of credits that calls to AI models draw from. A license version grants it like a number (included credits, with or without a permitted overage), and an add-on or a boost can grant it too. A call reserves credits, then commits what it used; what a call costs in credits is decided by the [conversion rules](#conversion-rule) of the instance's license version. The console shows AI credits only where the deployment and the platform flag `ai-credits` both allow them. Code: `app/src/domains/ai-credits/`.

### Model

An AI model the organization can price: a name, a slug, a vendor, a modality, external identifiers a call may name it by, a status (`ACTIVE`, `DEPRECATED`, `ARCHIVED`) and optional **vendor costs**, in USD per token, request or unit. Vendor costs are what the organization pays; they never change what a customer is charged. An archived model is never priced. Feature: `app/src/features/ai/`.

### Conversion rule

What a call costs in credits: rates per request, per input, cached and output token, per unit and per second, a minimum and a maximum per request, and what an error charges. A rule belongs to one license version and one pool. It names a model or **any model** (a **wildcard**), and a request type or any. The API resolves a call through four levels, most specific first: exact model and request type, exact model and any type, any model and the request type, any model and any type. One whole rule wins; a model with a rule that names it has its **own rule**, a model priced by a wildcard inherits it, and a model no rule prices is refused.

### Rate card

The page `/ai/pricing`: for a credit pool, what the [reference call](#reference-call) costs on each license version for each model, where that price comes from (own rule, wildcard, none) and the [cost per credit](#cost-per-credit-and-margin). Rules are created, edited and archived in the panel beside it, and nowhere else.

### Reference call

One typical call per request type (1,500 input and 500 output tokens for a completion by default) that the rate card and its panel price everywhere, so that prices compare across models and versions. It is kept in the browser, not in Kaiten.

### Cost per credit and margin

The **cost per credit** is the vendor cost of a call divided by the credits charged for it: what a credit costs the organization for that model. The **margin** is `1 − cost per credit ÷ value of a credit`. The value of a credit is typed per pool on the rate card and kept in the browser only, since the API has no field for it: without it the console shows the cost per credit and no margin.

### Charge receipt

The explanation of one AI call on an instance's AI usage tab: the stored amounts (reserved, computed, charged), the rule that priced it or why none did, its refunds, and the vendor cost. The API stores on the row the rates it applied at commit (the **pricing snapshot**), on the license version it considered: the receipt reads them, and says when the rule has been edited since, with the current values beside. A row recorded before snapshots has none: its arithmetic is shown only when recomputing it from the rule gives exactly the stored amounts and the rule was not edited since, labelled as a recomputation. The stored amounts are the facts. Code: `app/src/features/instances/components/instance-detail/ai-usage/receipt/`.

### Refund (of an AI charge)

Credits given back for a charged inference, from its receipt: an amount up to what is left (charged minus refunded) and an optional reason. The credits return to the pool in the window open when the refund is made; the charge itself stays on record, with its refunds listed beside it and each one's place in the usage journal. A refund is not undone from the console.

### Grant through an add-on

A credit pool that a license version does not grant, and that an add-on version compatible with the version's family can. The add-on is attached to an instance, never to a license: the rate card and the pool's Pricing tab say "through add-on", which means an instance on that family *can* hold the pool, not that every instance does.

### Deployment zone

One place where a customer runs a release: a target the customer names and classifies, holding the release currently on it. It is not an installation of Kaiten. Its `type` is free-form; the console labels `production`, `staging` and `development`, and targeting rules can match it. Changing its release records a deployment. Feature: `app/src/features/deployment-zones/`.

### Release

A `version` that bundles components. A release is immutable: it has no update operation and its components are fixed at creation. Correcting one means deleting it and creating another, which starts a new deployment history. A release is deployed to deployment zones. Feature: `app/src/features/releases/`.

### Component

A named, versioned piece that releases bundle. Updating a component that a release links to creates a new version (`previousComponentId` points to the one before) instead of changing it in place. Feature: `app/src/features/components/`.

### Metadata field

A typed field that an organization declares for a resource type, `DEPLOYMENT_ZONE` or `INSTANCE`: a `key`, a `label` and a JSON Schema 2020-12 document. The values live in the resource's `metadata` and are validated against the schema. A field is archived, not deleted. Code: `app/src/domains/metadata-fields/` and `app/src/functionals/metadata-fields/`.

### Unsent input

*Saisie non envoyée.* What a person typed in a creation form and did not send, kept in the browser (7 days) and offered back as "Resume" or "Start over" the next time they open the same form. It is not a draft: a draft is a server object in the `DRAFT` state, visible to colleagues and listed; an unsent input exists only on the device. Module: `app/src/functionals/form-recovery/`.

### Connector

A registered integration with an external system, identified by a stable name such as `kaiten.integration.crm.attio`. An organization activates a connector and stores its settings, validated against the connector's settings schema. The console sets up the Attio connector, which syncs customers and instances with a CRM. The Connectors page also lists the AI assistants that work on the organization through the Kaiten MCP server: they are links, and Kaiten keeps no settings and no state for them. Feature: `app/src/features/connectors/`.

### Integration

The link between a customer or an instance and a record in an external system, grouped by adapter name (`integrations` on the resource). An integration can be resolved from its adapter and external id (`/integration/{adapter}/customer/{externalId}`).

### Link (of a Feature)

What ties a Feature to a feature flag, to an entitlement or to a Release that carries it. A link is **live** until it ends: a person **unlinks** it, or the flag, the entitlement or the Release is deleted. An **ended** link is kept with its dates and why it ended, and the page of the Feature shows it only when asked ("Show ended links"). A link to a flag may carry a **role**, how the Feature uses the flag: `GATING` (Gating), `ROLLOUT` (Rollout), `AB_TEST` (A/B test) or `KILL_SWITCH` (Kill switch), or none; changing the role restates the link, and a link made again after it ended is a new link. A flag serves one Feature at a time, and an entitlement or a Release may be linked to many; a combined entitlement is never linked. Feature: `app/src/features/feature-catalog/`.

### Release that carries a Feature

A release a person named as carrying a Feature, by linking the two from the page of either one. It is membership only: nothing is written on the release, it says nothing of any other release, and a release that is not listed is not known to lack the Feature. The release a change of stage names is recorded with that change alone, and does not link the two. A release deleted and declared again under the same slug and version is another release. Each link made, unlinked, or ended because its release was deleted is a `CARRIED` entry of the Feature's history, which the timeline reads as "Linked to release …", "Unlinked from release …" or "Release … deleted while linked", and Kaiten publishes it as `FEATURE_CARRIED_CHANGED` (`com.kaiten.feature.v1.carried_changed`), which the audit trail labels "Feature carriers changed". A live link keeps a move to `GA` from warning that nothing records where the Feature is carried. Feature: `app/src/features/feature-catalog/` and, for the card of a release's page, `app/src/features/releases/`.

### Feature flag

A value evaluated at run time for a context. A flag has a `type` (`boolean`, `string`, `number` or `object`), `variants`, a `default_variant`, `targetings` and an `enabled` switch. Flags are evaluated through the OpenFeature Remote Evaluation Protocol (OFREP) endpoints, `/ofrep/v1/evaluate/flags`. Feature: `app/src/features/feature-flags/`.

### Variant

One possible value of a feature flag: a `name`, a `value` and a `description`.

### Default variant

What a flag serves by default: the name of one of its variants, or a rollout configuration, by date or by percentage.

### Targeting rule

An entry of a flag's `targetings` that decides which variant a context gets. There are three kinds: a rule written as a CEL expression that assigns one variant, a rollout by date and a rollout by percentage. The editor is `app/src/features/feature-flags/targeting/`.

### Targeting context

The identifiers a targeting rule may read, such as `__kaiten.deploymentZone.type`. The server enriches the context from the license, the entitlements, the instance, the customer and the deployment zone. `GET /feature-flags/targeting/context` lists them, `POST /feature-flags/targeting/lint` checks a rule and `POST /feature-flags/targeting/test` rehearses one without saving anything. The context also lists the values a string fact is usually compared with, such as the organization's plans for `__kaiten.license.familySlug`, which the editor offers as completions.

### CEL

The Common Expression Language, the language of targeting rules. The console has a Monaco-based editor for it, `app/src/functionals/cel-editor/`.

### Service account

A machine user of an organization. It holds API tokens (`/service-accounts/{serviceAccountSlug}/tokens`). Feature: `app/src/features/service-accounts/`.

### Token and scope

A **token** authenticates a service account. Its value is returned once, when it is created. A **scope** is `read:<resource>` or `write:<resource>`; a token carries the scopes it was given. The resources are the ones of `app/src/lib/api/scopes.gen.ts`, generated from the contract, and the scope each operation requires is `OPERATION_SCOPES` in `app/src/lib/api/operation-scopes.gen.ts`. The billing domain reads the scopes of the session from its token (`app/src/lib/granted-scopes.ts`, through `useCanPerform`), only to hide the actions the API would refuse.

### Billing capabilities

`GET /billing/capabilities` says whether billing is on for the organization (`enabled`, and `disabledReason` when it is not), which providers can collect invoices and which `features` the running release ships. The console shows billing only when it answers `enabled`: the side navigation and the guards of the billing routes read it, and a failure to read it reads as off. Code: `app/src/domains/billing/`.

### Webhook

An outbound HTTP subscription to events. A webhook has a URL and a signing secret that the console reveals on demand, can be edited (its URL and its events; the secret stays), subscribes to event types such as `com.kaiten.license.v1.created`, and has a delivery history. The console calls its endpoints from `app/src/features/webhooks/webhooks.api.ts`; they are not in `app/openapi.yaml`, whose `webhooks` section declares the events. Feature: `app/src/features/webhooks/`.

### Delivery

One event published to one webhook. The delivery provider (Svix) holds it as a *message* with one or more *attempts*: the first, the retries it schedules after a failure, and any manual resend. The console's "delivery" is the message: the Deliveries column and dialog of the webhooks list count messages, and their status is the message's (a failed message that waits for a retry is "retrying"). A row of the History tab is one attempt. The payload of a delivery is kept for a limited time only. Feature: `app/src/features/webhooks/`.

### Audit trail

The record of the events of an organization: each entry has an `eventName`, an `eventType`, a `timestamp` and a `payload`. The API exposes it per instance (`GET /instances/{instanceSlug}/audit-trails`) and, through GraphQL, for the whole organization (`organizationAuditTrails`). The console shows all the events on `/audit-trail`, including those tied to no instance, such as a customer created, and one instance's events on its detail page. Each event the API emits has a label in the console, typed against the contract so that a new event fails the type check until it has one. Code: `app/src/domains/audit-trail/` and `app/src/features/audit-trail/`.

### Notification

An entry of a user's feed, built from the organization's audit trail and narrowed to the events the user subscribes to. Each user sets preferences per event and channel. Feature: `app/src/features/notifications/`.

## Architecture

### Assembler (thin route)

A TanStack route whose only job is to connect a URL to a feature component: it declares the path, runs the `loader`, reads the params and renders. It holds no business logic. `app/src/routes/customers/index.tsx` is one. See [routes as assemblers](./03-patterns/routes-as-assemblers.md).

### Barrel export

An `index.ts` that re-exports the public symbols of a folder. The root barrel of a feature is the API its routes use, and only routes import it:

```typescript
// app/src/features/customers/index.ts
export {
  CustomerDetailPageContent,
  CustomerFormDialog,
  CustomersPageContent,
} from './components';
export { customerQueryOptions } from './queries';
```

The barrels of the subfolders (`components/`, `hooks/`, `queries/`) are internal to the feature.

### Domain

A business module in `app/src/domains/` shared by several features of one sub-domain: aggregated queries, read models, pure logic, shared forms and components. Never a page. Examples: `customer-management`, `release-management`, `audit-trail`, `metadata-fields`. See [layers](./AI_CONTEXT.md#layers).

### Feature module

A product area in `app/src/features/`, such as `licenses` or `feature-flags`. It owns its screens, mutations, UI state and schemas, and exposes a route-level `index.ts`. Every feature documents itself in a `README.md` in its folder. A feature module is code and a [Feature](#feature) is data: the module `feature-catalog` shows the Features of the product, as `licenses` shows the licenses.

### Functional

A generic widget or layout in `app/src/functionals/` with non-trivial logic and several independent consumers, and no business contract. Examples: `table`, `filters`, `page`, `stat-card`, `cel-editor`, `route-tabs`. Import it as `@/functionals/<name>`. See [functionals](./01-architecture/functionals.md).

### Shared component

Generic UI in `app/src/components/`: the primitives of `ui/`, the form system, dialogs. No business vocabulary. See [components](./05-components/README.md).

### View model hook

A hook that assembles several data sources for a complex detail page and delegates to specialised hooks. `use-instance-detail-view-model.ts` in `app/src/features/instances/hooks/` delegates to `use-instance-detail-data`, `use-instance-detail-mutations` and `use-instance-detail-derived-state`.

## Data and state

### Generated client

The code in `app/src/api-client/`, generated from the OpenAPI contract and the GraphQL schema by `pnpm run generate` in `app/`. It holds the types, the SDK functions, the TanStack Query options, mutations and keys, and the Zod schemas. It is git-ignored and never edited by hand. See [generated code](./AI_CONTEXT.md#generated-code).

### REST and GraphQL

REST serves the standard operations on one resource. GraphQL serves the lists that carry joined data, such as customers with their instances (`customersWithInstancesQueryOptions`). An entity read through both needs both query keys invalidated after a mutation. See [query key invalidation](./02-conventions/query-key-invalidation.md).

### Query options

A `queryOptions({ queryKey, queryFn })` object that a route `loader` and a component both use, so they share one cache entry. `customersWithInstancesQueryOptions` is one; the generated client also produces them (`getCustomerOptions`).

### Query key

The identifier of a TanStack Query cache entry. Use the functions the client generates, such as `getLicensesQueryKey()`, and not a hand-written array, so an invalidation reaches every query under it.

### `ensureQueryData` and `useSuspenseQuery`

`ensureQueryData` is called in a route `loader`: it returns the cached data when it has them and fetches otherwise, so the data are ready before the first render. `useSuspenseQuery` reads that entry in the component and suspends until it is available.

### Invalidation helper

A function that invalidates every query key of one entity, called from the mutations that change it: `invalidateLicenseQueries` in `app/src/features/licenses/queries/license-query-options.ts`, `invalidateCustomerQueries` in `app/src/domains/customer-management/queries/customer-query-invalidation.ts`.

### Optimistic update

An update of the cache before the server confirms, rolled back on error. `optimisticDeleteCallbacks` in `app/src/lib/optimistic-mutations.ts` does it for deletions from a list.

### TanStack Store

The library for the UI state of a feature (a dialog that is open, a selection). Server data stays in TanStack Query. See [state management](./03-patterns/state-management.md).

### `useAppForm`

The app's TanStack Form hook, in `app/src/hooks/form.ts`, with the app's field components and submit button registered. Every form uses it; `withForm` and `withFieldGroup` come from the same file. See [forms](./03-patterns/forms.md).

## Patterns

### Dialog via route

A dialog controlled by the URL: a child route renders it while the parent route stays mounted. See [dialog via route](./03-patterns/dialog-via-route.md).

### Loader and Suspense

The loading pattern of a route: the `loader` preloads with `ensureQueryData`, the component reads with `useSuspenseQuery`. While a loader runs longer than the router's pending delay, the route's `pendingComponent` is shown (`RoutePending` in `app/src/components/route/`).

## Naming

| Type | Convention | Example |
| --- | --- | --- |
| Files | kebab-case (checked by lint) | `customer-table.tsx`, `use-feature-flag-form.ts` |
| Components | PascalCase | `CustomersTable`, `CustomerTableActions` |
| Hooks | `use` and camelCase | `useFeatureFlagForm`, `useToggleFeatureFlag` |
| Types | PascalCase | `Customer`, `FilterFieldDefinition` |
| Constants | UPPER_SNAKE_CASE | `MAX_PAGE_SIZE`, `ATTIO_CONNECTOR_NAME` |
| Routes | kebab-case segments, `$param` for a parameter | `/feature-flags/$featureFlagSlug` |
| Feature folders | kebab-case | `feature-flags/`, `service-accounts/` |

## Internationalization

### `useTranslation()`

The react-i18next hook that returns `t`, the translation function. It takes no argument here: keys are always written in full.

```typescript
const { t } = useTranslation();
t('Pages.Customers.title'); // 'Customers'
```

### Translation key

The path of a string in `app/src/lib/i18n/locales/en.ts`, such as `Pages.Licenses.Mutation.Form.Labels.name`. The first level is `Common`, `Pages`, `Features`, `Functionals`, `Errors` or `Sign`. A key is added to `en.ts` and `fr.ts`. See [i18n](./02-conventions/i18n.md).

### Interpolation

A variable injected into a string with `{{ }}`: `Common.confirmDeleteDescription` reads "This action cannot be undone. This will delete {{name}}", and `t('Common.confirmDeleteDescription', { name })` fills it.

### `changeLanguage()`

Exported by `app/src/lib/i18n/config.ts`. It changes the active language and stores it in the app settings. Call it instead of `i18n.changeLanguage()`.

## Tools

### Vite+

The toolchain that bundles Vite, Vitest, Oxlint and Oxfmt behind the `vp` command. The scripts of `app/package.json` call it; run them with `pnpm run`, for example `pnpm run lint`, `pnpm run fmt` or `pnpm run check`. See [scripts](./00-getting-started/scripts.md).

### Storybook

The component workshop. Stories are `*.stories.tsx` files in `stories/` folders next to their components. Run `pnpm run storybook` from `app/`. Stories also run as tests: see [integration tests](./06-testing/integration-tests.md).

### sonner

The toast library. Import `toast` from `sonner` directly: `import { toast } from 'sonner'`.

### SQLC

A Go code generator for SQL queries, used by the API and not by the frontend. There is one `sqlc.yaml` per module or infrastructure package, such as `api/internal/modules/licenses/infrastructure/db/sqlc.yaml`, and the generated `*.sql.go` files sit next to it. Regenerate with `task generate:sqlc` from the repository root.

## See also

- [Architecture overview](./01-architecture/overview.md)
- [Folder structure](./01-architecture/folder-structure.md)
- [Feature template](./04-features/_template/FEATURE_TEMPLATE.md)
- [Code style](./02-conventions/code-style.md)
