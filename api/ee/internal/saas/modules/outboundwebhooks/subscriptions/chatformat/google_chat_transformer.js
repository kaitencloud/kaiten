// Rewrites a Kaiten event as a Google Chat text message, for an endpoint whose
// URL is a Chat incoming webhook: Chat refuses a body that is not a message.
//
// The title comes from the event type, so every event gets an exact one with no
// table to keep up to date:
//   com.kaiten.instance.entitlement.v1.usage_reached -> Instance Entitlement Usage Reached
function handler(webhook) {
  const payload = webhook.payload || {};
  const eventName = payload.name || "UNKNOWN_EVENT";
  const data = payload.data || {};
  const headers = payload.headers || {};

  const titleCase = (segments) =>
    segments
      .join("_")
      .split("_")
      .filter((word) => word)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(" ");

  // com.kaiten.<entity>[.<sub-entity>].v<N>.<action>; anything else falls back
  // to the event name.
  const parts = (payload.type || "").split(".");
  const versionAt = parts.findIndex((part) => /^v\d+$/.test(part));
  let title = titleCase([eventName]);
  if (versionAt > 2 && versionAt < parts.length - 1) {
    title = titleCase(parts.slice(2, versionAt)) + " " + titleCase(parts.slice(versionAt + 1));
  }

  // Entity snapshots are camelCase, change records snake_case.
  const target =
    data.name ||
    data.slug ||
    data.entitlementSlug ||
    data.entitlement_slug ||
    data.flagSlug ||
    data.flag_slug ||
    data.version ||
    data.id;

  const lines = [
    "*" + title + (target ? " • " + target : "") + "*",
    "Kaiten • Event: `" + eventName + "`",
  ];

  const meta = [];
  if (data.id) meta.push("Id: `" + data.id + "`");
  if (data.slug) meta.push("Slug: `" + data.slug + "`");
  if (data.status) meta.push("Status: `" + data.status + "`");
  // A usage event names its Instance in the headers only.
  if (headers.instance_id && headers.instance_id !== data.id) {
    meta.push("Instance: `" + headers.instance_id + "`");
  }
  if (meta.length > 0) lines.push(meta.join(" | "));

  webhook.payload = { text: lines.join("\n") };

  return webhook;
}
