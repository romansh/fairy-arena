import * as THREE from 'three';
import {
  SCREEN_SHAKE_DECAY, CHAOS_ESCALATION_RATE, CHAOS_DECAY_RATE,
  BLOOM_INTENSITY_BASE, BLOOM_INTENSITY_CHAOS
} from '../constants.js';
import { clamp, lerp } from '../utils/math.js';

export class JuiceSystem {
  constructor(renderer) {
    this._renderer = renderer;
    this.chaosLevel = 0;

    // screen shake
    this._shakeIntensity = 0;
    this._shakeOffset = new THREE.Vector3();

    // vignette (DOM-based)
    this._vignette = document.createElement('div');
    this._vignette.style.cssText = `
      position:fixed; top:0; left:0; width:100%; height:100%;
      pointer-events:none; z-index:5; opacity:0;
      background: radial-gradient(ellipse at center, transparent 50%, rgba(255,0,0,0.4) 100%);
    `;
    document.body.appendChild(this._vignette);

    // speed lines (DOM overlays)
    this._speedLines = document.createElement('div');
    this._speedLines.style.cssText = `
      position:fixed; top:0; left:0; width:100%; height:100%;
      pointer-events:none; z-index:4; opacity:0;
      background: radial-gradient(ellipse at center, transparent 30%, rgba(255,255,255,0.05) 100%);
    `;
    document.body.appendChild(this._speedLines);

    // flash overlay
    this._flash = document.createElement('div');
    this._flash.style.cssText = `
      position:fixed; top:0; left:0; width:100%; height:100%;
      pointer-events:none; z-index:6; opacity:0; background:#fff;
      transition: opacity 0.1s;
    `;
    document.body.appendChild(this._flash);

    this._vignetteIntensity = 0;
    this._baseFOV = 65;
    this._lastVignetteOp = '';
    this._lastSpeedOp = '';
    this._lastFlashOp = '';
  }

  update(dt) {
    // decay chaos
    this.chaosLevel = Math.max(0, this.chaosLevel - CHAOS_DECAY_RATE);

    // screen shake decay
    this._shakeIntensity *= SCREEN_SHAKE_DECAY;
    if (this._shakeIntensity > 0.01) {
      this._shakeOffset.set(
        (Math.random() - 0.5) * this._shakeIntensity,
        (Math.random() - 0.5) * this._shakeIntensity,
        (Math.random() - 0.5) * this._shakeIntensity * 0.3,
      );
      this._renderer.setShake(this._shakeOffset);
    } else {
      this._shakeOffset.set(0, 0, 0);
      this._renderer.setShake(this._shakeOffset);
    }

    // vignette decay — skip DOM write when already at 0
    this._vignetteIntensity *= 0.93;
    const vigOp = this._vignetteIntensity > 0.005 ? Math.min(1, this._vignetteIntensity).toFixed(3) : '0';
    if (vigOp !== this._lastVignetteOp) {
      this._vignette.style.opacity = vigOp;
      this._lastVignetteOp = vigOp;
    }

    // speed lines based on chaos — skip DOM write when unchanged
    const speedLineOpacity = clamp(this.chaosLevel - 0.4, 0, 0.3);
    const slOp = speedLineOpacity > 0.005 ? speedLineOpacity.toFixed(3) : '0';
    if (slOp !== this._lastSpeedOp) {
      this._speedLines.style.opacity = slOp;
      this._lastSpeedOp = slOp;
    }

    // dynamic FOV based on chaos
    const fovBoost = this.chaosLevel * 8;
    this._renderer.setFOV(this._baseFOV + fovBoost);

    // bloom simulation via tone mapping exposure
    const bloom = lerp(BLOOM_INTENSITY_BASE, BLOOM_INTENSITY_CHAOS, this.chaosLevel);
    this._renderer.renderer.toneMappingExposure = 0.9 + bloom * 0.3;

    // flash decay — skip DOM write when already at 0
    const flashOpacity = parseFloat(this._flash.style.opacity);
    if (flashOpacity > 0) {
      const newFlashOp = Math.max(0, flashOpacity - dt * 8).toFixed(3);
      if (newFlashOp !== this._lastFlashOp) {
        this._flash.style.opacity = newFlashOp;
        this._lastFlashOp = newFlashOp;
      }
    }
  }

  addScreenShake(intensity) {
    this._shakeIntensity = Math.min(this._shakeIntensity + intensity, 2);
  }

  addDamageVignette(intensity) {
    this._vignetteIntensity = Math.min(this._vignetteIntensity + intensity * 0.5, 1);
  }

  triggerKillFlash() {
    this._flash.style.opacity = '0.15';
    this.chaosLevel = Math.min(1, this.chaosLevel + CHAOS_ESCALATION_RATE);
  }

  triggerMultiKill() {
    this._flash.style.opacity = '0.25';
    this.chaosLevel = Math.min(1, this.chaosLevel + CHAOS_ESCALATION_RATE * 2.5);
  }

  onExplosion(distance) {
    const intensity = clamp(1 - distance / 15, 0, 1);
    this.addScreenShake(intensity * 0.8);
    this.chaosLevel = Math.min(1, this.chaosLevel + 0.03);
  }

  onPlayerHit(damage) {
    const intensity = damage / 40;
    this.addDamageVignette(intensity);
    this.addScreenShake(intensity * 0.4);
  }

  getChaosLevel() {
    return this.chaosLevel;
  }
}
