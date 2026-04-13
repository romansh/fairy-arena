import fs from 'fs';

let content = fs.readFileSync('src/utils/ProceduralModels.js', 'utf-8');

const fairyRe = /export function createFairyMesh\(color = COLOR_PLAYER\) \{[\s\S]*?return group;\n\}/;

const newFairy = `export function createFairyMesh(color = COLOR_PLAYER) {
  const loaded = createModelInstance('fairy');
  if (loaded) {
    applyFairyColor(loaded, color);
    return loaded;
  }

  const group = new THREE.Group();

  // Materials
  const dressMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.1,
    roughness: 0.7,
    flatShading: true,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xffe0bd, roughness: 0.5, flatShading: true });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0xe8e541, roughness: 0.9, flatShading: true }); // Blonde hair
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x111111 });

  // Head - spherical and cute
  const headGeo = getSharedGeo('fairyHead', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.7, 16, 16));
  const head = new THREE.Mesh(headGeo, skinMat);
  head.name = 'fairyHead';
  head.position.set(0, FAIRY_RADIUS * 1.5, 0); // Moved up
  head.castShadow = true;
  group.add(head);

  // Hair Base
  const hairBaseGeo = getSharedGeo('fairyHairBase', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.75, 16, 16, 0, Math.PI * 2, 0, Math.PI / 2));
  const hairBase = new THREE.Mesh(hairBaseGeo, hairMat);
  hairBase.name = 'fairyHair';
  hairBase.position.copy(head.position);
  hairBase.position.y += 0.05;
  hairBase.position.z -= 0.05;
  hairBase.rotation.x = -0.2;
  group.add(hairBase);

  // Hair Bun (Space buns)
  const bunGeo = getSharedGeo('fairyBun', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.25, 12, 12));
  const bunL = new THREE.Mesh(bunGeo, hairMat);
  bunL.position.set(-FAIRY_RADIUS * 0.6, FAIRY_RADIUS * 2.0, -FAIRY_RADIUS * 0.15);
  group.add(bunL);
  const bunR = bunL.clone();
  bunR.position.x *= -1;
  group.add(bunR);

  // Eyes (Big cute eyes, facing +Z)
  const eyeL = new THREE.Mesh(bunGeo, darkMat);
  eyeL.scale.set(0.3, 0.4, 0.1);
  eyeL.position.set(-FAIRY_RADIUS * 0.25, FAIRY_RADIUS * 1.5, FAIRY_RADIUS * 0.65);
  group.add(eyeL);
  const eyeR = eyeL.clone();
  eyeR.position.x *= -1;
  group.add(eyeR);

  // Blush
  const blushGeo = new THREE.SphereGeometry(FAIRY_RADIUS * 0.1, 8, 8);
  const blushMat = new THREE.MeshBasicMaterial({ color: 0xff9999, transparent: true, opacity: 0.6 });
  const blushL = new THREE.Mesh(blushGeo, blushMat);
  blushL.position.set(-FAIRY_RADIUS * 0.4, FAIRY_RADIUS * 1.35, FAIRY_RADIUS * 0.55);
  blushL.scale.set(1.5, 0.8, 0.5);
  group.add(blushL);
  const blushR = blushL.clone();
  blushR.position.x *= -1;
  group.add(blushR);

  // Torso / Dress
  const torsoGeo = getSharedGeo('fairyTorso', () => new THREE.ConeGeometry(FAIRY_RADIUS * 0.6, FAIRY_RADIUS * 1.2, 12));
  const torso = new THREE.Mesh(torsoGeo, dressMat);
  torso.name = 'fairyTorso';
  // Move down to be under the head
  torso.position.set(0, FAIRY_RADIUS * 0.6, 0); 
  torso.castShadow = true;
  group.add(torso);

  // Limbs
  const armGeo = getSharedGeo('fairyArm', () => new THREE.CapsuleGeometry(FAIRY_RADIUS * 0.08, FAIRY_RADIUS * 0.5, 2, 5));
  const armL = new THREE.Mesh(armGeo, skinMat);
  armL.position.set(-FAIRY_RADIUS * 0.4, FAIRY_RADIUS * 0.8, FAIRY_RADIUS * 0.1);
  armL.rotation.z = 0.5;
  armL.rotation.x = -0.2;
  group.add(armL);
  
  // Right Arm (holding rocket launcher)
  const armR = new THREE.Mesh(armGeo, skinMat);
  armR.position.set(FAIRY_RADIUS * 0.4, FAIRY_RADIUS * 0.7, FAIRY_RADIUS * 0.25);
  armR.rotation.z = -0.3; // Bring closer to body
  armR.rotation.x = 1.0;  // Lift up to hold launcher pointing forward
  group.add(armR);

  const legGeo = getSharedGeo('fairyLeg', () => new THREE.CapsuleGeometry(FAIRY_RADIUS * 0.1, FAIRY_RADIUS * 0.6, 3, 5));
  const legL = new THREE.Mesh(legGeo, skinMat);
  legL.position.set(-FAIRY_RADIUS * 0.25, FAIRY_RADIUS * -0.1, 0);
  legL.rotation.z = 0.1;
  group.add(legL);
  const legR = legL.clone();
  legR.position.x *= -1;
  legR.rotation.z *= -1;
  group.add(legR);

  // Wings (Butterfly style)
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.6,
    emissive: color,
    emissiveIntensity: 0.6,
    side: THREE.DoubleSide,
    depthWrite: false,
    flatShading: true,
  });

  const upperWingGeo = getSharedGeo('fairyWingUp', () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(0.5, 0.8, 1.2, 0.6);
    s.quadraticCurveTo(1.4, 0.2, 1.0, 0.0);
    s.quadraticCurveTo(0.6, -0.2, 0, 0);
    return new THREE.ShapeGeometry(s);
  });
  
  const lowerWingGeo = getSharedGeo('fairyWingDown', () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(0.3, -0.6, 0.8, -0.5);
    s.quadraticCurveTo(0.9, -0.2, 0.6, 0.1);
    s.quadraticCurveTo(0.3, 0.1, 0, 0);
    return new THREE.ShapeGeometry(s);
  });

  const wingL_Up = new THREE.Mesh(upperWingGeo, wingMat);
  wingL_Up.name = 'fairyWingL';
  wingL_Up.position.set(-FAIRY_RADIUS * 0.1, FAIRY_RADIUS * 0.9, -FAIRY_RADIUS * 0.3);
  wingL_Up.rotation.set(-0.2, -0.5, 0.2);
  wingL_Up.userData.baseRotY = -0.5;
  wingL_Up.scale.setScalar(0.7);
  group.add(wingL_Up);

  const wingL_Down = new THREE.Mesh(lowerWingGeo, wingMat);
  wingL_Down.position.set(-FAIRY_RADIUS * 0.1, FAIRY_RADIUS * 0.7, -FAIRY_RADIUS * 0.3);
  wingL_Down.rotation.set(-0.2, -0.5, -0.1);
  wingL_Down.scale.setScalar(0.7);
  wingL_Up.add(wingL_Down); // Link to upper wing so they flap together

  const wingR_Up = new THREE.Mesh(upperWingGeo, wingMat);
  wingR_Up.name = 'fairyWingR';
  wingR_Up.position.set(FAIRY_RADIUS * 0.1, FAIRY_RADIUS * 0.9, -FAIRY_RADIUS * 0.3);
  wingR_Up.scale.x = -1; // Flip for right side
  wingR_Up.rotation.set(-0.2, 0.5, -0.2);
  wingR_Up.userData.baseRotY = 0.5;
  wingR_Up.scale.setScalar(0.7);
  group.add(wingR_Up);
  
  const wingR_Down = new THREE.Mesh(lowerWingGeo, wingMat);
  wingR_Down.position.set(0, -FAIRY_RADIUS * 0.2, 0); 
  wingR_Down.scale.x = 1;
  wingR_Up.add(wingR_Down);

  // Rocket Launcher
  const wandGeo = getSharedGeo('fairyWand', () => new THREE.CylinderGeometry(0.12, 0.14, 1.0, 8));
  // Keep it upright but rotate so it points forward
  wandGeo.rotateX(Math.PI / 2); // Now it's oriented along +Z locally
  const launcherMat = new THREE.MeshStandardMaterial({ color: 0x444444, metalness: 0.8, roughness: 0.3 });
  const wand = new THREE.Mesh(wandGeo, launcherMat);
  
  // Placed in the right hand, pointing forward (+Z)
  wand.position.set(FAIRY_RADIUS * 0.6, FAIRY_RADIUS * 0.6, FAIRY_RADIUS * 0.3);
  group.add(wand);
  
  const launcherTipGeo = new THREE.CylinderGeometry(0.16, 0.12, 0.2, 8);
  launcherTipGeo.rotateX(Math.PI / 2);
  const tipMat = new THREE.MeshStandardMaterial({ color: 0xff3300, emissive: 0xaa2200 });
  const tip = new THREE.Mesh(launcherTipGeo, tipMat);
  tip.position.z = 0.5; // Front of launcher
  wand.add(tip);

  const starGeo = getSharedGeo('fairyStar', () => new THREE.SphereGeometry(FAIRY_RADIUS * 0.15, 8, 8));
  const star = new THREE.Mesh(starGeo, new THREE.MeshStandardMaterial({ color: 0xfff3a1, emissive: 0xffcc55, emissiveIntensity: 0.8, flatShading: true }));
  star.name = 'fairyStar';
  star.position.set(0, 0, 0.6); // Tip glow
  wand.add(star);

  const glowGeo = getSharedGeo('fairyGlow', () => new THREE.SphereGeometry(FAIRY_RADIUS * 1.5, 12, 12));
  const glow = new THREE.Mesh(
    glowGeo,
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, flatShading: true, transparent: true, opacity: 0.15 })
  );
  glow.name = 'fairyGlow';
  glow.position.set(0, FAIRY_RADIUS * 0.8, 0);
  group.add(glow);

  group.userData.wings = [wingL_Up, wingR_Up];
  group.userData.glow = glow;
  group.userData.bodyMat = dressMat;
  group.userData.wingMat = wingMat;
  group.userData.star = star;

  return group;
}`;

content = content.replace(fairyRe, newFairy);
fs.writeFileSync('src/utils/ProceduralModels.js', content);
console.log('patched fairy');
