export * from "./manifest.js";
export * from "./agents.js";
export * from "./backend.js";

/**
 * The mounted vertical. `backend.ts` exports the full registration (manifest +
 * routes), so the platform discovers the real handlers at boot.
 */
export { vertical } from "./backend.js";
