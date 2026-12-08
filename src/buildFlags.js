/* global __FA_DEV_TOOLS__, __FA_STATS__, __FA_ADS__ */
// Build switches. Vite replaces the globals with `true` / `false` at build time
// (vite.config.js: resolveBuildFlags), so everything behind a false flag is dead code and is
// dropped from the bundle together with the modules only that code imports.
//
//   DEV_TOOLS  developer / admin surface: the tuning panel, the arena editor and its preview,
//              the developer block of the pause menu, free-fly spectator, the F4 / F8 keys,
//              `?dev=1` and the other test-only URL switches (`?onboarding=`, `?capture=`,
//              `?quality=`), tuning / arena overrides kept in localStorage.
//   STATS      statistics: the funnel analytics (platform/Analytics.js, window.__fairyArenaFunnel,
//              the optional beacon), the frame-time monitor (`?perf=1`, F3,
//              window.__fairyArenaPerf) and the boot user-timing marks.
//
//   ADS        advertising: the midgame ad between rounds and every rewarded offer (the revive
//              button on the loss screen, the boost cards after a won round). Off = the platform
//              facade reports "no ads" from the start, so nothing is offered and nothing is
//              requested (platform/Platform.js). The rest of the SDK keeps working.
//
// DEV_TOOLS and STATS are on everywhere except the portal build (`vite build --mode crazygames`),
// where they are off unless asked for: FA_DEV_TOOLS=1 / FA_STATS=1 in the environment or in
// `.env.crazygames`. ADS is on everywhere unless FA_ADS=0 is set: `npm run build:crazygames:basic`
// is the portal build for the Basic Launch stage, where the portal disables ads and rejects a game
// that still shows "rewarded ad buttons without effect". Code that runs without Vite (a Node
// script importing a module) gets all three on.

export const DEV_TOOLS = typeof __FA_DEV_TOOLS__ === 'boolean' ? __FA_DEV_TOOLS__ : true;
export const STATS = typeof __FA_STATS__ === 'boolean' ? __FA_STATS__ : true;
export const ADS = typeof __FA_ADS__ === 'boolean' ? __FA_ADS__ : true;
