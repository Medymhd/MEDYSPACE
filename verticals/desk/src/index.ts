import type { VerticalRegistration } from "@app/agent-sdk";
import { deskManifest } from "./manifest.js";

export * from "./manifest.js";
export * from "./agents.js";

/**
 * Registered with the platform at boot. Routes and tools are added as the
 * Desk workflow lands; the manifest and agent registry are the first
 * stable surface.
 */
export const vertical: VerticalRegistration = {
  manifest: deskManifest,
};
