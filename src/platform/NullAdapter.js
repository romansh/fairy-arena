// The adapter used when no portal SDK is available (plain web build, local dev, a blocked
// or disabled SDK, a failed init). Every call is a no-op and ads are never available.

export function createNullAdapter(environment = 'none') {
  return {
    name: 'none',
    environment,
    adsAvailable: false,
    data: null,
    loadingStart() {},
    loadingStop() {},
    gameplayStart() {},
    gameplayStop() {},
    happytime() {},
    reportProgress() {},
    requestAd() {},
    async hasAdblock() {
      return false;
    },
    getMuted() {
      return false;
    },
    getDeviceType() {
      return null;
    },
    addSettingsListener() {},
    removeSettingsListener() {},
  };
}
