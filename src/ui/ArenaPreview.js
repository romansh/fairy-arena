import * as THREE from 'three';

const _raycaster = new THREE.Raycaster();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hitPoint = new THREE.Vector3();
const _lookDir = new THREE.Vector3();
const _tmpSide = new THREE.Vector3();
const _tmpMove = new THREE.Vector3();

export class ArenaPreview {
  constructor(scene, options = {}) {
    this._scene = scene;
    this._getPickTargets = options.getPickTargets ?? (() => []);
    this._onSelectObject = options.onSelectObject ?? (() => {});
    this._onDragObject = options.onDragObject ?? (() => {});
    this._active = false;
    this._keys = new Set();
    this._dragging = false;
    this._dragMode = 'look';
    this._dragObjectId = null;
    this._dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._lastPointer = null;
    this._selectedObjectId = null;

    this._root = document.createElement('div');
    this._root.tabIndex = 0;
    this._root.style.cssText = [
      'position:fixed',
      'left:20px',
      'bottom:20px',
      'width:min(420px,calc(100vw - 40px))',
      'height:min(260px,34vh)',
      'display:none',
      'border:1px solid rgba(181,224,255,0.28)',
      'border-radius:18px',
      'overflow:hidden',
      'background:rgba(4,8,14,0.94)',
      'box-shadow:0 24px 60px rgba(0,0,0,0.46)',
      'z-index:10024',
      'pointer-events:auto',
    ].join(';');

    this._canvas = document.createElement('canvas');
    this._canvas.style.cssText = 'width:100%;height:100%;display:block;cursor:grab';
    this._root.appendChild(this._canvas);

    this._label = document.createElement('div');
    this._label.style.cssText = [
      'position:absolute',
      'left:12px',
      'top:10px',
      'padding:6px 9px',
      'border-radius:999px',
      'background:rgba(8,16,24,0.8)',
      'color:#d9efff',
      'font:12px/1.2 system-ui,sans-serif',
      'letter-spacing:0.2px',
      'pointer-events:none',
    ].join(';');
    this._label.textContent = 'Preview spectator: drag to look, WASD plus Space/Ctrl to fly';
    this._root.appendChild(this._label);

    document.body.appendChild(this._root);

    this._camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 600);
    this._camera.position.set(0, 11, 18);
    this._camera.lookAt(0, 7, 0);
    this._renderer = new THREE.WebGLRenderer({ canvas: this._canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this._renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this._renderer.outputColorSpace = THREE.SRGBColorSpace;
    this._renderer.setScissorTest(false);

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onResize = this._onResize.bind(this);
    this._onContextMenu = (event) => event.preventDefault();

    this._canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    this._canvas.addEventListener('wheel', this._onWheel, { passive: false });
    this._canvas.addEventListener('contextmenu', this._onContextMenu);
    this._root.addEventListener('keydown', this._onKeyDown);
    this._root.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('resize', this._onResize);
    this._onResize();
  }

  _onResize() {
    if (!this._active) return;
    const bounds = this._root.getBoundingClientRect();
    this._camera.aspect = Math.max(0.1, bounds.width / Math.max(1, bounds.height));
    this._camera.updateProjectionMatrix();
    this._renderer.setSize(bounds.width, bounds.height, false);
  }

  _onPointerDown(event) {
    this._root.focus();
    this._dragging = true;
    this._lastPointer = { x: event.clientX, y: event.clientY, moved: false };

    const pick = this._pickObject(event.clientX, event.clientY);
    if (event.button === 0 && pick?.objectId) {
      this._dragMode = 'object';
      this._dragObjectId = pick.objectId;
      this._selectedObjectId = pick.objectId;
      this._dragPlane.set(new THREE.Vector3(0, 1, 0), -(pick.object.position.y || 0));
      this._onSelectObject(this._dragObjectId);
      this._canvas.style.cursor = 'move';
      return;
    }

    this._dragMode = 'look';
    this._dragObjectId = null;
    this._canvas.style.cursor = 'grabbing';
  }

  _pickObject(clientX, clientY) {
    const bounds = this._canvas.getBoundingClientRect();
    const ndc = {
      x: ((clientX - bounds.left) / bounds.width) * 2 - 1,
      y: -((clientY - bounds.top) / bounds.height) * 2 + 1,
    };
    _raycaster.setFromCamera(ndc, this._camera);
    const intersections = _raycaster.intersectObjects(this._getPickTargets(), true);
    const picked = intersections.find((entry) => entry.object?.parent?.userData?.editorObjectId || entry.object?.userData?.editorObjectId);
    if (!picked) return null;
    let object = picked.object;
    while (object && !object.userData?.editorObjectId) object = object.parent;
    return object ? { object, objectId: object.userData.editorObjectId } : null;
  }

  _onPointerMove(event) {
    if (!this._dragging || !this._lastPointer) return;
    const dx = event.clientX - this._lastPointer.x;
    const dy = event.clientY - this._lastPointer.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) this._lastPointer.moved = true;

    if (this._dragMode === 'object' && this._dragObjectId) {
      const bounds = this._canvas.getBoundingClientRect();
      const ndc = {
        x: ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        y: -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
      };
      _raycaster.setFromCamera(ndc, this._camera);
      if (_raycaster.ray.intersectPlane(this._dragPlane, _hitPoint)) {
        this._onDragObject(this._dragObjectId, _hitPoint.clone());
      }
      this._lastPointer.x = event.clientX;
      this._lastPointer.y = event.clientY;
      return;
    }

    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    euler.setFromQuaternion(this._camera.quaternion);
    euler.y -= dx * 0.004;
    euler.x = THREE.MathUtils.clamp(euler.x - dy * 0.004, -1.35, 1.35);
    this._camera.quaternion.setFromEuler(euler);

    this._lastPointer.x = event.clientX;
    this._lastPointer.y = event.clientY;
  }

  _onPointerUp(event) {
    if (!this._dragging || !this._lastPointer) return;
    const wasClick = !this._lastPointer.moved;
    this._dragging = false;
    this._canvas.style.cursor = 'grab';

    if (wasClick && this._dragMode !== 'object') {
      const pick = this._pickObject(event.clientX, event.clientY);
      this._selectedObjectId = pick?.objectId ?? null;
      this._onSelectObject(this._selectedObjectId);
    }
    this._dragMode = 'look';
    this._dragObjectId = null;
    this._lastPointer = null;
  }

  _onWheel(event) {
    event.preventDefault();
    this._camera.getWorldDirection(_lookDir);
    this._camera.position.addScaledVector(_lookDir, event.deltaY * -0.01);
  }

  _onKeyDown(event) {
    this._keys.add(event.code);
  }

  _onKeyUp(event) {
    this._keys.delete(event.code);
  }

  toggle(force) {
    this._active = typeof force === 'boolean' ? force : !this._active;
    this._root.style.display = this._active ? 'block' : 'none';
    if (this._active) this._onResize();
  }

  get isActive() {
    return this._active;
  }

  setSelectedObject(objectId) {
    this._selectedObjectId = objectId;
  }

  update(dt) {
    if (!this._active) return;

    this._camera.getWorldDirection(_lookDir).normalize();
    _tmpSide.crossVectors(new THREE.Vector3(0, 1, 0), _lookDir).normalize();
    _tmpMove.set(0, 0, 0);

    if (this._keys.has('KeyW')) _tmpMove.add(_lookDir);
    if (this._keys.has('KeyS')) _tmpMove.addScaledVector(_lookDir, -1);
    if (this._keys.has('KeyD')) _tmpMove.add(_tmpSide);
    if (this._keys.has('KeyA')) _tmpMove.addScaledVector(_tmpSide, -1);
    if (this._keys.has('Space')) _tmpMove.y += 1;
    if (this._keys.has('ControlLeft') || this._keys.has('ShiftLeft')) _tmpMove.y -= 1;
    if (_tmpMove.lengthSq() > 0.001) {
      _tmpMove.normalize();
      this._camera.position.addScaledVector(_tmpMove, dt * 16);
    }

    this._renderer.render(this._scene, this._camera);
  }

  getPlacementPoint(distance = 12) {
    this._camera.getWorldDirection(_lookDir).normalize();
    _raycaster.set(this._camera.position, _lookDir);
    if (_raycaster.ray.intersectPlane(_groundPlane, _hitPoint)) {
      return _hitPoint.clone();
    }
    return this._camera.position.clone().addScaledVector(_lookDir, distance).setY(0);
  }

  destroy() {
    this._canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    this._canvas.removeEventListener('wheel', this._onWheel);
    this._canvas.removeEventListener('contextmenu', this._onContextMenu);
    this._root.removeEventListener('keydown', this._onKeyDown);
    this._root.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('resize', this._onResize);
    this._renderer.dispose();
    this._root.remove();
  }
}