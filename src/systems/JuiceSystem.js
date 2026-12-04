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
      background: radial-gradient(ellipse at center, rgba(255,255,255,0) 46%, rgba(255,124,158,0.22) 78%, rgba(120,24,62,0.5) 100%);
    `;
    document.body.appendChild(this._vignette);

    // speed lines (DOM overlays)
    this._speedLines = document.createElement('div');
    this._speedLines.style.cssText = `
      position:fixed; top:0; left:0; width:100%; height:100%;
      pointer-events:none; z-index:4; opacity:0;
      mix-blend-mode:screen;
      background:
        repeating-linear-gradient(102deg, rgba(255,255,255,0) 0 18px, rgba(255,255,255,0.08) 18px 24px, rgba(255,255,255,0) 24px 46px),
        radial-gradient(ellipse at center, rgba(255,255,255,0) 26%, rgba(255,183,222,0.16) 66%, rgba(162,228,255,0.26) 100%);
      background-size: 180px 180px, 100% 100%;
    `;
    document.body.appendChild(this._speedLines);

    // flash overlay
    this._flash = document.createElement('div');
    this._flash.style.cssText = `
      position:fixed; top:0; left:0; width:100%; height:100%;
      pointer-events:none; z-index:6; opacity:0;
      background: radial-gradient(circle at center, rgba(255,255,255,0.95) 0%, rgba(255,226,244,0.72) 48%, rgba(190,234,255,0.28) 100%);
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
    // The decay rates below are per 60 Hz frame; scale them so shake and flashes last the
    // same time at 30 fps on a weak machine and at 144 Hz.
    const frames = Number.isFinite(dt) && dt > 0 ? Math.min(dt * 60, 6) : 1;

    // decay chaos
    this.chaosLevel = Math.max(0, this.chaosLevel - CHAOS_DECAY_RATE * frames);

    // screen shake decay
    this._shakeIntensity *= Math.pow(SCREEN_SHAKE_DECAY, frames);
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
    this._vignetteIntensity *= Math.pow(0.93, frames);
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
    this._speedLines.style.transform = `scale(${(1 + this.chaosLevel * 0.05).toFixed(3)}) rotate(${(this.chaosLevel * 3.5).toFixed(2)}deg)`;

    // dynamic FOV based on chaos
    const fovBoost = this.chaosLevel * 8;
    this._renderer.setFOV(this._baseFOV + fovBoost);

    // bloom simulation via tone mapping exposure
    const bloom = lerp(BLOOM_INTENSITY_BASE, BLOOM_INTENSITY_CHAOS, this.chaosLevel);
    this._renderer.renderer.toneMappingExposure = 1.02 + bloom * 0.32;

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
