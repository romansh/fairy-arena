// Thin wrapper over the CrazyGames HTML5 SDK v3 (window.CrazyGames.SDK).
// The SDK object is passed in so tests can hand over a fake. The adapter lets SDK errors
// propagate: createPlatform() wraps every call so nothing ever reaches the game.

export class CrazyGamesAdapter {
  constructor(sdk) {
    this.sdk = sdk;
    this.name = 'crazygames';
  }

  /** On a domain the SDK is not enabled for ('disabled') every SDK call throws. */
  static isDisabled(sdk) {
    try {
      return sdk?.environment === 'disabled';
    } catch {
      return false;
    }
  }

  /** 'local' | 'crazygames' | 'disabled' (or 'unknown' if the SDK does not say). */
  get environment() {
    try {
      const value = this.sdk?.environment;
      return typeof value === 'string' && value ? value : 'unknown';
    } catch {
      return 'unknown';
    }
  }

  /** Requestable. In the 'local' environment the SDK shows an overlay text instead of an ad. */
  get adsAvailable() {
    return !CrazyGamesAdapter.isDisabled(this.sdk);
  }

  /** The SDK's localStorage clone, or null when this SDK has no data module. */
  get data() {
    const data = this.sdk?.data;
    return data && typeof data.getItem === 'function' && typeof data.setItem === 'function' ? data : null;
  }

  /** Initialises the SDK (required before anything else). Resolves { environment }, rejects with the SDK error. */
  async init() {
    if (CrazyGamesAdapter.isDisabled(this.sdk)) return { environment: 'disabled' };
    await this.sdk.init();
    return { environment: this.environment };
  }

  loadingStart() {
    this.sdk.game.loadingStart();
  }

  loadingStop() {
    this.sdk.game.loadingStop();
  }

  gameplayStart() {
    this.sdk.game.gameplayStart();
  }

  gameplayStop() {
    this.sdk.game.gameplayStop();
  }

  happytime() {
    this.sdk.game.happytime();
  }

  reportProgress(percent) {
    this.sdk.game.reportGameCompletedPercentage(percent);
  }

  /** type: 'midgame' | 'rewarded'. callbacks: { adStarted, adFinished, adError(error) }. */
  requestAd(type, callbacks) {
    this.sdk.ad.requestAd(type, {
      adStarted: callbacks.adStarted,
      adFinished: callbacks.adFinished,
      adError: callbacks.adError,
    });
  }

  async hasAdblock() {
    return (await this.sdk.ad.hasAdblock()) === true;
  }

  /** The portal's mute switch. It overrides the game's own sound toggle. */
  getMuted() {
    return this.sdk.game?.settings?.muteAudio === true;
  }

  /**
   * Device type from the SDK's system info, a synchronous property documented at
   * docs.crazygames.com/sdk/user: "desktop" | "tablet" | "mobile". The facade validates the value.
   */
  getDeviceType() {
    return this.sdk.user?.systemInfo?.device?.type;
  }

  addSettingsListener(listener) {
    this.sdk.game.addSettingsChangeListener(listener);
  }

  removeSettingsListener(listener) {
    this.sdk.game.removeSettingsChangeListener(listener);
  }
}
