# Entitlement usage

Business rules and decorative meters shared by instances, entitlements, licenses and the dashboard. Import through `@/domains/entitlement-usage`.

## Projection

`projectUsage(input: UsageProjectionInput): UsageProjection` computes a linear window average from the supplied usage, effective grant, overage allowance (or already computed maximum), aggregation, bounds and clock. Only SUM and COUNT accumulate. Unlimited and lifetime counters, ended or invalid windows, less than one day elapsed and unused counters have no pace. An ON crossing carries its UTC instant and whole days remaining before the exclusive reset. A crossing at the reset is AFTER_RESET.

`getUsageOutlook(input): UsageOutlook` selects the grant, then its tolerated ceiling. A reached ceiling is a fact, except when the window has ended. A fact about a hard limit names the grant and its excess; one about a soft ceiling names that ceiling and the excess past it. A lifetime counter below its ceiling gets a reason rather than a date in the card, and all lifetime counters omit the compact outlook line. `formatUsageOutlook(outlook, options): string | null` provides full or compact English/French words using the supplied translator, locale and paired catalogue units. Unlimited counters have no sentence. All computations are pure and take the caller’s clock; components read it once per mount and accept `now` for tests.

The console computes this in the browser from the window’s average, not a series: there is no seasonality or prediction of future reports. Reports with `behavior: set` overwrite the counter, but SUM/COUNT are still read as if usage accumulated. The wording is therefore "at the present pace", not a promised exhaustion date. Credit pools call the same projection with consumed credits plus open holds.

## Meter

`UsageMeter` keeps its existing value, threshold, overage, size and width props. Optional `warningThresholdPercent` draws a dashed warning; an absent or zero percentage leaves the meter unchanged, and a grant of zero draws no warning mark or label. `warningBoundary(limit, percent): number | null` is a percentage of the grant, never the tolerated ceiling. At 1,000 granted with 25% tolerance, the grant is at 80% of the track and an 80% warning is at 64%.

The drawing is aria-hidden. Adjacent figures, warning label and words carry its meaning. Combined totals, highest per-resource counters and AI credit rows must not use an ordinary row’s warning/projection: sources, individual resources and the AI pool header own those interpretations. A lifetime counter can still have a warning without a dated pace. Status badges keep their existing saturation rule independently of the catalogue warning.
