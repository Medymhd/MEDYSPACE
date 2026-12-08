import type { VerticalManifest } from "@app/contracts";

/**
 * MEDYSPACE Front Desk.
 *
 * A digital front office: outbound (Reach), follow-up, reception and a
 * supervisor that keeps every message in the MEDYSPACE voice.
 *
 * Brand-neutral id stays "front-desk"; the display name is user-facing.
 */
export const frontDeskManifest: VerticalManifest = {
  id: "front-desk",
  version: "0.1.0",
  displayName: "Front Desk",
  requiredCapabilities: ["chat", "structured_output", "streaming"],
  requiredPermissions: ["gmail.read", "gmail.send", "calendar.read", "crm.write"],
  routes: [],
  tools: [],
  retentionDefaults: "retain_30d",
  overlay: { mode: "none" },
};
