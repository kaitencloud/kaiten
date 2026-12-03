function handler(webhook) {
  const payload = webhook.payload || {};
  const eventName = payload.name || "UNKNOWN_EVENT";
  const eventType = payload.type || "";
  const eventData = payload.data || {};

  // 1. Mappage chirurgical des couleurs et actions depuis ton outbox Go
  let color = "#36C5F0"; // Bleu par défaut (Actions neutres)
  let actionWord = "Updated";

  if (eventName.endsWith("_CREATED")) {
    color = "#2EB67D"; actionWord = "Created";
  } else if (eventName.endsWith("_UPDATED")) {
    color = "#ECB22E"; actionWord = "Updated";
  } else if (eventName.endsWith("_DELETED")) {
    color = "#E01E5A"; actionWord = "Deleted";
  } else if (eventName === "CUSTOMER_CREATION_REJECTED") {
    color = "#E01E5A"; actionWord = "Creation Rejected";
  } else if (eventName === "RELEASE_DEPLOYED") {
    color = "#2EB67D"; actionWord = "Release Deployed";
  } else if (eventName === "FEATURE_FLAG_EVALUATED") {
    color = "#742EC8"; actionWord = "Evaluated";
  } else if (eventName === "INSTANCE_STATUS_CHANGED") {
    color = "#ECB22E"; actionWord = "Status Changed";
  } else if (eventName === "INSTANCE_LIFECYCLE_STAGE_CHANGED") {
    color = "#ECB22E"; actionWord = "Stage Changed";
  } else if (eventName === "INSTANCE_DEPLOYED") {
    color = "#2EB67D"; actionWord = "Deployed";
  } else if (eventName === "INSTANCE_MIGRATED") {
    color = "#ECB22E"; actionWord = "Migrated";
  } else if (eventName === "INSTANCE_ENTITLEMENT_USAGE_REACHED") {
    color = "#E01E5A"; actionWord = "Usage Reached";
  } else if (eventName === "ENTITLEMENT_USAGE_REPORT_ACCEPTED") {
    color = "#2EB67D"; actionWord = "Usage Report Accepted";
  } else if (eventName === "ENTITLEMENT_USAGE_REPORT_REJECTED") {
    color = "#E01E5A"; actionWord = "Usage Report Rejected";
  } else if (eventName === "ENTITLEMENT_VALUE_GET") {
    color = "#36C5F0"; actionWord = "Value Requested";
  } else if (eventName === "LICENSE_ENTITLEMENT_ASSIGNED") {
    color = "#2EB67D"; actionWord = "Entitlement Assigned";
  } else if (eventName === "LICENSE_ENTITLEMENT_UNASSIGNED") {
    color = "#E01E5A"; actionWord = "Entitlement Unassigned";
  } else if (eventName === "LICENSE_ENTITLEMENT_UPDATED") {
    color = "#ECB22E"; actionWord = "Entitlement Updated";
  } else if (eventName === "METADATA_FIELD_ARCHIVED") {
    color = "#616061"; actionWord = "Archived";
  } else if (eventName === "METADATA_FIELD_UNARCHIVED") {
    color = "#2EB67D"; actionWord = "Unarchived";
  } else if (eventName === "METADATA_FIELD_REORDERED") {
    color = "#ECB22E"; actionWord = "Reordered";
  }

  // 2. Extraction du module (ex: com.kaiten.deployment_zone.v1.created -> Deployment Zone)
  let entityName = "Resource";
  if (eventType) {
    const parts = eventType.split('.');
    if (parts.length > 2) {
      entityName = parts[2]
        .split('_')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
    }
  }

  // 3. Extraction du nom de la cible principale (John Mc Lane, v1.0.0, etc.)
  const target = eventData.name || eventData.slug || eventData.flagSlug || eventData.version || eventData.id || "N/A";

  // 4. Ligne 1 : Titre en gras (Correction des espaces pour le gras Slack)
  let blocks = [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: "*" + entityName + " " + actionWord + " • " + target + "*"
      }
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: "Kaiten Engine • Event: `" + eventName + "`"
        }
      ]
    }
  ];

  // 5. Ligne 3 : Métadonnées sur une ligne isolée
  let technicalMeta = [];
  if (eventData.id) technicalMeta.push("Id: `" + eventData.id + "`");
  if (eventData.slug) technicalMeta.push("Slug: `" + eventData.slug + "`");
  if (eventData.flagSlug && !eventData.slug) technicalMeta.push("Flag Slug: `" + eventData.flagSlug + "`");
  if (eventData.status) technicalMeta.push("Status: `" + eventData.status + "`");

  if (technicalMeta.length > 0) {
    blocks.push({
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: technicalMeta.join(" | ")
        }
      ]
    });
  }

  // 6. Payload final encapsulé
  webhook.payload = {
    text: "Kaiten: " + entityName + " " + actionWord,
    attachments: [
      {
        color: color,
        blocks: blocks
      }
    ]
  };

  return webhook;
}
