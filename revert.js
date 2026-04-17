const fs = require('fs');
let code = fs.readFileSync('src/utils/ProceduralModels.js', 'utf8');

const startStr = "export function createDomeMesh(radius, detail) {";
const endStr = "\nexport function createGroundMesh(radius) {";

const idx1 = code.indexOf(startStr);
const idx2 = code.indexOf(endStr);

if (idx1 >= 0 && idx2 >= 0) {
  const replacement = `export function createDomeMesh(radius, detail) {
  const group = new THREE.Group();
  const roofTransitionY = ARENA_HEIGHT - 0.5;
  const roofApexY = ARENA_HEIGHT;
  const roofTransitionRadius = radius - 0.5;
  const roofCenterY = (
    roofApexY
    + roofTransitionY
    - (roofTransitionRadius * roofTransitionRadius) / (roofApexY - roofTransitionY)
  ) / 2;
  const roofProfileRadius = roofApexY - roofCenterY;
  const roofCenter = new THREE.Vector3(0, roofCenterY, 0);
  const getRoofRadiusAtHeight = (y) => Math.sqrt(
    Math.max(0, roofProfileRadius * roofProfileRadius - (y - roofCenterY) * (y - roofCenterY))
  );

  const frameMat = new THREE.MeshStandardMaterial({ color: 0xd4dfd9, roughness: 0.4, metalness: 0.18, flatShading: true, emissive: 0x5d8c7f, emissiveIntensity: 0.15 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xe8fff6,
    emissive: 0x7db9a8,
    emissiveIntensity: 0.14,
    transparent: true,
    opacity: 0.28,
    roughness: 0.12,
    metalness: 0.02,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const hexRingGeo = getSharedGeo('domeHexRing', () => {
    const outer = new THREE.Shape();
    const inner = new THREE.Path();
    const outerRadius = 1.0;
    const innerRadius = 0.78;
    for (let i = 0; i < 6; i++) {
      const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
      const x = Math.cos(angle) * outerRadius;
      const y = Math.sin(angle) * outerRadius;
      if (i === 0) outer.moveTo(x, y);
      else outer.lineTo(x, y);
    }
    outer.closePath();
    for (let i = 0; i < 6; i++) {
      const angle = Math.PI / 6 + ((5 - i) / 6) * Math.PI * 2;
      const x = Math.cos(angle) * innerRadius;
      const y = Math.sin(angle) * innerRadius;
      if (i === 0) inner.moveTo(x, y);
      else inner.lineTo(x, y);
    }
    inner.closePath();
    outer.holes.push(inner);
    return new THREE.ShapeGeometry(outer);
  });
  const hexGlassGeo = getSharedGeo('domeHexGlass', () => {
    const shape = new THREE.Shape();
    const radius = 0.82;
    for (let i = 0; i < 6; i++) {
      const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  });
  const placeHexCell = (position, normal, scale = 1) => {
    const cell = new THREE.Group();
    cell.name = 'domeHexGroup';
    const frame = new THREE.Mesh(hexRingGeo, frameMat);
    frame.scale.setScalar(scale);
    cell.add(frame);
    const pane = new THREE.Mesh(hexGlassGeo, glassMat);
    pane.position.z = 0.01;
    pane.scale.setScalar(scale);
    cell.add(pane);
    cell.position.copy(position);
    cell.lookAt(position.clone().add(normal));
    return cell;
  };

  const wallBottomY = roofTransitionY - 0.55;
  const wallTopY = roofTransitionY - 0.4;
  const wallRows = Math.max(1, Math.round((wallTopY - wallBottomY) / 1.95) + 1);
  const wallCols = 18;
  const wallRadius = roofTransitionRadius + 0.15;
  const wallStepY = wallRows > 1 ? (wallTopY - wallBottomY) / (wallRows - 1) : 0;
  for (let row = 0; row < wallRows; row++) {
    const y = wallBottomY + row * wallStepY;
    const offset = (row % 2) * (Math.PI / wallCols);
    for (let col = 0; col < wallCols; col++) {
      const angle = (col / wallCols) * Math.PI * 2 + offset;
      const pos = new THREE.Vector3(Math.cos(angle) * wallRadius, y, Math.sin(angle) * wallRadius);
      const normal = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const cell = placeHexCell(pos, normal, 1.08);
      group.add(cell);
    }
  }

  const roofDepth = roofApexY - roofTransitionY;
  const roofRings = [
    { y: roofTransitionY + roofDepth * 0.10, count: 18, scale: 1.0 },
    { y: roofTransitionY + roofDepth * 0.26, count: 16, scale: 0.92 },
    { y: roofTransitionY + roofDepth * 0.44, count: 14, scale: 0.82 },
    { y: roofTransitionY + roofDepth * 0.62, count: 12, scale: 0.68 },
    { y: roofTransitionY + roofDepth * 0.78, count: 8, scale: 0.5 },
    { y: roofTransitionY + roofDepth * 0.90, count: 6, scale: 0.34 },
  ];
  for (const ring of roofRings) {
    const ringRadius = getRoofRadiusAtHeight(ring.y);
    for (let i = 0; i < ring.count; i++) {
      const angle = (i / ring.count) * Math.PI * 2;
      const pos = new THREE.Vector3(Math.cos(angle) * ringRadius, ring.y, Math.sin(angle) * ringRadius);
      const normal = pos.clone().sub(roofCenter).normalize();
      const cell = placeHexCell(pos, normal, ring.scale);
      group.add(cell);
    }
  }

  const baseGeo = new THREE.CylinderGeometry(radius + 0.1, radius + 0.1, 1.5, 18, 1, true);
  const brickMat = new THREE.MeshStandardMaterial({ color: 0x6d5b52, roughness: 0.9, flatShading: true });
  const baseWall = new THREE.Mesh(baseGeo, brickMat);
  baseWall.name = 'domeBaseWall';
  baseWall.position.y = 0.75;
  group.add(baseWall);

  const baseTrim = new THREE.Mesh(
    new THREE.TorusGeometry(radius + 0.02, 0.18, 8, 32),
    brickMat,
  );
  baseTrim.name = 'domeBaseTrim';
  baseTrim.rotation.x = Math.PI / 2;
  baseTrim.position.y = 1.48;
  group.add(baseTrim);

  const baseRing = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.4, 8, 32),
    frameMat
  );
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = 9.7;
  group.add(baseRing);

  return group;
}`;

  code = code.substring(0, idx1) + replacement + code.substring(idx2);
  fs.writeFileSync('src/utils/ProceduralModels.js', code);
  console.log('Restored ProceduralModels.js');
}
