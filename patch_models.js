import fs from 'fs';

let content = fs.readFileSync('src/utils/ProceduralModels.js', 'utf-8');

// Update grass patch:
const grassRe = /export function createGrassPatch\(\) \{[\s\S]*?return mesh;\n\}/;
const newGrass = `export function createGrassPatch() {
  const loaded = createModelInstance('grass');
  if (loaded) return loaded;

  const geometries = [];
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);

  function addBranch(mat, radius, len, depth) {
    const isLeaf = depth >= 3;
    const geo = isLeaf ? new THREE.ConeGeometry(radius * 2.5, len, 4) : new THREE.CylinderGeometry(radius * 0.6, radius, len, 5);
    geo.translate(0, len / 2, 0);
    geo.applyMatrix4(mat);

    const color = isLeaf ? [0.4, 0.7, 0.3] : [0.35, 0.25, 0.15];
    const colors = new Float32Array(geo.attributes.position.count * 3);
    for (let j = 0; j < colors.length; j += 3) {
      colors[j] = color[0] + (Math.random()-0.5)*0.1;
      colors[j+1] = color[1] + (Math.random()-0.5)*0.1;
      colors[j+2] = color[2] + (Math.random()-0.5)*0.1;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometries.push(geo);

    if (isLeaf) return;

    const tipMat = mat.clone().multiply(new THREE.Matrix4().makeTranslation(0, len, 0));
    const branches = depth === 0 ? 3 : 2;
    for (let i = 0; i < branches; i++) {
        const branchMat = tipMat.clone();
        const rx = (Math.random() - 0.5) * 1.5;
        const ry = Math.random() * Math.PI * 2;
        const rz = (Math.random() - 0.5) * 1.5;
        branchMat.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')));
        addBranch(branchMat, radius * 0.6, len * 0.8, depth + 1);
    }
  }

  const baseMat = new THREE.Matrix4();
  addBranch(baseMat, 0.5, 4.0, 0);

  const mergedGeo = mergeGeometries(geometries);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  return new THREE.Mesh(mergedGeo, mat);
}`;

content = content.replace(grassRe, newGrass);

// Update dome:
const domeRe = /export function createDomeMesh\(radius, detail\) \{[\s\S]*?return group;\n\}/;
const newDome = `export function createDomeMesh(radius, detail) {
  const loaded = createModelInstance('dome');
  if (loaded) {
    loaded.scale.setScalar(radius / 25);
    return loaded;
  }

  const group = new THREE.Group();

  // Create a proper low-poly structural dome
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x884422, roughness: 0.7, metalness: 0.1, flatShading: true }); // wooden frame
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xccffff, transparent: true, opacity: 0.25, roughness: 0.1, metalness: 0.1 });

  // Geodesic icosphere for the dome top
  const domeGeo = new THREE.IcosahedronGeometry(radius, 2);
  // Remove lower half of the sphere
  const pos = domeGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < -0.1) {
      pos.setY(i, 0);
    }
  }
  domeGeo.computeVertexNormals();

  const domeFrame = new THREE.LineSegments(
    new THREE.WireframeGeometry(domeGeo),
    new THREE.LineBasicMaterial({ color: 0x442211, linewidth: 2 })
  );
  const domeGlass = new THREE.Mesh(domeGeo, glassMat);
  group.add(domeFrame);
  group.add(domeGlass);

  // Cylinder base structure
  const wallGeo = new THREE.CylinderGeometry(radius, radius, 10, 16, 1, true);
  const wallGlass = new THREE.Mesh(wallGeo, glassMat);
  const wallWire = new THREE.LineSegments(
    new THREE.WireframeGeometry(wallGeo),
    new THREE.LineBasicMaterial({ color: 0x442211 })
  );
  wallGlass.position.y = 5;
  wallWire.position.y = 5;
  group.add(wallGlass);
  group.add(wallWire);

  // Add robust base ring
  const baseRing = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.5, 8, 32),
    frameMat
  );
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = 0.2;
  group.add(baseRing);

  group.position.y = 10;
  domeFrame.position.y = 5;
  domeGlass.position.y = 5;
  
  return group;
}`;
content = content.replace(domeRe, newDome);

fs.writeFileSync('src/utils/ProceduralModels.js', content);
console.log('Patched');
