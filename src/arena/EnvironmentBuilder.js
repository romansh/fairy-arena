import { normalizeArenaConfig } from '../core/ArenaConfig.js';

export class EnvironmentBuilder {
  constructor({ arena, physics, renderer, cloud, onApplied } = {}) {
    this._arena = arena;
    this._physics = physics;
    this._renderer = renderer;
    this._cloud = cloud;
    this._onApplied = onApplied;
  }

  rebuild(nextConfig) {
    const config = normalizeArenaConfig(nextConfig);
    this._physics?.setArenaConfig?.(config);
    this._renderer?.setArenaConfig?.(config);
    this._arena?.setArenaConfig?.(config);
    this._cloud?.setArenaConfig?.(config);
    this._onApplied?.(config);
    return config;
  }
}