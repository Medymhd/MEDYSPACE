import type { VerticalRegistration } from "@app/agent-sdk";
import { frontDeskManifest } from "./manifest.js";

export * from "./manifest.js";
export * from "./agents.js";

/**
 * Registered with the platform at boot. Routes and tools are added as the
 * Front Desk workflow lands; the manifest and agent registry are the first
 * stable surface.
 */
export const vertical: VerticalRegistration = {
  manifest: frontDeskManifest,
};
