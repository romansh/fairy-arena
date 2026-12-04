// Runs the ads the AdPlacements policy allows: the midgame ad between two rounds and rewarded
// offers. It owns the policy instance, the one-time adblock check and the analytics for ads.
// Game gives it the platform facade and the funnel; both are optional and every call is a safe
// no-op without them (no SDK, adblock, a disabled environment: no request, no delay).
//
// The platform facade never throws and resolves when an ad is over or could not be shown; it also
// stops gameplay and tells Game to pause and mute for the whole ad. This module only decides when
// to ask and holds the next round back while a midgame request is open.

import { AdPlacements } from './AdPlacements.js';

/**
 * How long a midgame request may keep the next round waiting for the ad to START. When no ad is
 * coming the SDK says so quickly (adCooldown / adblock / unfilled), so this wait only matters when
 * one is: a video ad can take a few seconds to load, and an ad that pops up after the player has
 * started flying is the worst outcome (it freezes the game mid-round). If the SDK is silent for
 * this long the next round goes ahead anyway; an ad that still shows up afterwards freezes the
 * game like any other (the facade stops gameplay), nothing is lost.
 * Once an ad is on screen the round waits for it to finish, however long it is.
 * Not measured against the live portal: tune it there.
 */
export const MIDGAME_START_WAIT_MS = 6000;

/**
 * @param {object} options
 * @param {object} [options.platform]    platform facade (src/platform/Platform.js)
 * @param {object} [options.analytics]   funnel analytics ({ track })
 * @param {AdPlacements} [options.placements]
 * @param {Promise} [options.ready]      resolves when the platform finished init (default: platform.init())
 * @param {number} [options.startWaitMs]
 */
export function createAdBreaks({
  platform = null,
  analytics = null,
  placements = new AdPlacements(),
  ready = null,
  startWaitMs = MIDGAME_START_WAIT_MS,
} = {}) {
  let rewardedBusy = false;
  let adblockPromise = null;
  let detachAdState = null;

  function track(name, props) {
    try {
      analytics?.track?.(name, props);
    } catch {
      // telemetry must never break an ad flow
    }
  }

  function adsAvailable() {
    try {
      return platform?.adsAvailable?.() === true;
    } catch {
      return false;
    }
  }

  function adActive() {
    try {
      return platform?.isAdActive?.() === true;
    } catch {
      return false;
    }
  }

  /**
   * Resolves the adblock question once (after the platform finished init, so the answer is the real
   * one) and caches it in the policy. Idempotent; the promise never rejects.
   */
  function primeAdblock() {
    if (adblockPromise) return adblockPromise;
    adblockPromise = Promise.resolve(ready ?? platform?.init?.())
      .catch(() => {})
      .then(() => platform?.hasAdblock?.())
      .then(
        (blocked) => placements.setAdblock(blocked === true),
        () => placements.setAdblock(false),
      )
      .then(() => placements.adblock);
    return adblockPromise;
  }

  /** A rewarded ad that actually started counts for the portal rule even if it ends without a reward. */
  function attach() {
    if (detachAdState || typeof platform?.onAdStateChange !== 'function') return;
    try {
      detachAdState = platform.onAdStateChange((state) => {
        if (state?.active === true && state?.type === 'rewarded') placements.noteRewardedShown();
      });
    } catch {
      detachAdState = null;
    }
  }

  function dispose() {
    try {
      detachAdState?.();
    } catch {
      // ignore
    }
    detachAdState = null;
  }

  /**
   * The break between two rounds is over and `proceed` would start the next round. Runs `proceed`
   * at once when no midgame ad is allowed (returns false), otherwise requests the ad and runs it
   * when the request settled, shown or not (returns true). `proceed` runs exactly once.
   */
  function runMidgameBreak(proceed) {
    const decision = placements.canRequestMidgame({ adsAvailable: adsAvailable() });
    if (!decision.allowed || adActive()) {
      proceed();
      return false;
    }

    placements.noteMidgameRequested();
    const placement = decision.placement;
    track('ad_requested', { type: 'midgame', placement });

    let released = false;
    let timer = null;
    const release = () => {
      if (released) return;
      released = true;
      if (timer !== null) globalThis.clearTimeout(timer);
      timer = null;
      proceed();
    };
    // A request that never starts must not hold the round hostage (see MIDGAME_START_WAIT_MS).
    timer = globalThis.setTimeout(() => {
      timer = null;
      if (!adActive()) release();
    }, startWaitMs);

    let request;
    try {
      request = platform.requestMidgameAd();
    } catch {
      request = null;
    }
    Promise.resolve(request)
      .then((result) => result, () => null)
      .then((result) => {
        const shown = result?.shown === true;
        track('ad_result', { type: 'midgame', placement, shown, reason: shown ? undefined : (result?.reason ?? 'other') });
        release();
      });
    return true;
  }

  /**
   * Requests one rewarded ad. Resolves { rewarded, reason? } and never rejects. Only a finished
   * ad rewards; an error, a close, no fill, an adblock or a busy platform do not.
   */
  async function requestRewarded(placement) {
    if (rewardedBusy || adActive() || !adsAvailable()) {
      return { rewarded: false, reason: rewardedBusy || adActive() ? 'busy' : 'unavailable' };
    }
    rewardedBusy = true;
    track('ad_requested', { type: 'rewarded', placement });
    let result = null;
    try {
      result = await platform.requestRewardedAd();
    } catch {
      result = null;
    }
    rewardedBusy = false;
    const rewarded = result?.rewarded === true;
    if (rewarded) placements.noteRewardedShown();
    const reason = rewarded ? undefined : (result?.reason ?? 'other');
    track('ad_result', { type: 'rewarded', placement, rewarded, reason });
    return rewarded ? { rewarded: true } : { rewarded: false, reason };
  }

  attach();
  primeAdblock();

  return { placements, primeAdblock, runMidgameBreak, requestRewarded, dispose };
}
