-- name: GetAssignedLicenseAndEffectiveGrant :one
-- Core facts for one already-bound instance and entitlement. A single SELECT
-- takes both the assigned term and the effective grant from the same database
-- snapshot, without reading metering or billing state. An unknown or foreign
-- target returns no row; a known pair without a grant has a null grant ID.
SELECT i.id AS instance_id,
       i.organization_id,
       i.deployment_zone_id,
       i.license_id,
       i.start_license_date,
       i.end_license_date,
       e.id AS entitlement_id,
       e.type AS entitlement_type,
       iee.entitlement_id AS granted_entitlement_id,
       iee.value AS effective_value,
       iee.limit_cap_exceeded_overage_percent AS effective_overage_percent,
       iee.license_entitlement_id,
       iee.source,
       statement_timestamp()::timestamptz AS statement_started_at
FROM instance i
JOIN entitlement e
  ON e.id = sqlc.arg(entitlement_id)
 AND e.organization_id = i.organization_id
LEFT JOIN instance_effective_entitlement iee
  ON iee.instance_id = i.id
 AND iee.organization_id = i.organization_id
 AND iee.entitlement_id = e.id
WHERE i.id = sqlc.arg(instance_id)
  AND i.organization_id = sqlc.arg(organization_id);
