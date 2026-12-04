import * as THREE from 'three';
import { normalizeArenaConfig } from '../core/ArenaConfig.js';
import { WallProximityGrid } from './WallProximityGrid.js';
import { applyRingMinScreenWidth } from './ringMinWidth.js';

const _textureCache = new Map();
const _textureVariantCache = new Map();
const _floorTextureCache = new Map();
const REALISTIC_TEXTURE_PRESETS = new Set(['brick', 'cement', 'tiles', 'concrete']);
const ARENA_ROLE_COLORS = Object.freeze({
  shell: 0xfff4ff,
  shellDark: 0xcdb8dc,
  accent: 0x7cd8ff,
  accentSoft: 0xc7f3ff,
  accentWarm: 0xff9dcd,
  deck: 0xf6e0ff,
  deckShadow: 0xc6afd8,
});
const AUDIENCE_COLORS = [0xdff7ff, 0xffd0ea, 0xaef0ff, 0xffedb0, 0xc6d4ff, 0xd4ffe2, 0xfde0c7];
const TEXTURE_STYLE_PRESETS = Object.freeze({
  'sky-panels': Object.freeze({ color: 0xf4f3ff, roughness: 0.42, metalness: 0.04, emissive: 0xd4a6ea, emissiveIntensity: 0.18, opacity: 0.94 }),
  'ion-mesh': Object.freeze({ color: 0xe8f8ff, roughness: 0.34, metalness: 0.08, emissive: 0x8bcfff, emissiveIntensity: 0.22, opacity: 0.95 }),
  'neon-grid': Object.freeze({ color: 0xf8efff, roughness: 0.28, metalness: 0.08, emissive: 0xff9bcc, emissiveIntensity: 0.26, opacity: 0.95 }),
  'glass-grid': Object.freeze({ color: 0xfffeff, roughness: 0.62, metalness: 0.01, emissive: 0xd7c0e9, emissiveIntensity: 0.12, opacity: 0.2, transparent: true }),
  'hex-grid': Object.freeze({ color: 0xeef5ff, roughness: 0.4, metalness: 0.08, emissive: 0x9ccfff, emissiveIntensity: 0.18, opacity: 0.96 }),
  concrete: Object.freeze({ color: 0xbfae95, roughness: 0.92, metalness: 0.02, emissive: 0x2b241d, emissiveIntensity: 0.04, opacity: 1 }),
  brick: Object.freeze({ color: 0xb88562, roughness: 0.86, metalness: 0.02, emissive: 0x3b2418, emissiveIntensity: 0.05, opacity: 1 }),
  cement: Object.freeze({ color: 0xcab9a1, roughness: 0.9, metalness: 0.03, emissive: 0x2d281f, emissiveIntensity: 0.04, opacity: 1 }),
  tiles: Object.freeze({ color: 0xe3d6c4, roughness: 0.64, metalness: 0.04, emissive: 0x241d17, emissiveIntensity: 0.05, opacity: 1 }),
  'warning-stripes': Object.freeze({ color: 0xc7853e, roughness: 0.44, metalness: 0.18, emissive: 0x5e3208, emissiveIntensity: 0.22, opacity: 0.96 }),
});
const CEILING_LED_COLORS = [0x36d9ff, 0xff6fbe, 0xffd76a, 0x7cf4ff, 0xa78bff, 0xffa364];

function addSoftCloudBlobs(ctx, width, height, count = 28) {
  for (let i = 0; i < count; i++) {
    const radius = 22 + Math.random() * 78;
    const x = Math.random() * width;
    const y = Math.random() * height;
    const gradient = ctx.createRadialGradient(x, y, radius * 0.12, x, y, radius);
    gradient.addColorStop(0, 'rgba(255,255,255,0.14)');
    gradient.addColorStop(0.6, 'rgba(232,244,255,0.07)');
    gradient.addColorStop(1, 'rgba(220,238,255,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function createNoise(ctx, width, height, count, palette, minSize = 0.5, maxSize = 3) {
  for (let i = 0; i < count; i++) {
    const fill = palette[(Math.random() * palette.length) | 0];
    const size = minSize + Math.random() * (maxSize - minSize);
    ctx.fillStyle = fill;
    ctx.fillRect(Math.random() * width, Math.random() * height, size, size);
  }
}

function createPatternTexture(preset) {
  if (typeof document === 'undefined') return null;
  if (_textureCache.has(preset)) return _textureCache.get(preset);

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#dfeffc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (preset === 'sky-panels' || preset === 'sky-panels-ceiling') {
    ctx.fillStyle = '#eef7ff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < canvas.height; y += 64) {
      for (let x = 0; x < canvas.width; x += 64) {
        ctx.fillStyle = (x / 64 + y / 64) % 2 === 0 ? '#f7fbff' : '#e8f2ff';
        ctx.fillRect(x + 2, y + 2, 60, 60);
      }
    }
    ctx.strokeStyle = 'rgba(90, 180, 255, 0.48)';
    ctx.lineWidth = 3;
    for (let x = 0; x <= canvas.width; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
    if (preset === 'sky-panels-ceiling') {
      addSoftCloudBlobs(ctx, canvas.width, canvas.height, 32);
      createNoise(ctx, canvas.width, canvas.height, 4600, [
        'rgba(255,255,255,0.16)',
        'rgba(122,190,255,0.07)',
        'rgba(32,124,222,0.04)',
      ], 0.4, 1.6);
    } else {
      createNoise(ctx, canvas.width, canvas.height, 3200, [
        'rgba(255,255,255,0.14)',
        'rgba(90,180,255,0.08)',
        'rgba(20,110,210,0.05)',
      ], 0.5, 1.8);
    }
  } else if (preset === 'ion-mesh') {
    ctx.fillStyle = '#ebf7ff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(64, 184, 255, 0.58)';
    ctx.lineWidth = 2;
    const size = 26;
    const rowHeight = Math.sqrt(3) * size;
    for (let row = -2; row < 18; row++) {
      for (let col = -2; col < 18; col++) {
        const x = col * size * 1.5 + ((row % 2) * size * 0.75);
        const y = row * rowHeight * 0.5;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
          const px = x + Math.cos(angle) * size;
          const py = y + Math.sin(angle) * size;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
    createNoise(ctx, canvas.width, canvas.height, 2200, [
      'rgba(255,255,255,0.12)',
      'rgba(110,220,255,0.1)',
    ], 0.8, 2.2);
  } else if (preset === 'neon-grid') {
    ctx.fillStyle = '#e8f5ff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(0, 192, 255, 0.52)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= canvas.width; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 6;
    for (let x = 0; x <= canvas.width; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
  } else if (preset === 'glass-grid') {
    const baseGradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    baseGradient.addColorStop(0, '#fffaf5');
    baseGradient.addColorStop(0.5, '#f6f1eb');
    baseGradient.addColorStop(1, '#ece6e0');
    ctx.fillStyle = baseGradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Keep a soft pane feel without a hard geometric diamond/grid pattern.
    createNoise(ctx, canvas.width, canvas.height, 2400, [
      'rgba(255,255,255,0.14)',
      'rgba(230,216,198,0.07)',
      'rgba(198,178,156,0.05)',
    ], 0.8, 2.8);

    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    for (let y = 24; y <= canvas.height; y += 96) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
  } else if (preset === 'hex-grid') {
    ctx.strokeStyle = 'rgba(174, 212, 255, 0.48)';
    ctx.lineWidth = 2;
    const size = 22;
    const rowHeight = Math.sqrt(3) * size;
    for (let row = -2; row < 12; row++) {
      for (let col = -2; col < 12; col++) {
        const x = col * size * 1.5 + ((row % 2) * size * 0.75);
        const y = row * rowHeight * 0.5;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
          const px = x + Math.cos(angle) * size;
          const py = y + Math.sin(angle) * size;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
  } else if (preset === 'concrete') {
    for (let i = 0; i < 900; i++) {
      const alpha = 0.08 + Math.random() * 0.12;
      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      const size = Math.random() * 4;
      ctx.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, size, size);
    }
  } else if (preset === 'brick') {
    const brickWidth = 52;
    const brickHeight = 26;

    ctx.fillStyle = '#7d4639';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    createNoise(ctx, canvas.width, canvas.height, 1800, [
      'rgba(52, 24, 18, 0.18)',
      'rgba(196, 142, 120, 0.1)',
      'rgba(255, 255, 255, 0.04)',
    ]);

    ctx.strokeStyle = '#c8beb4';
    ctx.lineWidth = 3;
    for (let row = 0; row <= Math.ceil(canvas.height / brickHeight); row++) {
      const y = row * brickHeight;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();

      const offset = row % 2 === 0 ? 0 : brickWidth * 0.5;
      for (let x = -brickWidth; x <= canvas.width + brickWidth; x += brickWidth) {
        ctx.beginPath();
        ctx.moveTo(x + offset, y);
        ctx.lineTo(x + offset, y + brickHeight);
        ctx.stroke();
      }
    }
  } else if (preset === 'cement') {
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, '#cfbea7');
    gradient.addColorStop(0.5, '#b8a48a');
    gradient.addColorStop(1, '#98836a');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    createNoise(ctx, canvas.width, canvas.height, 12000, [
      'rgba(38, 39, 40, 0.06)',
      'rgba(230, 228, 223, 0.05)',
      'rgba(111, 116, 118, 0.08)',
    ]);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 2;
    for (let y = 20; y < canvas.height; y += 74) {
      ctx.beginPath();
      ctx.moveTo(0, y + Math.sin(y * 0.07) * 4);
      ctx.bezierCurveTo(
        canvas.width * 0.25,
        y + 8,
        canvas.width * 0.7,
        y - 10,
        canvas.width,
        y + Math.cos(y * 0.06) * 5,
      );
      ctx.stroke();
    }
  } else if (preset === 'tiles') {
    const tileSize = 34;
    ctx.fillStyle = '#d9ddd7';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let y = 0; y < canvas.height; y += tileSize) {
      for (let x = 0; x < canvas.width; x += tileSize) {
        const shade = 220 + ((x + y) / tileSize) % 3 * 5;
        ctx.fillStyle = `rgb(${shade + 10}, ${shade + 3}, ${shade - 8})`;
        ctx.fillRect(x + 1, y + 1, tileSize - 2, tileSize - 2);
      }
    }

    ctx.strokeStyle = '#a5aba4';
    ctx.lineWidth = 2;
    for (let x = 0; x <= canvas.width; x += tileSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += tileSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    createNoise(ctx, canvas.width, canvas.height, 1200, ['rgba(255, 255, 255, 0.08)'], 1, 2.5);
  } else if (preset === 'warning-stripes') {
    ctx.fillStyle = '#2b1e14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(255, 182, 72, 0.75)';
    ctx.lineWidth = 18;
    for (let x = -canvas.width; x < canvas.width * 2; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x - canvas.width * 0.6, canvas.height);
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.colorSpace = THREE.SRGBColorSpace;
  _textureCache.set(preset, texture);
  return texture;
}

function getTextureVariant(preset, repeatX = 3, repeatY = 2) {
  const key = `${preset}|${repeatX.toFixed(3)}|${repeatY.toFixed(3)}`;
  if (_textureVariantCache.has(key)) return _textureVariantCache.get(key);
  const base = createPatternTexture(preset);
  if (!base) return null;
  const texture = base.clone();
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 4;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  _textureVariantCache.set(key, texture);
  return texture;
}

function createMaterial(preset, color, options = {}) {
  const style = TEXTURE_STYLE_PRESETS[preset] ?? TEXTURE_STYLE_PRESETS['sky-panels'];
  const isRealistic = REALISTIC_TEXTURE_PRESETS.has(preset);
  const repeatX = options.repeatX ?? 3;
  const repeatY = options.repeatY ?? 2;
  const transparent = options.transparent ?? false;
  const role = options.role ?? 'wall';
  const roleBrightness = role === 'ceiling' ? 0.05 : 0;
  const texturePreset = role === 'ceiling' && preset === 'sky-panels' ? 'sky-panels-ceiling' : preset;
  const texture = getTextureVariant(texturePreset, repeatX, repeatY);
  if (preset === 'glass-grid' && !options.debug) {
    const isCeilingRole = role === 'ceiling';
    const glass = new THREE.MeshStandardMaterial({
      color: isCeilingRole ? 0xffffff : 0xfffdf9,
      roughness: isCeilingRole ? Math.min(0.58, style.roughness) : Math.min(0.82, style.roughness + 0.08),
      metalness: isCeilingRole ? Math.max(0, style.metalness - 0.01) : style.metalness,
      transparent: true,
      opacity: isCeilingRole ? Math.max(0.36, style.opacity + 0.02) : Math.max(0.28, style.opacity),
      side: THREE.DoubleSide,
      emissive: isCeilingRole ? 0xe9defa : 0xdbc8b3,
      emissiveIntensity: isCeilingRole ? 0.24 : 0.08,
      depthWrite: false,
    });
    if (texture && isCeilingRole) glass.map = texture;
    return glass;
  }

  const materialColor = new THREE.Color(options.debug ? color : style.color);
  if (!options.debug && roleBrightness > 0) {
    materialColor.offsetHSL(0, 0, roleBrightness);
  }

  const material = new THREE.MeshStandardMaterial({
    color: materialColor,
    roughness: options.debug ? (options.roughness ?? 0.34) : style.roughness,
    metalness: options.debug ? (options.metalness ?? 0.1) : style.metalness,
    transparent: options.debug ? transparent : (style.transparent ?? false),
    opacity: options.debug ? (options.opacity ?? 0.74) : style.opacity,
    side: THREE.DoubleSide,
    emissive: options.debug ? (options.emissive ?? 0x103244) : style.emissive,
    emissiveIntensity: options.debug ? (options.emissiveIntensity ?? 0.11) : style.emissiveIntensity,
    wireframe: options.wireframe ?? false,
    depthWrite: options.depthWrite ?? !(options.debug ? transparent : (style.transparent ?? false)),
  });
  if (!options.debug && isRealistic) {
    material.envMapIntensity = role === 'ceiling' ? 0.8 : 0.65;
  }
  if (texture) material.map = texture;
  return material;
}

function createLabelTexture(label, options = {}) {
  if (typeof document === 'undefined') return null;
  const width = options.width ?? 512;
  const height = options.height ?? 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, options.bgStart ?? '#09131d');
  gradient.addColorStop(1, options.bgEnd ?? '#152637');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = options.stroke ?? 'rgba(92, 220, 255, 0.95)';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, width - 20, height - 20);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 3;
  ctx.strokeRect(26, 26, width - 52, height - 52);

  ctx.font = `900 ${options.titleSize ?? 70}px sans-serif`;
  const titleGradient = ctx.createLinearGradient(width * 0.18, 0, width * 0.82, height);
  titleGradient.addColorStop(0, options.titleColorStart ?? '#78f7ff');
  titleGradient.addColorStop(0.5, options.titleColorMid ?? '#fff27f');
  titleGradient.addColorStop(1, options.titleColorEnd ?? '#ff97d1');
  ctx.fillStyle = options.titleColor ?? titleGradient;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, width * 0.5, height * 0.48);

  if (options.subLabel) {
    ctx.font = `700 ${options.subSize ?? 26}px sans-serif`;
    ctx.fillStyle = options.subColor ?? '#9effc9';
    ctx.fillText(options.subLabel, width * 0.5, height * 0.76);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createMirrorDeckTexture(config) {
  if (typeof document === 'undefined') return null;
  const key = `${config.shape}|${config.width.toFixed(2)}|${config.depth.toFixed(2)}`;
  if (_floorTextureCache.has(key)) return _floorTextureCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const center = canvas.width * 0.5;
  const radius = canvas.width * 0.42;

  const bg = ctx.createRadialGradient(center, center, radius * 0.18, center, center, radius * 1.05);
  bg.addColorStop(0, '#f2f8ff');
  bg.addColorStop(0.4, '#cad8e7');
  bg.addColorStop(0.72, '#8298ad');
  bg.addColorStop(1, '#314658');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 16; i++) {
    const x = (canvas.width / 16) * i;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
    const y = (canvas.height / 16) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  for (let i = 0; i < 6; i++) {
    const start = (-Math.PI / 2) + (i / 6) * Math.PI * 2;
    const end = start + Math.PI / 3;
    ctx.beginPath();
    ctx.moveTo(center, center);
    ctx.arc(center, center, radius, start, end);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? 'rgba(82, 177, 235, 0.11)' : 'rgba(255, 143, 203, 0.08)';
    ctx.fill();

    const mid = (start + end) * 0.5;
    const tx = center + Math.cos(mid) * radius * 0.76;
    const ty = center + Math.sin(mid) * radius * 0.76;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(132, 248, 255, 0.92)' : 'rgba(255, 228, 129, 0.9)';
    ctx.font = '900 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`0${i + 1}`, tx, ty);
  }

  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(84, 217, 255, 0.68)';
  ctx.beginPath();
  ctx.arc(center, center, radius * 0.58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.arc(center, center, radius * 0.84, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(220, 248, 255, 0.76)';
  ctx.font = '900 42px sans-serif';
  ctx.fillText('FAIRY ROCKET ARENA', center, center - radius * 0.1);
  ctx.font = '700 22px sans-serif';
  ctx.fillStyle = 'rgba(124, 227, 255, 0.88)';
  ctx.fillText('CLOUD CONTAINMENT GRID', center, center + radius * 0.02);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  _floorTextureCache.set(key, texture);
  return texture;
}

function createPanelMesh(label, width, height, options = {}) {
  const texture = createLabelTexture(label, options);
  const material = new THREE.MeshStandardMaterial({
    color: texture ? 0xffffff : (options.fallbackColor ?? ARENA_ROLE_COLORS.accentSoft),
    map: texture,
    emissive: options.emissive ?? 0x2aaed2,
    emissiveIntensity: options.emissiveIntensity ?? 0.32,
    transparent: true,
    opacity: options.opacity ?? 0.96,
    metalness: 0.28,
    roughness: 0.3,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
}

function createAudienceTexture(config) {
  if (typeof document === 'undefined') return null;

  const key = `audience:${config.shape}:${Math.round(config.width)}:${Math.round(config.depth)}:${Math.round(config.height)}`;
  if (_textureCache.has(key)) return _textureCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const rowCount = 10;
  const audienceColors = ['#dff9ff', '#ffd7ef', '#a7f0ff', '#fff1b5', '#bcd4ff', '#d4ffe0'];

  const bgGradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  bgGradient.addColorStop(0, 'rgba(6, 16, 26, 0)');
  bgGradient.addColorStop(0.4, 'rgba(10, 24, 38, 0.08)');
  bgGradient.addColorStop(1, 'rgba(8, 18, 28, 0.22)');
  ctx.fillStyle = bgGradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let row = 0; row < rowCount; row++) {
    const y = canvas.height - 48 - row * 27;
    const seatHeight = 9;
    ctx.fillStyle = row % 2 === 0 ? 'rgba(156, 220, 244, 0.22)' : 'rgba(208, 235, 255, 0.16)';
    ctx.fillRect(0, y + 10, canvas.width, seatHeight);
    ctx.fillStyle = 'rgba(92, 172, 212, 0.3)';
    ctx.fillRect(0, y + 5, canvas.width, 2);

    const crowdCount = 54 + row * 3;
    for (let i = 0; i < crowdCount; i++) {
      const x = ((i + 0.5) / crowdCount) * canvas.width + ((row % 2) * 7 - 3.5);
      const headRadius = 3.5 + (i % 3) * 0.7;
      const shoulderWidth = headRadius * (2.8 + (i % 2) * 0.35);
      const bodyHeight = 10 + (i % 4) * 2;
      const color = audienceColors[(i + row) % audienceColors.length];

      ctx.fillStyle = 'rgba(28, 42, 62, 0.55)';
      ctx.beginPath();
      ctx.ellipse(x, y + bodyHeight * 0.34, shoulderWidth * 0.52, bodyHeight * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = row % 3 === 0 ? 'rgba(118, 182, 220, 0.88)' : 'rgba(92, 138, 182, 0.9)';
      ctx.beginPath();
      ctx.ellipse(x, y + bodyHeight * 0.38, shoulderWidth * 0.46, bodyHeight * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y - 1.5, headRadius, 0, Math.PI * 2);
      ctx.fill();

      if ((i + row) % 5 === 0) {
        ctx.fillStyle = 'rgba(140, 240, 255, 0.55)';
        ctx.beginPath();
        ctx.arc(x + shoulderWidth * 0.24, y + 2.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  _textureCache.set(key, texture);
  return texture;
}

function getPerimeterAnchor(config, angle, inset = 0.7) {
  const halfWidth = config.width * 0.5 - inset;
  const halfDepth = config.depth * 0.5 - inset;
  if (config.shape === 'rectangular') {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    if (Math.abs(cos) > Math.abs(sin)) {
      const x = Math.sign(cos || 1) * halfWidth;
      const z = THREE.MathUtils.clamp((sin / Math.max(0.25, Math.abs(cos))) * halfDepth * 0.6, -halfDepth + 1.2, halfDepth - 1.2);
      return { x, z, yaw: x > 0 ? -Math.PI * 0.5 : Math.PI * 0.5 };
    }
    const z = Math.sign(sin || 1) * halfDepth;
    const x = THREE.MathUtils.clamp((cos / Math.max(0.25, Math.abs(sin))) * halfWidth * 0.6, -halfWidth + 1.2, halfWidth - 1.2);
    return { x, z, yaw: z > 0 ? Math.PI : 0 };
  }

  const radius = Math.max(3, Math.min(config.width, config.depth) * 0.5 - inset);
  const x = Math.cos(angle) * radius;
  const z = Math.sin(angle) * radius;
  return { x, z, yaw: Math.atan2(x, z) + Math.PI };
}

function pseudoRandom(index, seed = 0) {
  const value = Math.sin(index * 127.1 + seed * 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

function getDistributedInteriorAnchors(config, count, inset = 2.2) {
  const anchors = [];
  if (count <= 0) return anchors;

  const centerClearance = Math.max(2.2, Math.min(config.width, config.depth) * 0.12);
  if (config.shape === 'rectangular') {
    const halfWidth = Math.max(2, config.width * 0.5 - inset);
    const halfDepth = Math.max(2, config.depth * 0.5 - inset);
    const cols = Math.max(1, Math.ceil(Math.sqrt(count * (halfWidth / Math.max(0.001, halfDepth)))));
    const rows = Math.max(1, Math.ceil(count / cols));

    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / cols);
      const col = i % cols;
      const u = (col + 0.5) / cols;
      const v = (row + 0.5) / rows;
      const jitterX = (pseudoRandom(i, 1) - 0.5) * (halfWidth / Math.max(6, cols * 3));
      const jitterZ = (pseudoRandom(i, 2) - 0.5) * (halfDepth / Math.max(6, rows * 3));
      let x = THREE.MathUtils.lerp(-halfWidth, halfWidth, u) + jitterX;
      let z = THREE.MathUtils.lerp(-halfDepth, halfDepth, v) + jitterZ;

      const centerDist = Math.hypot(x, z);
      if (centerDist < centerClearance) {
        if (centerDist < 0.001) {
          x = centerClearance;
          z = 0;
        } else {
          const scale = centerClearance / centerDist;
          x *= scale;
          z *= scale;
        }
      }

      anchors.push({ x, z, yaw: Math.atan2(x, z) + Math.PI });
    }
    return anchors;
  }

  const maxX = Math.max(2, config.width * 0.5 - inset);
  const maxZ = Math.max(2, config.depth * 0.5 - inset);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const radius = Math.sqrt(t);
    const jitter = (pseudoRandom(i, 3) - 0.5) * 0.32;
    const angle = i * goldenAngle + jitter;
    let x = Math.cos(angle) * maxX * radius;
    let z = Math.sin(angle) * maxZ * radius;
    const centerDist = Math.hypot(x, z);
    if (centerDist < centerClearance) {
      if (centerDist < 0.001) {
        x = centerClearance;
        z = 0;
      } else {
        const scale = centerClearance / centerDist;
        x *= scale;
        z *= scale;
      }
    }
    anchors.push({ x, z, yaw: Math.atan2(x, z) + Math.PI });
  }
  return anchors;
}

function createArenaFloorGeometry(config, inset = 0) {
  if (config.shape === 'rectangular') {
    return new THREE.PlaneGeometry(
      Math.max(4, config.width - inset * 2),
      Math.max(4, config.depth - inset * 2),
      1,
      1,
    );
  }

  const radius = Math.max(3, Math.min(config.width, config.depth) * 0.5 - inset);
  return new THREE.CircleGeometry(radius, 72);
}

function createGround(config) {
  const groundInset = config.shape === 'rectangular' ? -8 : -6;
  const geometry = createArenaFloorGeometry(config, groundInset);
  const groundSize = Math.max(config.width, config.depth) + 16;
  const material = new THREE.MeshStandardMaterial({
    color: 0xfff0ff,
    roughness: 0.42,
    metalness: 0.08,
    emissive: 0xd8a6df,
    emissiveIntensity: 0.18,
    flatShading: true,
  });
  material.map = getTextureVariant('sky-panels', Math.max(3, groundSize / 18), Math.max(3, groundSize / 18))
    ?? getTextureVariant('neon-grid', Math.max(3, groundSize / 18), Math.max(3, groundSize / 18))
    ?? createMirrorDeckTexture(config);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'arena-ground';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.01;
  mesh.receiveShadow = true;
  return mesh;
}

function createAccentMaterial(color, options = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: options.emissive ?? color,
    emissiveIntensity: options.emissiveIntensity ?? 0.3,
    metalness: options.metalness ?? 0.08,
    roughness: options.roughness ?? 0.44,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    side: options.side ?? THREE.DoubleSide,
    depthWrite: options.depthWrite ?? true,
    depthTest: options.depthTest ?? true,
    flatShading: options.flatShading ?? true,
  });
}

function createStructuralMaterial(color, options = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: options.emissive ?? 0x5f6eb0,
    emissiveIntensity: options.emissiveIntensity ?? 0.08,
    metalness: options.metalness ?? 0.06,
    roughness: options.roughness ?? 0.58,
    side: options.side ?? THREE.DoubleSide,
    flatShading: options.flatShading ?? true,
  });
}

function getEvenStripeLayout(length, edgeInset = 0.6, targetSpacing = 4.8, minCount = 3) {
  const usable = Math.max(1, length - edgeInset * 2);
  const count = Math.max(minCount, Math.round(usable / Math.max(0.001, targetSpacing)));
  const spacing = usable / Math.max(1, count);
  const start = (-length * 0.5) + edgeInset + spacing * 0.5;
  const centers = [];
  for (let i = 0; i < count; i++) {
    centers.push(start + spacing * i);
  }
  return { centers, spacing };
}

function createStripeMaterial(color, neonEnabled, options = {}) {
  if (neonEnabled) {
    return createAccentMaterial(color, {
      emissiveIntensity: options.emissiveIntensity ?? 0.4,
      transparent: options.transparent ?? true,
      opacity: options.opacity ?? 0.82,
      depthWrite: options.depthWrite ?? false,
      roughness: options.roughness ?? 0.3,
      metalness: options.metalness ?? 0.12,
      flatShading: false,
    });
  }

  return createStructuralMaterial(0xb8c4cf, {
    emissive: 0x18222b,
    emissiveIntensity: 0.03,
    roughness: 0.68,
    metalness: 0.08,
    flatShading: false,
  });
}

function createNeonInstancedMaterial(color, neonEnabled, options = {}) {
  if (!neonEnabled) {
    return createStripeMaterial(color, false, options);
  }

  return new THREE.MeshBasicMaterial({
    color,
    transparent: options.transparent ?? true,
    opacity: options.opacity ?? 0.9,
    depthWrite: options.depthWrite ?? false,
    depthTest: options.depthTest ?? true,
    blending: options.blending ?? THREE.AdditiveBlending,
    side: options.side ?? THREE.DoubleSide,
  });
}

function addInstancedCeilingStripeMeshes(root, instances, buildGeometry, neonEnabled, axis = 'none', options = {}) {
  const meshes = [];
  if (!Array.isArray(instances) || instances.length === 0) return meshes;

  const buckets = new Map();
  for (const instance of instances) {
    const color = options.color ?? instance.color ?? ARENA_ROLE_COLORS.accentSoft;
    const key = options.bucketByColor === false ? `uniform:${axis}` : String(color);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ ...instance, color });
  }

  for (const bucket of buckets.values()) {
    const material = createNeonInstancedMaterial(bucket[0].color, neonEnabled, options);
    const mesh = tagAccentMesh(
      new THREE.InstancedMesh(buildGeometry(bucket[0]), material, bucket.length),
      'ceiling-stripe',
      neonEnabled,
      axis,
    );
    const dummy = new THREE.Object3D();
    for (let index = 0; index < bucket.length; index++) {
      const instance = bucket[index];
      dummy.position.copy(instance.position);
      dummy.rotation.set(instance.rotationX ?? 0, instance.rotationY ?? 0, instance.rotationZ ?? 0);
      dummy.scale.set(instance.scaleX ?? 1, instance.scaleY ?? 1, instance.scaleZ ?? 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 0;
    root.add(mesh);
    meshes.push(mesh);
  }
  return meshes;
}

// Opaque meshes with the same geometry and identical material parameters render the same pixels
// whatever their draw order, so they can share one instanced draw. Transparent decor is left as
// separate meshes on purpose: every transparent mesh owns a depth-sorted slot among the other
// transparent objects (glass wall, ceiling, trees), and merging would move that slot.
function createOpaqueInstances(geometry, material, placements) {
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  const dummy = new THREE.Object3D();
  placements.forEach((placement, index) => {
    dummy.position.copy(placement.position);
    dummy.quaternion.identity();
    if (placement.lookAt) dummy.lookAt(placement.lookAt);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function tagAccentMesh(mesh, role, neonEnabled, axis = 'none') {
  mesh.userData = {
    ...(mesh.userData ?? {}),
    arenaAccentRole: role,
    neonEnabled,
    stripeAxis: axis,
  };
  return mesh;
}

function getLedColor(index) {
  return CEILING_LED_COLORS[index % CEILING_LED_COLORS.length];
}

function addFloorStage(root, config) {
  const stageWidth = Math.max(8, config.width - 8.5);
  const stageDepth = Math.max(8, config.depth - 8.5);
  const deck = new THREE.Mesh(
    config.shape === 'rectangular'
      ? new THREE.PlaneGeometry(stageWidth, stageDepth, 1, 1)
      : new THREE.CircleGeometry(Math.max(4, Math.min(stageWidth, stageDepth) * 0.5), 64),
    createStructuralMaterial(ARENA_ROLE_COLORS.deck, { emissive: 0x20384b, roughness: 0.34, metalness: 0.12 }),
  );
  deck.rotation.x = -Math.PI / 2;
  deck.position.y = 0.055;
  root.add(deck);

  const trimMat = createAccentMaterial(ARENA_ROLE_COLORS.accent, { emissiveIntensity: 0.35, transparent: true, opacity: 0.85, depthWrite: false });
  if (config.shape === 'rectangular') {
    const horizontal = new THREE.BoxGeometry(stageWidth, 0.08, 0.14);
    const vertical = new THREE.BoxGeometry(0.14, 0.08, stageDepth);
    const north = new THREE.Mesh(horizontal, trimMat);
    north.position.set(0, 0.09, -stageDepth * 0.5 + 0.12);
    const south = north.clone();
    south.position.z *= -1;
    const west = new THREE.Mesh(vertical, trimMat);
    west.position.set(-stageWidth * 0.5 + 0.12, 0.09, 0);
    const east = west.clone();
    east.position.x *= -1;
    root.add(north, south, west, east);
  } else {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(Math.max(4, Math.min(stageWidth, stageDepth) * 0.32), 0.08, 8, 64),
      trimMat,
    );
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.11;
    root.add(ring);
  }
}

function addAudienceSeats(root, config) {
  root.userData.animatedAudience = [];
  root.userData.audienceRowCount = 0;
}

function addCylindricalAccents(root, config) {
  const radius = Math.max(4, Math.min(config.width, config.depth) * 0.5 - 0.65);
  const dividerNeonEnabled = config.dividerNeonEnabled !== false;
  const ceilingNeonEnabled = config.ceilingNeonEnabled !== false;
  const bottomRing = new THREE.Mesh(
    new THREE.TorusGeometry(radius - 0.15, 0.1, 8, 72),
    createStructuralMaterial(ARENA_ROLE_COLORS.shellDark, { emissive: 0x1c4054, emissiveIntensity: 0.12, roughness: 0.28 }),
  );
  bottomRing.rotation.x = Math.PI * 0.5;
  bottomRing.position.y = 0.22;
  root.add(bottomRing);

  const ribMat = createStructuralMaterial(ARENA_ROLE_COLORS.shellDark, { emissive: 0x20455d, emissiveIntensity: 0.1, roughness: 0.3 });
  const footprint = Math.sqrt(Math.max(1, config.width * config.depth));
  const ribCount = Math.max(8, Math.min(14, Math.round(footprint / 4)));
  const ribGeometry = new THREE.BoxGeometry(0.24, config.height - 1.4, 0.22);
  const ribInstances = new THREE.InstancedMesh(ribGeometry, ribMat, ribCount);
  const ribDummy = new THREE.Object3D();
  for (let index = 0; index < ribCount; index++) {
    const angle = (index / ribCount) * Math.PI * 2;
    ribDummy.position.set(Math.cos(angle) * (radius - 0.14), config.height * 0.5, Math.sin(angle) * (radius - 0.14));
    ribDummy.lookAt(0, ribDummy.position.y, 0);
    ribDummy.updateMatrix();
    ribInstances.setMatrixAt(index, ribDummy.matrix);
  }
  ribInstances.instanceMatrix.needsUpdate = true;
  root.add(ribInstances);

  // One closed ring. It used to be one arc per rib, each 8 % longer than its share so no gap showed
  // between them; drawn additively, every overlap was twice as bright and glowed as a thick dash
  // next to each rib.
  const cylindricalCeilingInstances = [{
    color: getLedColor(0),
    position: new THREE.Vector3(0, config.height - 0.22, 0),
    rotationX: Math.PI * 0.5,
    rotationZ: 0,
  }];
  const ceilingRingRadius = radius - 0.04;
  const ceilingRings = addInstancedCeilingStripeMeshes(
    root,
    cylindricalCeilingInstances,
    () => new THREE.TorusGeometry(ceilingRingRadius, 0.05, 8, 24 * ribCount, Math.PI * 2),
    ceilingNeonEnabled,
    'radial',
    { opacity: 0.55, color: ARENA_ROLE_COLORS.accentSoft, bucketByColor: false, depthWrite: false },
  );
  // The glowing ring is about one pixel wide from across the arena: keep it from breaking up into
  // dashes or thick and thin runs (see ringMinWidth.js).
  if (ceilingNeonEnabled) {
    for (const ring of ceilingRings) {
      applyRingMinScreenWidth(ring, { ringRadius: ceilingRingRadius });
      // The ring hangs inside the glass, so it is drawn after the glass wall and ceiling. The
      // depth sort cannot tell: the ring's centre is the arena's centre, next to the wall's and the
      // ceiling's, and with the per-rib arcs the order (and so the ring's brightness through the
      // glass) changed with the view direction.
      ring.renderOrder = 1;
    }
  }

  if (!dividerNeonEnabled) {
    const placements = [];
    for (let index = 0; index < ribCount; index++) {
      const angle = (index / ribCount) * Math.PI * 2;
      const position = new THREE.Vector3(Math.cos(angle) * (radius - 0.3), config.height * 0.5, Math.sin(angle) * (radius - 0.3));
      placements.push({ position, lookAt: new THREE.Vector3(0, position.y, 0) });
    }
    root.add(tagAccentMesh(
      createOpaqueInstances(
        new THREE.BoxGeometry(0.06, config.height - 2.4, 0.06),
        createStripeMaterial(getLedColor(0), false, { emissiveIntensity: 0.36, opacity: 0.8, transparent: true, depthWrite: false }),
        placements,
      ),
      'divider-stripe',
      false,
      'radial',
    ));
    return;
  }

  for (let index = 0; index < ribCount; index++) {
    const ledColor = getLedColor(index);
    const light = tagAccentMesh(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.06, config.height - 2.4, 0.06),
        createStripeMaterial(ledColor, dividerNeonEnabled, { emissiveIntensity: 0.36, opacity: 0.8, transparent: true, depthWrite: false }),
      ),
      'divider-stripe',
      dividerNeonEnabled,
      'radial',
    );
    const angle = (index / ribCount) * Math.PI * 2;
    light.position.set(Math.cos(angle) * (radius - 0.3), config.height * 0.5, Math.sin(angle) * (radius - 0.3));
    light.lookAt(0, light.position.y, 0);
    root.add(light);
  }
}

function addRectangularAccents(root, config) {
  const halfWidth = config.width * 0.5;
  const halfDepth = config.depth * 0.5;
  const ribMat = createStructuralMaterial(ARENA_ROLE_COLORS.shellDark, { emissive: 0x1d3950, emissiveIntensity: 0.1, roughness: 0.32 });
  const dividerNeonEnabled = config.dividerNeonEnabled !== false;
  const ceilingNeonEnabled = config.ceilingNeonEnabled !== false;
  const widthLayout = getEvenStripeLayout(config.width, 0.64, 4.8, 3);
  const depthLayout = getEvenStripeLayout(config.depth, 0.64, 4.8, 3);

  const cornerPositions = [
    [-halfWidth + 0.45, halfDepth - 0.45],
    [halfWidth - 0.45, halfDepth - 0.45],
    [-halfWidth + 0.45, -halfDepth + 0.45],
    [halfWidth - 0.45, -halfDepth + 0.45],
  ];

  const cornerPlacements = cornerPositions.map(([x, z]) => ({ position: new THREE.Vector3(x, config.height * 0.5, z) }));
  const cornerColumns = createOpaqueInstances(new THREE.BoxGeometry(0.42, config.height - 0.4, 0.42), ribMat, cornerPlacements);
  cornerColumns.name = 'arena-corner-columns';
  root.add(cornerColumns);

  if (!dividerNeonEnabled) {
    root.add(tagAccentMesh(
      createOpaqueInstances(
        new THREE.BoxGeometry(0.08, config.height - 1.2, 0.08),
        createStripeMaterial(ARENA_ROLE_COLORS.accent, false, { emissiveIntensity: 0.3, opacity: 0.82, transparent: true }),
        cornerPlacements,
      ),
      'divider-stripe',
      false,
      'corner',
    ));
  }

  for (const [x, z] of dividerNeonEnabled ? cornerPositions : []) {
    const strip = tagAccentMesh(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.08, config.height - 1.2, 0.08),
        createStripeMaterial(ARENA_ROLE_COLORS.accent, dividerNeonEnabled, { emissiveIntensity: 0.3, opacity: 0.82, transparent: true }),
      ),
      'divider-stripe',
      dividerNeonEnabled,
      'corner',
    );
    strip.position.set(x, config.height * 0.5, z);
    root.add(strip);
  }

  // Slight overlap avoids subpixel seams that shimmer at distance.
  const topXLength = Math.max(0.65, widthLayout.spacing + 0.15);
  const topZLength = Math.max(0.65, depthLayout.spacing + 0.15);
  const topXInstances = [];
  for (let index = 0; index < widthLayout.centers.length; index++) {
    const ledColor = getLedColor(index);
    const x = widthLayout.centers[index];
    topXInstances.push(
      { color: ledColor, position: new THREE.Vector3(x, config.height - 0.35, -halfDepth + 0.22) },
      { color: ledColor, position: new THREE.Vector3(x, config.height - 0.35, halfDepth - 0.22) },
    );
  }
  addInstancedCeilingStripeMeshes(
    root,
    topXInstances,
    () => new THREE.BoxGeometry(topXLength, 0.18, 0.24),
    ceilingNeonEnabled,
    'x',
    { opacity: 0.55, color: ARENA_ROLE_COLORS.accentSoft, bucketByColor: false, depthWrite: false },
  );

  const topZInstances = [];
  for (let index = 0; index < depthLayout.centers.length; index++) {
    const ledColor = getLedColor(index + widthLayout.centers.length);
    const z = depthLayout.centers[index];
    topZInstances.push(
      { color: ledColor, position: new THREE.Vector3(-halfWidth + 0.22, config.height - 0.35, z) },
      { color: ledColor, position: new THREE.Vector3(halfWidth - 0.22, config.height - 0.35, z) },
    );
  }
  addInstancedCeilingStripeMeshes(
    root,
    topZInstances,
    () => new THREE.BoxGeometry(0.24, 0.18, topZLength),
    ceilingNeonEnabled,
    'z',
    { opacity: 0.55, color: ARENA_ROLE_COLORS.accentSoft, bucketByColor: false, depthWrite: false },
  );

  const dividerHeight = Math.max(2.2, config.height - 1.6);
  const dividerY = dividerHeight * 0.5 + 0.4;
  const dividerGeometry = new THREE.BoxGeometry(0.08, dividerHeight, 0.08);

  if (!dividerNeonEnabled) {
    // Without glow every divider gets the same opaque structural material.
    const dividerMat = createStripeMaterial(getLedColor(0), false, { emissiveIntensity: 0.28, opacity: 0.78, transparent: true, depthWrite: false });
    const xPlacements = widthLayout.centers.flatMap((x) => [
      { position: new THREE.Vector3(x, dividerY, -halfDepth + 0.2) },
      { position: new THREE.Vector3(x, dividerY, halfDepth - 0.2) },
    ]);
    const zPlacements = depthLayout.centers.flatMap((z) => [
      { position: new THREE.Vector3(-halfWidth + 0.2, dividerY, z) },
      { position: new THREE.Vector3(halfWidth - 0.2, dividerY, z) },
    ]);
    root.add(
      tagAccentMesh(createOpaqueInstances(dividerGeometry, dividerMat, xPlacements), 'divider-stripe', false, 'x'),
      tagAccentMesh(createOpaqueInstances(dividerGeometry, dividerMat, zPlacements), 'divider-stripe', false, 'z'),
    );
    return;
  }

  for (let index = 0; index < widthLayout.centers.length; index++) {
    const ledColor = getLedColor(index + depthLayout.centers.length * 2);
    const dividerMat = createStripeMaterial(ledColor, dividerNeonEnabled, { emissiveIntensity: 0.28, opacity: 0.78, transparent: true, depthWrite: false });
    const x = widthLayout.centers[index];
    const north = tagAccentMesh(new THREE.Mesh(dividerGeometry, dividerMat), 'divider-stripe', dividerNeonEnabled, 'x');
    north.position.set(x, dividerY, -halfDepth + 0.2);
    const south = tagAccentMesh(new THREE.Mesh(dividerGeometry, dividerMat), 'divider-stripe', dividerNeonEnabled, 'x');
    south.position.set(x, dividerY, halfDepth - 0.2);
    root.add(north, south);
  }

  for (let index = 0; index < depthLayout.centers.length; index++) {
    const ledColor = getLedColor(index + widthLayout.centers.length * 2);
    const dividerMat = createStripeMaterial(ledColor, dividerNeonEnabled, { emissiveIntensity: 0.28, opacity: 0.78, transparent: true, depthWrite: false });
    const z = depthLayout.centers[index];
    const west = tagAccentMesh(new THREE.Mesh(dividerGeometry, dividerMat), 'divider-stripe', dividerNeonEnabled, 'z');
    west.position.set(-halfWidth + 0.2, dividerY, z);
    const east = tagAccentMesh(new THREE.Mesh(dividerGeometry, dividerMat), 'divider-stripe', dividerNeonEnabled, 'z');
    east.position.set(halfWidth - 0.2, dividerY, z);
    root.add(west, east);
  }
}

function addCyberAccents(root, config) {
  addFloorStage(root, config);
  if (config.shape === 'rectangular') addRectangularAccents(root, config);
  else addCylindricalAccents(root, config);
}

function addSectorBranding(root, config) {
  const panelCount = 6;
  for (let i = 0; i < panelCount; i++) {
    const anchor = getPerimeterAnchor(config, (i / panelCount) * Math.PI * 2, 0.9);
    const panel = createPanelMesh(`SECTOR 0${i + 1}`, 4.2, 1.5, {
      subLabel: i % 2 === 0 ? 'FAIRY ROCKET ARENA' : 'CLOUD THREAT LANE',
      titleSize: 62,
      subSize: 20,
      bgStart: i % 2 === 0 ? '#08141d' : '#1c1120',
      bgEnd: i % 2 === 0 ? '#153749' : '#2b1838',
    });
    panel.position.set(anchor.x * 0.92, 4.6 + (i % 2) * 0.4, anchor.z * 0.92);
    panel.rotation.y = anchor.yaw;
    root.add(panel);
  }
}

function addLightGates(root, config) {
  const gateMat = createAccentMaterial(ARENA_ROLE_COLORS.accentSoft, { emissiveIntensity: 0.58, transparent: true, opacity: 0.72, depthWrite: false });
  const strutMat = createStructuralMaterial(ARENA_ROLE_COLORS.shellDark, { emissive: 0x183446, emissiveIntensity: 0.14, roughness: 0.24, metalness: 0.42 });
  for (let i = 0; i < 4; i++) {
    const anchor = getPerimeterAnchor(config, (i / 4) * Math.PI * 2 + Math.PI * 0.25, 1.1);
    const gate = new THREE.Group();
    const width = config.shape === 'rectangular' ? 3.2 : 2.8;
    const postLeft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.2, 0.16), strutMat);
    postLeft.position.set(-width * 0.5, 2.1, 0);
    const postRight = postLeft.clone();
    postRight.position.x *= -1;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(width + 0.24, 0.18, 0.18), gateMat);
    lintel.position.set(0, 4.1, 0);
    const threshold = new THREE.Mesh(new THREE.BoxGeometry(width + 0.1, 0.06, 0.14), gateMat);
    threshold.position.set(0, 0.12, 0);
    gate.add(postLeft, postRight, lintel, threshold);
    gate.position.set(anchor.x * 0.84, 0, anchor.z * 0.84);
    gate.rotation.y = anchor.yaw;
    root.add(gate);
  }
}

function addTechPanels(root, config) {
  const panelMat = createStructuralMaterial(0xd8e5f0, { emissive: 0x1a3142, emissiveIntensity: 0.1, roughness: 0.28, metalness: 0.4 });
  const lightMat = createAccentMaterial(0x8ae9ff, { emissiveIntensity: 0.48, transparent: true, opacity: 0.78, depthWrite: false });
  for (let i = 0; i < 8; i++) {
    const anchor = getPerimeterAnchor(config, (i / 8) * Math.PI * 2, 0.48);
    const panel = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.1, 0.18), panelMat);
    body.position.y = 2.2;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.12, 0.02), lightMat);
    strip.position.set(0, 2.7, 0.11);
    const strip2 = strip.clone();
    strip2.position.y = 1.98;
    panel.add(body, strip, strip2);
    panel.position.set(anchor.x, 0, anchor.z);
    panel.rotation.y = anchor.yaw;
    root.add(panel);
  }
}

function addGlassColumns(root, config) {
  const columns = [];
  const obstacleDefs = [];
  const glassMat = createAccentMaterial(0xd9f8ff, { emissive: 0x48d6ff, emissiveIntensity: 0.16, transparent: true, opacity: 0.18, depthWrite: true, roughness: 0.08, metalness: 0.22 });
  const ringMat = createAccentMaterial(0x90efff, { emissiveIntensity: 0.42, transparent: true, opacity: 0.76, depthWrite: false });
  const footprint = Math.sqrt(Math.max(1, config.width * config.depth));
  const columnCount = footprint < 20 ? 2 : THREE.MathUtils.clamp(Math.round(4 + footprint / 28), 4, 8);
  const anchors = getDistributedInteriorAnchors(config, columnCount, 2.8);
  const columnBaseY = Math.max(0.9, config.height * 0.08);
  const stepCount = Math.max(1, Math.round(config.glassColumnHeightFifths));
  for (let i = 0; i < anchors.length; i++) {
    const anchor = anchors[i];
    const column = new THREE.Group();
    const columnHeightFifths = 1 + (i % stepCount);
    const maxHeight = Math.max(2.2, config.height - columnBaseY - 1.25);
    const height = Math.min(config.height * (columnHeightFifths / 5), maxHeight);
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.56, height, 14, 1, true), glassMat);
    shell.userData.glassColumn = true;
    shell.position.y = height * 0.5;
    const ringTop = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.06, 8, 20), ringMat);
    ringTop.rotation.x = Math.PI * 0.5;
    ringTop.position.y = height - 0.1;
    const ringBottom = ringTop.clone();
    ringBottom.position.y = 0.18;
    column.add(shell, ringTop, ringBottom);

    const bubbleCount = 5 + (i % 4);
    const columnInfo = { bubbles: [], minY: 0.44, maxY: height - 0.34, sway: 0.05 + (i % 3) * 0.02 };
    for (let j = 0; j < bubbleCount; j++) {
      const bubble = new THREE.Mesh(
        new THREE.SphereGeometry(0.06 + ((j + i) % 3) * 0.024, 8, 8),
        new THREE.MeshStandardMaterial({
          color: 0xeefdff,
          emissive: 0x7fe6ff,
          emissiveIntensity: 0.36,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
          metalness: 0.04,
          roughness: 0.08,
        }),
      );
      const radial = 0.08 + ((j * 17 + i * 11) % 7) * 0.018;
      const orbitPhase = (j / Math.max(1, bubbleCount)) * Math.PI * 2 + i * 0.4;
      bubble.userData.baseX = Math.cos(orbitPhase) * radial;
      bubble.userData.baseZ = Math.sin(orbitPhase) * radial;
      bubble.userData.phase = (j / bubbleCount + i * 0.13) % 1;
      bubble.userData.speed = 0.18 + ((i + j) % 5) * 0.035;
      bubble.userData.spin = 0.55 + ((j + i) % 4) * 0.18;
      bubble.userData.orbitPhase = orbitPhase;
      bubble.position.set(bubble.userData.baseX, columnInfo.minY + bubble.userData.phase * (columnInfo.maxY - columnInfo.minY), bubble.userData.baseZ);
      column.add(bubble);
      columnInfo.bubbles.push(bubble);
    }

    column.position.set(anchor.x, columnBaseY, anchor.z);
    root.add(column);
    columns.push(columnInfo);
    obstacleDefs.push({
      x: column.position.x,
      y: column.position.y,
      z: column.position.z,
      radius: 0.78,
      collisionTop: height + 0.16,
    });
  }

  root.userData.animatedBubbleColumns = columns;
  root.userData.glassColumnObstacles = obstacleDefs;
}

function addCircularShell(root, config, wallMaterial, ceilingMaterial) {
  const halfWidth = config.width * 0.5;
  const halfDepth = config.depth * 0.5;
  const wallHeight = config.shape === 'cylindrical'
    ? config.height
    : Math.max(0.25, Math.min(config.roundingStartHeight, config.height));
  const capHeight = Math.max(0, config.height - wallHeight);

  const matteGlassWall = config.wallTexture === 'glass-grid';
  const matteGlassCeiling = config.ceilingTexture === 'glass-grid';

  const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48, 1, true), wallMaterial);
  wall.scale.set(halfWidth, wallHeight, halfDepth);
  wall.position.y = wallHeight * 0.5;
  wall.castShadow = !matteGlassWall;
  wall.receiveShadow = !matteGlassWall;
  root.add(wall);

  if (capHeight > 0.05 && config.shape !== 'cylindrical') {
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(1, 40, 22, 0, Math.PI * 2, 0, Math.PI * 0.5),
      ceilingMaterial,
    );
    cap.scale.set(halfWidth, capHeight, halfDepth);
    cap.position.y = wallHeight;
    cap.castShadow = !matteGlassCeiling;
    cap.receiveShadow = !matteGlassCeiling;
    root.add(cap);
  } else {
    const ceiling = new THREE.Mesh(new THREE.CircleGeometry(1, 48), ceilingMaterial);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.scale.set(halfWidth, halfDepth, 1);
    ceiling.position.y = config.height;
    ceiling.receiveShadow = !matteGlassCeiling;
    root.add(ceiling);
  }
}

function addRectangularShell(root, config, wallMaterial, ceilingMaterial) {
  const halfWidth = config.width * 0.5;
  const halfDepth = config.depth * 0.5;
  const wallHeight = config.height;

  const matteGlassWall = config.wallTexture === 'glass-grid';
  const matteGlassCeiling = config.ceilingTexture === 'glass-grid';

  const north = new THREE.Mesh(new THREE.PlaneGeometry(config.width, wallHeight), wallMaterial);
  north.position.set(0, wallHeight * 0.5, -halfDepth);
  north.receiveShadow = !matteGlassWall;
  north.castShadow = !matteGlassWall;
  root.add(north);

  const south = new THREE.Mesh(new THREE.PlaneGeometry(config.width, wallHeight), wallMaterial);
  south.position.set(0, wallHeight * 0.5, halfDepth);
  south.rotation.y = Math.PI;
  south.receiveShadow = !matteGlassWall;
  south.castShadow = !matteGlassWall;
  root.add(south);

  const west = new THREE.Mesh(new THREE.PlaneGeometry(config.depth, wallHeight), wallMaterial);
  west.position.set(-halfWidth, wallHeight * 0.5, 0);
  west.rotation.y = Math.PI * 0.5;
  west.receiveShadow = !matteGlassWall;
  west.castShadow = !matteGlassWall;
  root.add(west);

  const east = new THREE.Mesh(new THREE.PlaneGeometry(config.depth, wallHeight), wallMaterial);
  east.position.set(halfWidth, wallHeight * 0.5, 0);
  east.rotation.y = -Math.PI * 0.5;
  east.receiveShadow = !matteGlassWall;
  east.castShadow = !matteGlassWall;
  root.add(east);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(config.width, config.depth), ceilingMaterial);
  ceiling.rotation.x = Math.PI * 0.5;
  ceiling.position.y = config.height;
  ceiling.receiveShadow = !matteGlassCeiling;
  root.add(ceiling);
}

export function buildArenaShell(configValue, options = {}) {
  const config = normalizeArenaConfig(configValue);
  const root = new THREE.Group();
  root.name = options.debug ? 'arena-collision-shell' : 'arena-visual-shell';
  root.userData.glassColumnObstacles = [];

  const wallMaterial = options.wallMaterial ?? createMaterial(
    config.wallTexture,
    options.debug ? 0x2de2ff : 0xfff6ff,
    {
      role: 'wall',
      debug: options.debug ?? false,
      transparent: options.debug ?? false,
      opacity: options.debug ? 0.18 : 1,
      emissive: options.debug ? 0x0e6d85 : 0xf1b9dd,
      emissiveIntensity: options.debug ? 0.75 : 0.2,
      wireframe: options.debug ?? false,
      repeatX: Math.max(2, config.width / 18),
      repeatY: Math.max(2, config.height / 14),
    },
  );
  const ceilingMaterial = options.ceilingMaterial ?? createMaterial(
    config.ceilingTexture,
    options.debug ? 0xff9866 : 0xf4f3ff,
    {
      role: 'ceiling',
      debug: options.debug ?? false,
      transparent: options.debug ?? false,
      opacity: options.debug ? 0.16 : 1,
      emissive: options.debug ? 0x7b2d08 : 0xb7cbff,
      emissiveIntensity: options.debug ? 0.7 : 0.18,
      wireframe: options.debug ?? false,
      repeatX: Math.max(2, config.width / 22),
      repeatY: Math.max(2, config.depth / 22),
    },
  );

  if (!options.debug) {
    wallMaterial.side = config.shape === 'rectangular' ? THREE.FrontSide : THREE.BackSide;
    ceilingMaterial.side = THREE.DoubleSide;
    if (!options.wallMaterial) {
      // Distance cue when the player flies at the wall (see WallProximityGrid.js).
      const wallGrid = new WallProximityGrid(config);
      wallGrid.patchMaterial(wallMaterial);
      root.userData.wallProximityGrid = wallGrid;
    }
  }

  const ground = createGround(config);
  root.add(ground);

  if (config.shape === 'rectangular') addRectangularShell(root, config, wallMaterial, ceilingMaterial);
  else addCircularShell(root, config, wallMaterial, ceilingMaterial);

  if (!options.debug) {
    addCyberAccents(root, config);
    addAudienceSeats(root, config);
  }

  return root;
}

export function createStaticObjectMesh(object) {
  const root = new THREE.Group();
  root.position.set(object.x, object.y, object.z);
  root.rotation.y = object.rotationY;
  root.scale.set(object.scaleX, object.scaleY, object.scaleZ);
  root.userData.editorObjectId = object.id;

  let mesh;
  let baseRadius = 0.9;
  let baseTop = 1.2;
  if (object.type === 'crate') {
    mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 1.2, 1.4),
      new THREE.MeshStandardMaterial({ color: 0xf6f9ff, roughness: 0.28, metalness: 0.22, emissive: 0xff8fcb, emissiveIntensity: 0.08 }),
    );
    baseRadius = 0.98;
    baseTop = 0.62;
  } else if (object.type === 'arch') {
    mesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.9, 0.2, 8, 18, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xe8fbff, roughness: 0.22, metalness: 0.48, emissive: 0x35d9ff, emissiveIntensity: 0.18 }),
    );
    mesh.rotation.z = Math.PI;
    mesh.position.y = 0.9;
    baseRadius = 1.08;
    baseTop = 2.02;
  } else {
    mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.9, 2.4, 12),
      new THREE.MeshStandardMaterial({ color: 0xdce7f2, roughness: 0.26, metalness: 0.44, emissive: 0x73a7ff, emissiveIntensity: 0.14 }),
    );
    mesh.position.y = 1.2;
    baseRadius = 0.96;
    baseTop = 2.42;
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  root.userData.radius = baseRadius * Math.max(Math.abs(object.scaleX), Math.abs(object.scaleZ));
  root.userData.collisionTop = baseTop * Math.max(0.6, Math.abs(object.scaleY));
  root.userData.isObstacle = true;
  return root;
}