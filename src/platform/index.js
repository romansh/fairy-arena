// Entry point of the platform layer. main.js and Game share one platform / analytics pair
// through these getters, so no wiring has to be passed around.

import { createPlatform } from './Platform.js';
import { createAnalytics } from './Analytics.js';

export { createPlatform } from './Platform.js';
export { createAnalytics, FunnelEvents, FUNNEL_STORAGE_KEY } from './Analytics.js';
export { createSafeStorage } from './storage.js';

let sharedPlatform = null;
let sharedAnalytics = null;

/** The page-wide platform facade (created on first use; call .init() once at boot). */
export function getPlatform() {
  if (!sharedPlatform) sharedPlatform = createPlatform();
  return sharedPlatform;
}

/**
 * The page-wide funnel analytics. The funnel is debugging telemetry rewritten after every event,
 * so it stays in the page's own localStorage and not in the portal's (size-limited) data module.
 */
export function getAnalytics() {
  if (!sharedAnalytics) sharedAnalytics = createAnalytics();
  return sharedAnalytics;
}

/** Tests only: forget the shared instances. */
export function resetSharedPlatform() {
  sharedPlatform = null;
  sharedAnalytics = null;
}
