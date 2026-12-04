import { describe, expect, it } from 'vitest';
import {
  CURSOR_DEAD_ZONE,
  CURSOR_FULL_DEFLECTION,
  TOUCH_STICK_BASE_RADIUS_PX,
  TOUCH_STICK_DEAD_ZONE,
  clampToRadius,
  cursorSteer,
  getTouchStickRadius,
  shapeSteerAxis,
  stickSteer,
} from '../src/core/steering.js';

describe('shapeSteerAxis', () => {
  it('is zero inside the dead zone, both ways', () => {
    expect(shapeSteerAxis(0, 0.1, 0.7)).toBe(0);
    expect(shapeSteerAxis(0.1, 0.1, 0.7)).toBe(0);
    expect(shapeSteerAxis(-0.09, 0.1, 0.7)).toBe(0);
  });

  it('saturates at full deflection and beyond', () => {
    expect(shapeSteerAxis(0.7, 0.1, 0.7)).toBe(1);
    expect(shapeSteerAxis(5, 0.1, 0.7)).toBe(1);
    expect(shapeSteerAxis(-0.95, 0.1, 0.7)).toBe(-1);
  });

  it('grows smoothly and monotonically in between, with no jump at the dead-zone edge', () => {
    let previous = 0;
    for (let v = 0.1; v <= 0.7 + 1e-9; v += 0.01) {
      const shaped = shapeSteerAxis(v, 0.1, 0.7);
      expect(shaped).toBeGreaterThanOrEqual(previous);
      expect(shaped - previous).toBeLessThan(0.05); // no step anywhere
      previous = shaped;
    }
    expect(shapeSteerAxis(0.1001, 0.1, 0.7)).toBeLessThan(1e-6);
    expect(shapeSteerAxis(0.4, 0.1, 0.7)).toBeCloseTo(0.5, 9); // halfway in = half command
  });

  it('keeps the sign and is symmetric', () => {
    for (const v of [0.2, 0.35, 0.5, 0.65]) {
      expect(shapeSteerAxis(-v, 0.1, 0.7)).toBeCloseTo(-shapeSteerAxis(v, 0.1, 0.7), 12);
    }
  });

  it('treats non-numbers as neutral', () => {
    expect(shapeSteerAxis(NaN, 0.1, 0.7)).toBe(0);
    expect(shapeSteerAxis(undefined, 0.1, 0.7)).toBe(0);
  });
});

describe('cursorSteer', () => {
  const HALF_W = 400;
  const HALF_H = 300;

  it('flies straight with the cursor at (or near) the centre', () => {
    expect(cursorSteer(0, 0, HALF_W, HALF_H)).toEqual({ x: 0, y: 0 });
    const nearCentre = cursorSteer(HALF_W * CURSOR_DEAD_ZONE * 0.9, -HALF_H * CURSOR_DEAD_ZONE * 0.9, HALF_W, HALF_H);
    expect(nearCentre.x).toBe(0);
    expect(nearCentre.y).toBe(0);
  });

  it('turns right / left and climbs / dives with the offset (screen y points down)', () => {
    expect(cursorSteer(200, 0, HALF_W, HALF_H).x).toBeGreaterThan(0);
    expect(cursorSteer(-200, 0, HALF_W, HALF_H).x).toBeLessThan(0);
    expect(cursorSteer(0, -150, HALF_W, HALF_H).y).toBeGreaterThan(0); // above the centre: up
    expect(cursorSteer(0, 150, HALF_W, HALF_H).y).toBeLessThan(0);
  });

  it('reaches the full command at about 70 % of the half-size, per axis', () => {
    expect(CURSOR_FULL_DEFLECTION).toBeCloseTo(0.7, 9);
    expect(cursorSteer(HALF_W * 0.7, 0, HALF_W, HALF_H).x).toBe(1);
    expect(cursorSteer(0, HALF_H * 0.7, HALF_W, HALF_H).y).toBe(-1);
    expect(cursorSteer(HALF_W * 0.69, 0, HALF_W, HALF_H).x).toBeLessThan(1);
    expect(cursorSteer(HALF_W, -HALF_H, HALF_W, HALF_H)).toEqual({ x: 1, y: 1 });
  });

  it('copes with an empty canvas', () => {
    expect(cursorSteer(10, 10, 0, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe('touch stick', () => {
  it('uses about 70 px, a bit smaller on small phones and larger on tablets', () => {
    expect(getTouchStickRadius(854, 480)).toBe(TOUCH_STICK_BASE_RADIUS_PX);
    expect(getTouchStickRadius(844, 390)).toBeLessThan(70);
    expect(getTouchStickRadius(844, 390)).toBeGreaterThanOrEqual(59);
    expect(getTouchStickRadius(1024, 768)).toBeGreaterThan(70);
    expect(getTouchStickRadius(1024, 768)).toBeLessThanOrEqual(91);
    expect(getTouchStickRadius(undefined, undefined)).toBe(TOUCH_STICK_BASE_RADIUS_PX);
  });

  it('is neutral inside its dead zone and full at the radius', () => {
    const r = 70;
    expect(stickSteer(r * TOUCH_STICK_DEAD_ZONE * 0.9, 0, r)).toEqual({ x: 0, y: 0 });
    expect(stickSteer(r, 0, r).x).toBe(1);
    expect(stickSteer(-r * 2, 0, r).x).toBe(-1);
    expect(stickSteer(0, -r, r).y).toBe(1); // drag up = climb
    expect(stickSteer(0, r, r).y).toBe(-1);
    const half = stickSteer(r * 0.5, 0, r).x;
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.8);
  });

  it('keeps the knob inside the ring', () => {
    expect(clampToRadius(30, 40, 70)).toEqual({ x: 30, y: 40 });
    const clamped = clampToRadius(300, 400, 70);
    expect(Math.hypot(clamped.x, clamped.y)).toBeCloseTo(70, 9);
    expect(clamped.x / clamped.y).toBeCloseTo(0.75, 9);
  });
});
