/**
 * TracerSystem — renders bullet tracers as instanced stretched sprites.
 *
 * WebGL commonly clamps line width to 1px, so using LineSegments is not reliable
 * for gameplay readability. We render each tracer as an instanced mesh elongated
 * along shot direction, which gives stable thickness on all hardware.
 */
import * as THREE from 'three';

const MAX_TRACERS = 48;  // 48 comfortably covers two full squads firing simultaneously
const BASE_AXIS_Z = new THREE.Vector3(0, 0, 1);
const _tmpPosition = new THREE.Vector3();
const _tmpDirection = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpMatrix = new THREE.Matrix4();
const _tmpColor = new THREE.Color();
const _noOptions = Object.freeze({});

function createTracer() {
  return {
    ox: 0, oy: 0, oz: 0,
    dx: 0, dy: 0, dz: 1,
    r: 1, g: 1, b: 1,
    time: 0,
    life: 0,
    maxLife: 1,
    speed: 0,
    length: 0,
    distance: null,
    thickness: 0,
  };
}

export class TracerSystem {
  constructor(scene) {
    this._scene = scene;
    // All tracer objects are allocated once. The first `_count` entries are alive, the rest are
    // free and reused by add(), so firing never allocates.
    this._tracers = Array.from({ length: MAX_TRACERS }, createTracer);
    this._count = 0;

    // CylinderGeometry gives an elongated streak shape with minimal vertex count (4 sides).
    const geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 4, 1);
    // Rotate so the long axis aligns with Z so setFromUnitVectors(Z, direction) works.
    geo.applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    this._mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this._mesh = new THREE.InstancedMesh(geo, this._mat, MAX_TRACERS);
    this._mesh.frustumCulled = false;
    this._mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._mesh.count = 0;
    scene.add(this._mesh);
  }

  /**
   * Fire a tracer from `origin` along `direction`.
   * @param {THREE.Vector3} origin   - World position of the muzzle
   * @param {THREE.Vector3} direction - Normalised shot direction
   * @param {number} colorHex        - Team colour (e.g. 0x00ffff)
   * @param {object} [opts]
   * @param {number} [opts.life=0.16]   - Seconds before the tracer vanishes
   * @param {number} [opts.speed=44]    - Units per second the streak travels
   * @param {number} [opts.length=2.5]  - Visible streak length in world units
   * @param {number} [opts.distance]    - Full tracer distance to the impact point
   * @param {number} [opts.thickness=0.09] - Streak diameter in world units
   */
  add(origin, direction, colorHex, { life = 0.16, speed = 44, length = 2.5, distance = null, thickness = 0.09 } = _noOptions) {
    if (this._count >= MAX_TRACERS) return;
    _tmpColor.setRGB(1, 1, 1).set(colorHex); // an undefined colour falls back to white, like `new THREE.Color()`
    const t = this._tracers[this._count++];
    t.ox = origin.x; t.oy = origin.y; t.oz = origin.z;
    t.dx = direction.x; t.dy = direction.y; t.dz = direction.z;
    t.r = _tmpColor.r; t.g = _tmpColor.g; t.b = _tmpColor.b;
    t.time = 0;
    t.life = life;
    t.maxLife = life;
    t.speed = speed;
    t.length = length;
    t.distance = Number.isFinite(distance) ? Math.max(0.001, distance) : null;
    t.thickness = thickness;
  }

  get activeCount() {
    return this._count;
  }

  update(dt) {
    // Compact dead tracers: survivors keep their order at the front and each dead object is
    // swapped out behind them, ready for reuse.
    const tracers = this._tracers;
    const liveCount = this._count;
    let w = 0;
    for (let i = 0; i < liveCount; i++) {
      const t = tracers[i];
      t.time += dt;
      t.life -= dt;
      if (t.life > 0) {
        if (i !== w) {
          tracers[i] = tracers[w];
          tracers[w] = t;
        }
        w++;
      }
    }
    this._count = w;

    const n = w;

    for (let i = 0; i < n; i++) {
      const t = this._tracers[i];
      const alpha = t.life / t.maxLife;

      const staticDistance = Number.isFinite(t.distance) ? t.distance : null;
      const headDist = staticDistance ?? (t.speed * t.time);
      const tailDist = staticDistance == null ? Math.max(0, headDist - t.length) : 0;
      const length = Math.max(0.001, staticDistance ?? (headDist - tailDist));
      const midDist = staticDistance == null ? (headDist + tailDist) * 0.5 : length * 0.5;

      _tmpPosition.set(
        t.ox + t.dx * midDist,
        t.oy + t.dy * midDist,
        t.oz + t.dz * midDist,
      );
      _tmpDirection.set(t.dx, t.dy, t.dz);
      if (_tmpDirection.lengthSq() <= 0.000001) {
        _tmpDirection.copy(BASE_AXIS_Z);
      } else {
        _tmpDirection.normalize();
      }

      _tmpQuat.setFromUnitVectors(BASE_AXIS_Z, _tmpDirection);
      _tmpScale.set(t.thickness, t.thickness, length);
      _tmpMatrix.compose(_tmpPosition, _tmpQuat, _tmpScale);
      this._mesh.setMatrixAt(i, _tmpMatrix);

      _tmpColor.setRGB(t.r * alpha, t.g * alpha, t.b * alpha);
      this._mesh.setColorAt(i, _tmpColor);
    }

    this._mesh.count = n;
    // With nothing alive the mesh draws zero instances, so there is nothing to re-upload.
    if (n > 0) {
      this._mesh.instanceMatrix.needsUpdate = true;
      if (this._mesh.instanceColor) {
        this._mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose() {
    this._mesh.geometry.dispose();
    this._mat.dispose();
    this._scene?.remove(this._mesh);
  }
}
