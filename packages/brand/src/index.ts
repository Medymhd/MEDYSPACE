// Single source of truth for product identity.
// Change these values to rebrand the entire workspace - no other file
// contains a hard-coded product name.
export const BRAND = {
  name: "VELARI",
  // Keep the app id and storage prefix stable so existing desktop installs
  // keep their saved session, theme and persona after the rebrand.
  id: "com.medyspace.app",
  storagePrefix: "medyspace",
  displayShort: "VELARI",
} as const;

export const APP_NAME = BRAND.name;
export const APP_ID = BRAND.id;
export const STORAGE_PREFIX = BRAND.storagePrefix;
