import * as THREE from 'three';
import type { ObstacleKind } from './runnerScene';

export interface ClothMesh {
  mesh: THREE.Mesh;
  basePositions: Float32Array;
  width: number;
  height: number;
}

export interface JonSnowRig {
  playerGroup: THREE.Group;
  bodyRig: THREE.Group;
  headGroup: THREE.Group;
  torsoGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  cloakCloth: ClothMesh;
  torchFlame: THREE.Group;
  torchLight: THREE.PointLight;
  shadowBlob: THREE.Mesh;
}

export interface GhostDirewolfRig {
  root: THREE.Group;
  body: THREE.Group;
  frontLeftLeg: THREE.Group;
  frontRightLeg: THREE.Group;
  backLeftLeg: THREE.Group;
  backRightLeg: THREE.Group;
  tail: THREE.Group;
  head: THREE.Group;
}

export interface WightUnit {
  group: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  baseX: number;
  baseZ: number;
  phaseOffset: number;
}

export interface ArmyOfTheDeadRig {
  root: THREE.Group;
  nightKing: THREE.Group;
  nkLeftArm: THREE.Group;
  nkRightArm: THREE.Group;
  nkLeftLeg: THREE.Group;
  nkRightLeg: THREE.Group;
  nkCapeCloth: ClothMesh;
  nkGlowLight: THREE.PointLight;
  wights: WightUnit[];
  eyeMaterial: THREE.MeshBasicMaterial;
  eyeSpriteMat: THREE.SpriteMaterial;
}

export interface ViserionRig {
  root: THREE.Group;
  leftWingInner: THREE.Group;
  leftWingOuter: THREE.Group;
  rightWingInner: THREE.Group;
  rightWingOuter: THREE.Group;
  tailSegments: THREE.Group[];
  fireBreath: THREE.Group;
  fireLight: THREE.PointLight;
}

export interface TheWallBackdropRig {
  root: THREE.Group;
  wallGroup: THREE.Group;
  auroraMeshes: THREE.Mesh[];
  beaconFlames: THREE.Mesh[];
}

export interface GotTextures {
  cobbleMap: THREE.Texture;
  cobbleNormal: THREE.Texture;
  cobbleRoughness: THREE.Texture;
  iceMap: THREE.Texture;
  iceNormal: THREE.Texture;
  iceRoughness: THREE.Texture;
  stoneMap: THREE.Texture;
  stoneNormal: THREE.Texture;
  stoneRoughness: THREE.Texture;
  snowMap: THREE.Texture;
  snowNormal: THREE.Texture;
  snowRoughness: THREE.Texture;
  skyPano: THREE.Texture;
  glowSprite: THREE.CanvasTexture;
}

/**
 * Generates a crisp radial soft-bloom sprite texture on an offscreen canvas
 * for torch halos, glowing White Walker eyes, moon glow, and blue dragonfire.
 */
function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      2,
      size / 2,
      size / 2,
      size / 2
    );
    grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.75)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.18)');
    grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads all Nano Banana generated seamless PBR textures + procedural glow sprite.
 */
export function loadGotTextures(): GotTextures {
  const loader = new THREE.TextureLoader();

  const configure = (
    url: string,
    repX: number,
    repY: number,
    isColor = true
  ) => {
    const tex = loader.load(url);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX, repY);
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    return tex;
  };

  const skyPano = loader.load('/textures/northern_sky_pano.jpg');
  skyPano.mapping = THREE.EquirectangularReflectionMapping;
  skyPano.colorSpace = THREE.SRGBColorSpace;

  return {
    cobbleMap: configure('/textures/frozen_cobble.jpg', 2, 3, true),
    cobbleNormal: configure('/textures/frozen_cobble_normal.jpg', 2, 3, false),
    cobbleRoughness: configure('/textures/frozen_cobble_roughness.jpg', 2, 3, false),
    iceMap: configure('/textures/glacial_ice.jpg', 1, 1, true),
    iceNormal: configure('/textures/glacial_ice_normal.jpg', 1, 1, false),
    iceRoughness: configure('/textures/glacial_ice_roughness.jpg', 1, 1, false),
    stoneMap: configure('/textures/weathered_stone.jpg', 1, 2, true),
    stoneNormal: configure('/textures/weathered_stone_normal.jpg', 1, 2, false),
    stoneRoughness: configure('/textures/weathered_stone_roughness.jpg', 1, 2, false),
    snowMap: configure('/textures/snow_drift.jpg', 5, 2, true),
    snowNormal: configure('/textures/snow_drift_normal.jpg', 5, 2, false),
    snowRoughness: configure('/textures/snow_drift_roughness.jpg', 5, 2, false),
    skyPano,
    glowSprite: createGlowSpriteTexture(),
  };
}

/**
 * Creates a subdivided vertical cloth plane anchored along its top edge (y = 0)
 * for real-time wind-whipped cloak simulation.
 */
function createClothMesh(
  width: number,
  height: number,
  segW: number,
  segH: number,
  material: THREE.Material
): ClothMesh {
  const geom = new THREE.PlaneGeometry(width, height, segW, segH);
  // Shift vertices so top edge sits at y = 0 and drapes downward to y = -height
  geom.translate(0, -height * 0.5, 0);
  // Slight flared trapezoidal medieval cloak taper (narrower at shoulders, wider at hem)
  const pos = geom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const fracDown = Math.min(1, Math.max(0, -y / height));
    const x = pos.getX(i);
    const flare = 0.72 + fracDown * 0.58;
    // Slight natural curve wrapping around shoulders/back
    const zCurve = Math.cos((x / (width * 0.5)) * 1.1) * 0.08 * (1 - fracDown * 0.4);
    pos.setXYZ(i, x * flare, y, zCurve);
  }
  geom.computeVertexNormals();
  const basePositions = new Float32Array(pos.array.length);
  basePositions.set(pos.array);

  const mesh = new THREE.Mesh(geom, material);
  mesh.castShadow = true;
  return { mesh, basePositions, width, height };
}

/**
 * Updates live wind-billow vertex displacement on a cloak mesh.
 */
export function animateClothMesh(
  cloth: ClothMesh,
  time: number,
  speed: number,
  lateralVx: number,
  airborneLift: number
): void {
  const pos = cloth.mesh.geometry.attributes.position as THREE.BufferAttribute;
  const base = cloth.basePositions;
  const windForce = Math.min(1.35, 0.35 + speed * 0.032) + airborneLift * 0.45;

  for (let i = 0; i < pos.count; i++) {
    const bx = base[i * 3];
    const by = base[i * 3 + 1];
    const bz = base[i * 3 + 2];

    const frac = Math.min(1, Math.max(0, -by / cloth.height));
    const weight = frac * frac; // anchored stiffly at collar, free-flowing at hem

    // Travelling cloth ripple wave down the length of the cloak
    const ripple =
      Math.sin(time * 13.5 - frac * 5.8 + bx * 3.1) * 0.14 * weight +
      Math.cos(time * 21.0 - frac * 8.5 - bx * 2.2) * 0.055 * weight;

    // Trail backward (+Z) as Jon sprints forward (-Z)
    const trailZ = bz + weight * (0.58 * windForce) + ripple;
    // Slight upward lift from wind drag
    const liftY = by + weight * (0.22 * windForce);
    // Lateral whip when dodging between lanes
    const whipX = bx - lateralVx * 0.032 * weight + Math.sin(time * 9 + frac * 3) * 0.03 * weight;

    pos.setXYZ(i, whipX, liftY, trailZ);
  }
  pos.needsUpdate = true;
  cloth.mesh.geometry.computeVertexNormals();
}

/**
 * Builds sculpted Jon Snow — Lord Commander of the Night's Watch.
 * Smooth anatomical silhouettes (capsules + sculpted breastplate + layered wolf-fur mantle),
 * live vertex-simulated flowing cloak, detailed Longclaw sword with Direwolf pommel,
 * and blazing Dragonglass Torch with dynamic firelight.
 */
export function buildJonSnowRig(glowSprite: THREE.Texture): JonSnowRig {
  const playerGroup = new THREE.Group();
  const bodyRig = new THREE.Group();
  playerGroup.add(bodyRig);

  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x1a1f28,
    roughness: 0.68,
    metalness: 0.22,
  });
  const quiltedMat = new THREE.MeshStandardMaterial({
    color: 0x12161d,
    roughness: 0.8,
    metalness: 0.14,
  });
  const cloakMat = new THREE.MeshStandardMaterial({
    color: 0x0b0e14,
    roughness: 0.92,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  const furMat = new THREE.MeshStandardMaterial({
    color: 0x262b36,
    roughness: 0.96,
    metalness: 0.04,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xc2cedc,
    roughness: 0.24,
    metalness: 0.88,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xd9b399,
    roughness: 0.62,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x141216,
    roughness: 0.86,
  });
  const pommelMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0x94a3b8,
    emissiveIntensity: 0.22,
    roughness: 0.3,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0xc8964c,
    roughness: 0.32,
    metalness: 0.78,
  });

  // --- SCULPTED ANATOMICAL TORSO ---
  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 1.15;
  bodyRig.add(torsoGroup);

  // Tapered northern cuirass (smooth cylinder-lathe profile instead of box)
  const chest = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.26, 0.68, 12),
    leatherMat
  );
  chest.scale.set(1.12, 1.0, 0.74);
  chest.castShadow = true;
  torsoGroup.add(chest);

  // Quilted leather armored breastplate overlay
  const breastplate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.28, 0.44, 10),
    quiltedMat
  );
  breastplate.position.y = 0.08;
  breastplate.scale.set(1.14, 1.0, 0.79);
  torsoGroup.add(breastplate);

  // Steel neck gorget collar
  const gorget = new THREE.Mesh(
    new THREE.TorusGeometry(0.19, 0.045, 8, 16),
    steelMat
  );
  gorget.rotation.x = Math.PI / 2;
  gorget.position.y = 0.35;
  torsoGroup.add(gorget);

  // Flared northern leather surcoat skirt
  const surcoat = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.44, 0.44, 12, 1, true),
    quiltedMat
  );
  surcoat.material = quiltedMat.clone();
  surcoat.material.side = THREE.DoubleSide;
  surcoat.position.y = -0.46;
  surcoat.scale.set(1.06, 1, 0.82);
  torsoGroup.add(surcoat);

  // Sword belt + Stark Direwolf bronze buckle
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.295, 0.305, 0.11, 12),
    new THREE.MeshStandardMaterial({ color: 0x332016, roughness: 0.8 })
  );
  belt.position.y = -0.26;
  belt.scale.set(1.08, 1, 0.8);
  torsoGroup.add(belt);

  const buckle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.068, 0.04, 8),
    bronzeMat
  );
  buckle.rotation.x = Math.PI / 2;
  buckle.position.set(0, -0.26, 0.24);
  torsoGroup.add(buckle);

  // Cross-chest leather baldric strap
  const strap = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.032, 6, 18),
    new THREE.MeshStandardMaterial({ color: 0x2a1b12, roughness: 0.82 })
  );
  strap.position.set(0, 0.04, 0);
  strap.rotation.set(0.22, 0.15, -0.72);
  strap.scale.set(1.05, 1.12, 0.72);
  torsoGroup.add(strap);

  // Organic clustered Wolf-Fur Night's Watch Mantle across shoulders!
  const mantleClusterCoords = [
    [0, 0.34, 0.14, 0.24, 0.16, 0.2],
    [-0.24, 0.34, 0.08, 0.22, 0.16, 0.22],
    [0.24, 0.34, 0.08, 0.22, 0.16, 0.22],
    [-0.4, 0.3, 0.02, 0.2, 0.15, 0.21],
    [0.4, 0.3, 0.02, 0.2, 0.15, 0.21],
    [-0.14, 0.38, -0.1, 0.17, 0.13, 0.16],
    [0.14, 0.38, -0.1, 0.17, 0.13, 0.16],
  ];
  for (const [x, y, z, sx, sy, sz] of mantleClusterCoords) {
    const tuft = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 1), furMat);
    tuft.position.set(x, y, z);
    tuft.scale.set(sx, sy, sz);
    tuft.castShadow = true;
    torsoGroup.add(tuft);
  }

  // Curved steel pauldrons under the fur
  for (const side of [-1, 1]) {
    const pauldron = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
      steelMat
    );
    pauldron.position.set(side * 0.39, 0.24, 0);
    pauldron.rotation.z = side * -0.42;
    torsoGroup.add(pauldron);
  }

  // --- LONGCLAW (Valyrian Steel Bastard Sword across Jon's back) ---
  const swordGroup = new THREE.Group();
  swordGroup.position.set(0.08, 0.06, 0.26);
  swordGroup.rotation.z = -0.56;
  torsoGroup.add(swordGroup);

  const scabbard = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.022, 1.06, 8),
    new THREE.MeshStandardMaterial({ color: 0x201714, roughness: 0.75 })
  );
  scabbard.scale.set(1.4, 1, 0.55);
  scabbard.position.y = -0.18;
  swordGroup.add(scabbard);

  const ricasso = new THREE.Mesh(
    new THREE.BoxGeometry(0.055, 0.26, 0.018),
    steelMat
  );
  ricasso.position.y = 0.28;
  swordGroup.add(ricasso);

  const crossguard = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.022, 0.3, 4, 8),
    steelMat
  );
  crossguard.rotation.z = Math.PI / 2;
  crossguard.position.y = 0.39;
  swordGroup.add(crossguard);

  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.028, 0.26, 8),
    new THREE.MeshStandardMaterial({ color: 0x2d1e17, roughness: 0.9 })
  );
  grip.position.y = 0.53;
  swordGroup.add(grip);

  // Detailed White Direwolf Head Pommel (Ghost!)
  const wolfHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.058, 10, 8),
    pommelMat
  );
  wolfHead.position.y = 0.68;
  wolfHead.scale.set(0.95, 1.05, 1.35);
  swordGroup.add(wolfHead);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.06, 4), pommelMat);
    ear.position.set(side * 0.032, 0.74, -0.01);
    swordGroup.add(ear);
  }

  // --- REAL-TIME VERTEX-ANIMATED NIGHT'S WATCH CLOAK ---
  const cloakCloth = createClothMesh(0.86, 1.42, 8, 12, cloakMat);
  cloakCloth.mesh.position.set(0, 0.35, 0.22);
  torsoGroup.add(cloakCloth.mesh);

  // --- SCULPTED HEAD & WAVY NORTHERN HAIR ---
  const headGroup = new THREE.Group();
  headGroup.position.y = 1.79;
  bodyRig.add(headGroup);

  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.115, 0.16, 10),
    skinMat
  );
  neck.position.y = -0.15;
  headGroup.add(neck);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.185, 14, 12), skinMat);
  cranium.scale.set(0.92, 1.08, 0.96);
  cranium.castShadow = true;
  headGroup.add(cranium);

  // Sculpted Jon Snow dark wavy hair + tied northern locks
  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.198, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.68),
    hairMat
  );
  hairCrown.position.set(0, 0.03, 0.02);
  hairCrown.scale.set(0.98, 1.05, 1.04);
  headGroup.add(hairCrown);

  const curlPositions = [
    [0, -0.02, 0.16, 0.11],
    [-0.12, -0.05, 0.13, 0.095],
    [0.12, -0.05, 0.13, 0.095],
    [-0.15, -0.01, 0.04, 0.08],
    [0.15, -0.01, 0.04, 0.08],
    [0, -0.11, 0.15, 0.09],
  ];
  for (const [cx, cy, cz, r] of curlPositions) {
    const lock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), hairMat);
    lock.position.set(cx, cy, cz);
    headGroup.add(lock);
  }

  // --- ARTICULATED CAPSULE ARMS & GAUNTLETS ---
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.42, 1.44, 0);
  bodyRig.add(leftArmPivot);

  const leftArmMesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.085, 0.44, 6, 10),
    leatherMat
  );
  leftArmMesh.position.y = -0.26;
  leftArmMesh.castShadow = true;
  leftArmPivot.add(leftArmMesh);

  const leftGauntlet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.088, 0.072, 0.22, 8),
    quiltedMat
  );
  leftGauntlet.position.y = -0.45;
  leftArmPivot.add(leftGauntlet);

  // Blazing Dragonglass Torch in left hand!
  const torchGroup = new THREE.Group();
  torchGroup.position.set(-0.05, -0.57, -0.15);
  torchGroup.rotation.x = 0.56;
  leftArmPivot.add(torchGroup);

  const torchStick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.034, 0.58, 7),
    new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.9 })
  );
  torchStick.position.y = 0.12;
  torchGroup.add(torchStick);

  const torchBasket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.045, 0.14, 7),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.4 })
  );
  torchBasket.position.y = 0.42;
  torchGroup.add(torchBasket);

  const torchFlame = new THREE.Group();
  torchFlame.position.y = 0.48;
  torchGroup.add(torchFlame);

  const outerFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.34, 7),
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.9,
    })
  );
  outerFlame.position.y = 0.13;
  torchFlame.add(outerFlame);

  const innerFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.06, 0.21, 6),
    new THREE.MeshBasicMaterial({ color: 0xfef08a })
  );
  innerFlame.position.y = 0.09;
  torchFlame.add(innerFlame);

  const torchHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowSprite,
      color: 0xff8a2b,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  torchHalo.scale.set(1.35, 1.35, 1);
  torchHalo.position.y = 0.14;
  torchFlame.add(torchHalo);

  const torchLight = new THREE.PointLight(0xff8a2b, 5.2, 16, 1.4);
  torchLight.position.set(0, 0.22, 0);
  torchFlame.add(torchLight);

  // Right arm
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.42, 1.44, 0);
  bodyRig.add(rightArmPivot);

  const rightArmMesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.085, 0.44, 6, 10),
    leatherMat
  );
  rightArmMesh.position.y = -0.26;
  rightArmMesh.castShadow = true;
  rightArmPivot.add(rightArmMesh);

  const rightGauntlet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.088, 0.072, 0.22, 8),
    quiltedMat
  );
  rightGauntlet.position.y = -0.45;
  rightArmPivot.add(rightGauntlet);

  // --- ARTICULATED CAPSULE LEGS & FUR-CUFFED BOOTS ---
  function buildLeg(xPos: number) {
    const pivot = new THREE.Group();
    pivot.position.set(xPos, 0.78, 0);
    bodyRig.add(pivot);

    const leg = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.095, 0.56, 6, 10),
      leatherMat
    );
    leg.position.y = -0.36;
    leg.castShadow = true;
    pivot.add(leg);

    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.108, 0.13, 10),
      furMat
    );
    cuff.position.y = -0.42;
    pivot.add(cuff);

    const bootFoot = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.085, 0.12, 4, 8),
      quiltedMat
    );
    bootFoot.rotation.x = Math.PI / 2;
    bootFoot.position.set(0, -0.7, -0.05);
    pivot.add(bootFoot);

    return pivot;
  }

  const leftLegPivot = buildLeg(-0.18);
  const rightLegPivot = buildLeg(0.18);

  // Ground shadow
  const shadowBlob = new THREE.Mesh(
    new THREE.CircleGeometry(0.75, 24),
    new THREE.MeshBasicMaterial({
      color: 0x020617,
      transparent: true,
      opacity: 0.62,
    })
  );
  shadowBlob.rotation.x = -Math.PI / 2;
  shadowBlob.position.y = 0.025;

  return {
    playerGroup,
    bodyRig,
    headGroup,
    torsoGroup,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    cloakCloth,
    torchFlame,
    torchLight,
    shadowBlob,
  };
}

/**
 * Builds Ghost — Jon Snow's loyal albino Direwolf loping alongside the frozen causeway!
 */
export function buildGhostDirewolf(): GhostDirewolfRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const whiteFurMat = new THREE.MeshStandardMaterial({
    color: 0xeaf2fb,
    roughness: 0.9,
    metalness: 0.04,
  });
  const shadowFurMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.92,
  });
  const redEyeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

  // Muscular canine torso (pointing -Z forward!)
  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.24, 0.72, 6, 10),
    whiteFurMat
  );
  torso.rotation.x = Math.PI / 2;
  torso.position.set(0, 0.64, 0);
  torso.castShadow = true;
  body.add(torso);

  // Thick snowy chest ruff
  const ruff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 1), whiteFurMat);
  ruff.position.set(0, 0.7, -0.36);
  ruff.scale.set(1.05, 1.1, 1.15);
  body.add(ruff);

  // Head & pointed ears
  const head = new THREE.Group();
  head.position.set(0, 0.88, -0.58);
  body.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), whiteFurMat);
  skull.scale.set(0.95, 0.9, 1.25);
  head.add(skull);

  const snout = new THREE.Mesh(
    new THREE.ConeGeometry(0.095, 0.28, 6),
    shadowFurMat
  );
  snout.rotation.x = -Math.PI / 2;
  snout.position.set(0, -0.03, -0.22);
  head.add(snout);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.17, 4), whiteFurMat);
    ear.position.set(side * 0.095, 0.16, 0.02);
    ear.rotation.z = side * -0.18;
    head.add(ear);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), redEyeMat);
    eye.position.set(side * 0.075, 0.04, -0.14);
    head.add(eye);
  }

  // 4 Articulated galloping legs
  function wolfLeg(x: number, z: number) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.56, z);
    const mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.062, 0.42, 4, 8),
      shadowFurMat
    );
    mesh.position.y = -0.26;
    pivot.add(mesh);
    body.add(pivot);
    return pivot;
  }

  const frontLeftLeg = wolfLeg(-0.16, -0.34);
  const frontRightLeg = wolfLeg(0.16, -0.34);
  const backLeftLeg = wolfLeg(-0.16, 0.34);
  const backRightLeg = wolfLeg(0.16, 0.34);

  // Bushy white wolf tail
  const tail = new THREE.Group();
  tail.position.set(0, 0.68, 0.46);
  const tailMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.62, 7),
    whiteFurMat
  );
  tailMesh.rotation.x = Math.PI * 0.65;
  tailMesh.position.set(0, 0.06, 0.26);
  tail.add(tailMesh);
  body.add(tail);

  return {
    root,
    body,
    frontLeftLeg,
    frontRightLeg,
    backLeftLeg,
    backRightLeg,
    tail,
    head,
  };
}

/**
 * Builds the sculpted Night King (with crown of frost horns, live-animated tattered frost cape,
 * translucent Ice Javelin) and 6 pursuing Wights with additive electric-blue eye glows!
 */
export function buildArmyOfTheDead(glowSprite: THREE.Texture): ArmyOfTheDeadRig {
  const root = new THREE.Group();

  const nkSkinMat = new THREE.MeshStandardMaterial({
    color: 0x99c2dc,
    roughness: 0.42,
    metalness: 0.2,
  });
  const nkArmorMat = new THREE.MeshStandardMaterial({
    color: 0x132030,
    roughness: 0.38,
    metalness: 0.72,
  });
  const nkCapeMat = new THREE.MeshStandardMaterial({
    color: 0x0b1624,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const iceSpearMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    emissive: 0x0284c7,
    emissiveIntensity: 0.95,
    roughness: 0.1,
    metalness: 0.25,
    transparent: true,
    opacity: 0.9,
  });
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0x38e8ff });
  const eyeSpriteMat = new THREE.SpriteMaterial({
    map: glowSprite,
    color: 0x38e8ff,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // --- THE NIGHT KING ---
  const nightKing = new THREE.Group();
  nightKing.scale.setScalar(1.24);
  root.add(nightKing);

  const nkTorso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.25, 0.84, 10),
    nkArmorMat
  );
  nkTorso.scale.set(1.12, 1, 0.74);
  nkTorso.position.y = 1.24;
  nightKing.add(nkTorso);

  // Ribbed ancient ice-armor pauldrons
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.44, 5),
      nkArmorMat
    );
    shoulder.position.set(side * 0.44, 1.62, 0);
    shoulder.rotation.z = side * -0.62;
    nightKing.add(shoulder);
  }

  // Sculpted Skull + Iconic Crown of 7 Frost Horns
  const nkHead = new THREE.Group();
  nkHead.position.y = 1.9;
  nightKing.add(nkHead);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), nkSkinMat);
  skull.scale.set(0.9, 1.12, 0.95);
  nkHead.add(skull);

  const hornAngles = [-0.85, -0.56, -0.28, 0, 0.28, 0.56, 0.85];
  for (const a of hornAngles) {
    const len = 0.28 - Math.abs(a) * 0.12;
    const h = new THREE.Mesh(new THREE.ConeGeometry(0.036, len, 5), nkSkinMat);
    h.position.set(Math.sin(a) * 0.165, 0.2 + (0.28 - len) * 0.2, Math.cos(a) * -0.04);
    h.rotation.z = -a * 0.55;
    nkHead.add(h);
  }

  // Piercing Glowing Electric-Blue Eyes + Additive Lens Flare Halos!
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), eyeMaterial);
    eye.position.set(side * 0.072, 0.03, -0.165);
    nkHead.add(eye);

    const flare = new THREE.Sprite(eyeSpriteMat);
    flare.scale.set(0.32, 0.2, 1);
    flare.position.set(side * 0.072, 0.03, -0.19);
    nkHead.add(flare);
  }

  // Live-animated tattered frost cape
  const nkCapeCloth = createClothMesh(0.84, 1.48, 6, 10, nkCapeMat);
  nkCapeCloth.mesh.position.set(0, 1.62, 0.22);
  nightKing.add(nkCapeCloth.mesh);

  // Arms + Crystalline Ice Javelin
  const nkLeftArm = new THREE.Group();
  nkLeftArm.position.set(-0.44, 1.56, 0);
  nightKing.add(nkLeftArm);
  const nkLeftArmMesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.078, 0.52, 5, 8),
    nkArmorMat
  );
  nkLeftArmMesh.position.y = -0.3;
  nkLeftArm.add(nkLeftArmMesh);

  const nkRightArm = new THREE.Group();
  nkRightArm.position.set(0.44, 1.56, 0);
  nightKing.add(nkRightArm);
  const nkRightArmMesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.078, 0.52, 5, 8),
    nkArmorMat
  );
  nkRightArmMesh.position.y = -0.3;
  nkRightArm.add(nkRightArmMesh);

  const iceSpear = new THREE.Mesh(
    new THREE.ConeGeometry(0.048, 2.55, 5),
    iceSpearMat
  );
  iceSpear.position.set(0.06, -0.35, -0.35);
  iceSpear.rotation.x = -Math.PI * 0.54;
  nkRightArm.add(iceSpear);

  const nkLeftLeg = new THREE.Group();
  nkLeftLeg.position.set(-0.18, 0.8, 0);
  nightKing.add(nkLeftLeg);
  const nkLeftLegMesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.09, 0.62, 5, 8),
    nkArmorMat
  );
  nkLeftLegMesh.position.y = -0.38;
  nkLeftLeg.add(nkLeftLegMesh);

  const nkRightLeg = new THREE.Group();
  nkRightLeg.position.set(0.18, 0.8, 0);
  nightKing.add(nkRightLeg);
  const nkRightLegMesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.09, 0.62, 5, 8),
    nkArmorMat
  );
  nkRightLegMesh.position.y = -0.38;
  nkRightLeg.add(nkRightLegMesh);

  const nkGlowLight = new THREE.PointLight(0x38bdf8, 4.6, 16, 1.4);
  nkGlowLight.position.set(0, 2.1, -0.8);
  nightKing.add(nkGlowLight);

  // --- 6 FLANKING WIGHTS ---
  const wightMat = new THREE.MeshStandardMaterial({
    color: 0x26323f,
    roughness: 0.85,
  });
  const wightRagMat = new THREE.MeshStandardMaterial({
    color: 0x121820,
    roughness: 0.95,
  });

  const wightConfigs = [
    { x: -3.1, z: -0.75, scale: 0.94, phase: 0.2 },
    { x: -2.05, z: -0.25, scale: 1.0, phase: 1.4 },
    { x: -1.1, z: 0.4, scale: 1.05, phase: 2.5 },
    { x: 1.15, z: 0.35, scale: 1.02, phase: 3.7 },
    { x: 2.15, z: -0.3, scale: 0.96, phase: 4.8 },
    { x: 3.15, z: -0.8, scale: 0.92, phase: 5.9 },
  ];

  const wights: WightUnit[] = wightConfigs.map((cfg) => {
    const g = new THREE.Group();
    g.position.set(cfg.x, 0, cfg.z);
    g.scale.setScalar(cfg.scale);

    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.2, 0.44, 5, 8),
      wightRagMat
    );
    torso.position.y = 1.08;
    torso.rotation.x = -0.22;
    g.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 9, 8), wightMat);
    head.position.set(0, 1.6, -0.1);
    g.add(head);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), eyeMaterial);
      eye.position.set(side * 0.06, 1.62, -0.23);
      g.add(eye);

      const glow = new THREE.Sprite(eyeSpriteMat);
      glow.scale.set(0.24, 0.16, 1);
      glow.position.set(side * 0.06, 1.62, -0.25);
      g.add(glow);
    }

    const leftArm = new THREE.Group();
    leftArm.position.set(-0.28, 1.36, -0.06);
    const lArmM = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.055, 0.48, 4, 7),
      wightMat
    );
    lArmM.position.y = -0.26;
    leftArm.add(lArmM);
    g.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.28, 1.36, -0.06);
    const rArmM = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.055, 0.48, 4, 7),
      wightMat
    );
    rArmM.position.y = -0.26;
    rightArm.add(rArmM);
    g.add(rightArm);

    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.13, 0.72, 0);
    const lLegM = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.068, 0.56, 4, 7),
      wightRagMat
    );
    lLegM.position.y = -0.34;
    leftLeg.add(lLegM);
    g.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.13, 0.72, 0);
    const rLegM = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.068, 0.56, 4, 7),
      wightRagMat
    );
    rLegM.position.y = -0.34;
    rightLeg.add(rLegM);
    g.add(rightLeg);

    root.add(g);
    return {
      group: g,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      baseX: cfg.x,
      baseZ: cfg.z,
      phaseOffset: cfg.phase,
    };
  });

  return {
    root,
    nightKing,
    nkLeftArm,
    nkRightArm,
    nkLeftLeg,
    nkRightLeg,
    nkCapeCloth,
    nkGlowLight,
    wights,
    eyeMaterial,
    eyeSpriteMat,
  };
}

/**
 * Builds sculpted Viserion — the Undead Ice Dragon with curved scalloped bat-wings,
 * sinuous TubeGeometry neck, dorsal spikes, and volumetric blue dragonfire breath!
 */
export function buildViserionDragon(glowSprite: THREE.Texture): ViserionRig {
  const root = new THREE.Group();

  const scaleMat = new THREE.MeshStandardMaterial({
    color: 0x1b2b3b,
    roughness: 0.48,
    metalness: 0.48,
  });
  const wingMembraneMat = new THREE.MeshStandardMaterial({
    color: 0x0d2238,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.36,
    roughness: 0.42,
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
  });
  const blueGlowMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff });

  // Sculpted organic dragon torso via LatheGeometry
  const bodyPoints = [
    new THREE.Vector2(0.05, -2.5),
    new THREE.Vector2(0.62, -1.6),
    new THREE.Vector2(1.18, -0.2),
    new THREE.Vector2(1.02, 1.3),
    new THREE.Vector2(0.58, 2.2),
    new THREE.Vector2(0.08, 2.5),
  ];
  const bodyGeom = new THREE.LatheGeometry(bodyPoints, 12);
  bodyGeom.rotateX(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeom, scaleMat);
  root.add(body);

  // Dorsal spine spikes along back
  for (let i = 0; i < 6; i++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.65, 4), scaleMat);
    spike.position.set(0, 0.92 - Math.abs(i - 2.5) * 0.14, -1.5 + i * 0.65);
    spike.rotation.x = -0.35;
    root.add(spike);
  }

  // Glowing undead ice-fire heart/chest cavity
  const chestCore = new THREE.Mesh(new THREE.SphereGeometry(0.68, 10, 8), blueGlowMat);
  chestCore.position.set(0, -0.32, 0.75);
  chestCore.scale.set(0.82, 0.58, 1.45);
  root.add(chestCore);

  // Curved Sinuous Dragon Neck (TubeGeometry)
  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.2, 2.0),
    new THREE.Vector3(0, 0.75, 2.95),
    new THREE.Vector3(0, 1.05, 4.1),
  ]);
  const neck = new THREE.Mesh(
    new THREE.TubeGeometry(neckCurve, 10, 0.42, 8, false),
    scaleMat
  );
  root.add(neck);

  // Horned Dragon Skull
  const head = new THREE.Group();
  head.position.set(0, 1.08, 4.25);
  root.add(head);

  const cranium = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.8, 6), scaleMat);
  cranium.rotation.x = Math.PI / 2;
  cranium.position.z = 0.55;
  head.add(cranium);

  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.25, 5), scaleMat);
    horn.position.set(side * 0.34, 0.38, -0.35);
    horn.rotation.x = -0.9;
    horn.rotation.z = side * -0.28;
    head.add(horn);

    const eye = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowSprite,
        color: 0x38e8ff,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    eye.scale.set(0.65, 0.45, 1);
    eye.position.set(side * 0.28, 0.14, 0.45);
    head.add(eye);
  }

  // Volumetric Blue Dragonfire Breath Stream!
  const fireBreath = new THREE.Group();
  fireBreath.position.set(0, -0.06, 1.35);
  fireBreath.visible = false;
  head.add(fireBreath);

  const outerFire = new THREE.Mesh(
    new THREE.ConeGeometry(1.75, 17, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  outerFire.rotation.x = -Math.PI / 2;
  outerFire.position.z = 8.5;
  fireBreath.add(outerFire);

  const coreFire = new THREE.Mesh(
    new THREE.ConeGeometry(0.72, 15, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  coreFire.rotation.x = -Math.PI / 2;
  coreFire.position.z = 7.5;
  fireBreath.add(coreFire);

  const fireLight = new THREE.PointLight(0x38e8ff, 0, 48, 1.2);
  fireLight.position.set(0, 0, 5.5);
  fireBreath.add(fireLight);

  // Scalloped Bat-Like Articulated Dragon Wings (ShapeGeometry!)
  function createWing(side: -1 | 1) {
    const inner = new THREE.Group();
    inner.position.set(side * 0.88, 0.3, 0.5);
    root.add(inner);

    const innerShape = new THREE.Shape();
    innerShape.moveTo(0, 0.4);
    innerShape.lineTo(side * 4.5, 0.6);
    innerShape.lineTo(side * 4.2, -2.5);
    innerShape.quadraticCurveTo(side * 2.4, -1.6, side * 1.6, -2.8);
    innerShape.quadraticCurveTo(side * 0.7, -1.7, 0, -2.4);
    innerShape.closePath();

    const innerGeo = new THREE.ShapeGeometry(innerShape);
    innerGeo.rotateX(-Math.PI / 2);
    inner.add(new THREE.Mesh(innerGeo, wingMembraneMat));

    const spar1 = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.11, 4.4, 4, 8),
      scaleMat
    );
    spar1.rotation.z = Math.PI / 2;
    spar1.position.set(side * 2.25, 0.05, 0.5);
    inner.add(spar1);

    const outer = new THREE.Group();
    outer.position.set(side * 4.5, 0, 0.6);
    inner.add(outer);

    const outerShape = new THREE.Shape();
    outerShape.moveTo(0, 0);
    outerShape.lineTo(side * 4.6, -0.5);
    outerShape.lineTo(side * 3.1, -2.6);
    outerShape.quadraticCurveTo(side * 1.7, -1.7, 0, -3.1);
    outerShape.closePath();

    const outerGeo = new THREE.ShapeGeometry(outerShape);
    outerGeo.rotateX(-Math.PI / 2);
    outer.add(new THREE.Mesh(outerGeo, wingMembraneMat));

    const spar2 = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.08, 4.4, 4, 8),
      scaleMat
    );
    spar2.rotation.z = Math.PI / 2;
    spar2.rotation.y = side * 0.12;
    spar2.position.set(side * 2.2, 0.04, -0.25);
    outer.add(spar2);

    return { inner, outer };
  }

  const leftWing = createWing(-1);
  const rightWing = createWing(1);

  // Sinuous Spiked Tail
  const tailSegments: THREE.Group[] = [];
  let parent: THREE.Object3D = root;
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Group();
    seg.position.set(0, 0, i === 0 ? -2.3 : -1.5);
    const radius = 0.52 - i * 0.095;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.max(0.05, radius * 0.72), radius, 1.6, 7),
      scaleMat
    );
    mesh.rotation.x = Math.PI / 2;
    mesh.position.z = -0.8;
    seg.add(mesh);
    parent.add(seg);
    tailSegments.push(seg);
    parent = seg;
  }

  return {
    root,
    leftWingInner: leftWing.inner,
    leftWingOuter: leftWing.outer,
    rightWingInner: rightWing.inner,
    rightWingOuter: rightWing.outer,
    tailSegments,
    fireBreath,
    fireLight,
  };
}

/**
 * Builds the monumental 700-foot Ice Wall on the northern horizon, Castle Black timber lift
 * & warm beacon fires, jagged Frostfang Mountain silhouettes, Moon halo, and Aurora curtains.
 */
export function buildTheWallBackdrop(textures: GotTextures): TheWallBackdropRig {
  const root = new THREE.Group();
  const wallGroup = new THREE.Group();
  root.add(wallGroup);

  const auroraMeshes: THREE.Mesh[] = [];
  const beaconFlames: THREE.Mesh[] = [];

  const wallIceTex = textures.iceMap.clone();
  wallIceTex.needsUpdate = true;
  wallIceTex.wrapS = THREE.RepeatWrapping;
  wallIceTex.wrapT = THREE.RepeatWrapping;
  wallIceTex.repeat.set(10, 2);

  const wallIceNormal = textures.iceNormal.clone();
  wallIceNormal.needsUpdate = true;
  wallIceNormal.wrapS = THREE.RepeatWrapping;
  wallIceNormal.wrapT = THREE.RepeatWrapping;
  wallIceNormal.repeat.set(10, 2);

  const wallMat = new THREE.MeshStandardMaterial({
    map: wallIceTex,
    normalMap: wallIceNormal,
    normalScale: new THREE.Vector2(1.4, 1.4),
    color: 0xb0dffb,
    emissive: 0x0c3452,
    emissiveIntensity: 0.45,
    roughness: 0.24,
    metalness: 0.22,
    envMapIntensity: 1.4,
    fog: false,
  });

  // Colossal 700-foot Ice Wall spanning the northern horizon
  const wallBody = new THREE.Mesh(new THREE.BoxGeometry(260, 36, 12), wallMat);
  wallBody.position.set(0, 16, -138);
  wallGroup.add(wallBody);

  // Massive glacial buttresses & ice ridges along the face
  for (let x = -112; x <= 112; x += 14) {
    const h = 34 + ((Math.abs(x) * 7) % 7);
    const buttress = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 4.1, h, 5),
      wallMat
    );
    buttress.position.set(x, h * 0.44, -131.5);
    wallGroup.add(buttress);
  }

  // Castle Black Timber Switchback Stair & Winch Lift Cage Silhouette on the Wall face!
  const timberMat = new THREE.MeshBasicMaterial({ color: 0x161210, fog: false });
  const liftShaft = new THREE.Mesh(new THREE.BoxGeometry(1.1, 34, 1.1), timberMat);
  liftShaft.position.set(9.5, 16, -130.5);
  wallGroup.add(liftShaft);

  // Glowing warm Castle Black Tunnel Gate straight ahead of the road!
  const gateHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glowSprite,
      color: 0xfb923c,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      fog: false,
    })
  );
  gateHalo.scale.set(14, 10, 1);
  gateHalo.position.set(0, 3.6, -131);
  wallGroup.add(gateHalo);

  // Blazing Night's Watch signal fires along the top battlement of The Wall
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xfb923c, fog: false });
  for (const bx of [-56, -34, -16, -5, 5, 16, 34, 56]) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(1.05, 3.2, 6), flameMat);
    flame.position.set(bx, 35.2, -132);
    wallGroup.add(flame);
    beaconFlames.push(flame);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.glowSprite,
        color: 0xfb923c,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        fog: false,
      })
    );
    glow.scale.set(7, 7, 1);
    glow.position.set(bx, 35.5, -131.5);
    wallGroup.add(glow);
  }

  // Jagged Frostfang Mountain Peaks framing both sides of the sky
  const mountainMat = new THREE.MeshBasicMaterial({
    color: 0x091526,
    fog: false,
  });
  const peakSpecs = [
    { x: -125, w: 54, h: 64, z: -148 },
    { x: -86, w: 42, h: 48, z: -150 },
    { x: -50, w: 34, h: 42, z: -152 },
    { x: 52, w: 36, h: 44, z: -152 },
    { x: 88, w: 46, h: 52, z: -150 },
    { x: 128, w: 58, h: 68, z: -146 },
  ];
  for (const p of peakSpecs) {
    const peak = new THREE.Mesh(
      new THREE.ConeGeometry(p.w * 0.56, p.h, 5),
      mountainMat
    );
    peak.position.set(p.x, p.h * 0.42, p.z);
    root.add(peak);
  }

  // Pale Luminous Northern Moon + Soft Additive Bloom
  const moon = new THREE.Mesh(
    new THREE.CircleGeometry(9.2, 36),
    new THREE.MeshBasicMaterial({ color: 0xeaf6ff, fog: false })
  );
  moon.position.set(-34, 52, -158);
  root.add(moon);

  const moonGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glowSprite,
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      fog: false,
    })
  );
  moonGlow.scale.set(54, 54, 1);
  moonGlow.position.set(-34, 52, -159);
  root.add(moonGlow);

  // Shimmering Aurora Borealis Sky Curtains
  const auroraColors = [0x2dd4bf, 0x38bdf8, 0x6366f1];
  for (let i = 0; i < 3; i++) {
    const ribbon = new THREE.Mesh(
      new THREE.PlaneGeometry(185, 13, 24, 2),
      new THREE.MeshBasicMaterial({
        color: auroraColors[i],
        transparent: true,
        opacity: 0.13 - i * 0.02,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    ribbon.position.set((i - 1) * 26, 48 + i * 5.8, -150 - i * 3);
    ribbon.rotation.z = (i - 1) * 0.07;
    root.add(ribbon);
    auroraMeshes.push(ribbon);
  }

  return { root, wallGroup, auroraMeshes, beaconFlames };
}

/**
 * Builds sculpted snowy mountain canyon cliffs flanking each causeway segment
 * so the player races through a dramatic northern mountain pass!
 */
export function buildCanyonWallsForSegment(
  segIndex: number,
  segmentLen: number,
  totalRoadWidth: number,
  textures: GotTextures
): THREE.Group {
  const group = new THREE.Group();

  const snowMat = new THREE.MeshStandardMaterial({
    map: textures.snowMap,
    normalMap: textures.snowNormal,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: textures.snowRoughness,
    color: 0xd6e8fb,
    roughness: 0.88,
    metalness: 0.06,
    envMapIntensity: 1.15,
  });
  const cliffStoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    normalMap: textures.stoneNormal,
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughnessMap: textures.stoneRoughness,
    color: 0x5c728a,
    roughness: 0.88,
    metalness: 0.14,
  });

  // Expansive snow-textured tundra ground
  const tundra = new THREE.Mesh(
    new THREE.PlaneGeometry(130, segmentLen + 0.1),
    snowMat
  );
  tundra.rotation.x = -Math.PI / 2;
  tundra.position.y = -0.34;
  tundra.receiveShadow = true;
  group.add(tundra);

  // Sculpted snowdrifts & jagged mountain pass cliff walls rising on BOTH sides!
  for (const side of [-1, 1]) {
    const seed = (segIndex * 7 + (side > 0 ? 3 : 1)) % 5;

    // Snow bank slope hugging the outer causeway parapet
    const bank = new THREE.Mesh(
      new THREE.DodecahedronGeometry(3.4, 1),
      snowMat
    );
    bank.position.set(side * (totalRoadWidth * 0.5 + 3.4), -1.4, (seed - 2) * 0.9);
    bank.scale.set(1.6, 0.65, 2.2);
    group.add(bank);

    // Outer craggy northern canyon ridge enclosing the pass!
    const ridgeHeight = 11 + seed * 3.4;
    const ridge = new THREE.Mesh(
      new THREE.ConeGeometry(7.5 + seed * 0.9, ridgeHeight, 5),
      cliffStoneMat
    );
    ridge.position.set(
      side * (totalRoadWidth * 0.5 + 16.5 + seed * 1.4),
      ridgeHeight * 0.36 - 0.5,
      (seed % 2 === 0 ? -1 : 1) * 2.2
    );
    ridge.rotation.y = seed * 0.8;
    group.add(ridge);

    // Snow cap crest on cliff
    const snowCap = new THREE.Mesh(
      new THREE.ConeGeometry(4.2 + seed * 0.4, ridgeHeight * 0.44, 5),
      snowMat
    );
    snowCap.position.set(
      ridge.position.x,
      ridge.position.y + ridgeHeight * 0.28,
      ridge.position.z
    );
    snowCap.rotation.y = ridge.rotation.y;
    group.add(snowCap);
  }

  return group;
}

/**
 * Builds rich repeating Westerosi landmarks flanking the frozen causeway:
 * Crenellated Castle Black braziers, gnarled sacred Weirwood trees (with TubeGeometry branches),
 * First Men runestone circles, ruined stone watchtowers with tattered crow banners, and northern pines.
 */
export function buildSideWildernessPair(
  index: number,
  laneWidth: number,
  textures: GotTextures
): { group: THREE.Group; flames: THREE.Mesh[]; banners: THREE.Mesh[] } {
  const pair = new THREE.Group();
  const flames: THREE.Mesh[] = [];
  const banners: THREE.Mesh[] = [];

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    color: 0x7b8ea3,
    roughness: 0.84,
    metalness: 0.16,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.48,
    metalness: 0.78,
  });
  const snowMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    roughness: 0.92,
  });
  const pineMat = new THREE.MeshStandardMaterial({
    color: 0x102729,
    roughness: 0.9,
  });
  const weirwoodBarkMat = new THREE.MeshStandardMaterial({
    color: 0xe6edf5,
    roughness: 0.78,
  });
  const weirwoodLeafMat = new THREE.MeshStandardMaterial({
    color: 0xa4161a,
    emissive: 0x450a0a,
    emissiveIntensity: 0.42,
    roughness: 0.72,
  });
  const glacialCragMat = new THREE.MeshStandardMaterial({
    map: textures.iceMap,
    color: 0x93c5fd,
    roughness: 0.26,
    metalness: 0.18,
  });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  const flameCoreMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const innerEdge = laneWidth * 1.5 + 1.55;

  for (const side of [-1, 1]) {
    // 1. Crenellated Stone Night's Watch Brazier Pillar + Flame Halo
    const pillarX = side * innerEdge;
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.58, 0.6, 6),
      stoneMat
    );
    base.position.set(pillarX, 0.3, 0);
    pair.add(base);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.44, 2.7, 6),
      stoneMat
    );
    shaft.position.set(pillarX, 1.85, 0);
    pair.add(shaft);

    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.54, 0.4, 0.28, 6),
      stoneMat
    );
    cap.position.set(pillarX, 3.22, 0);
    pair.add(cap);

    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.22, 0.36, 7),
      ironMat
    );
    bowl.position.set(pillarX, 3.52, 0);
    pair.add(bowl);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.92, 6), flameMat);
    flame.position.set(pillarX, 4.12, 0);
    pair.add(flame);
    flames.push(flame);

    const core = new THREE.Mesh(
      new THREE.ConeGeometry(0.15, 0.52, 5),
      flameCoreMat
    );
    core.position.set(pillarX, 3.92, 0);
    pair.add(core);

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.glowSprite,
        color: 0xff8a2b,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    halo.scale.set(2.8, 2.8, 1);
    halo.position.set(pillarX, 4.05, 0);
    pair.add(halo);

    // 2. Outer Westerosi Landmarks (5 distinct rich archetypes!)
    const outerX =
      side * (innerEdge + 4.3 + ((index * 3 + (side > 0 ? 1 : 0)) % 3) * 1.6);
    const propType = (index + (side > 0 ? 2 : 0)) % 5;

    if (propType === 0) {
      // SACRED WEIRWOOD TREE (curving bone-white trunk & gnarled branches + crimson canopy!)
      const trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(outerX, -0.2, -1.2),
        new THREE.Vector3(outerX - side * 0.25, 2.2, -1.0),
        new THREE.Vector3(outerX - side * 0.55, 4.6, -1.3),
      ]);
      pair.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(trunkCurve, 8, 0.42, 7, false),
          weirwoodBarkMat
        )
      );

      for (const bDir of [-1, 1]) {
        const branchCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(outerX - side * 0.35, 3.4, -1.1),
          new THREE.Vector3(outerX + bDir * 1.3, 4.7, -1.1 + bDir * 0.6),
        ]);
        pair.add(
          new THREE.Mesh(
            new THREE.TubeGeometry(branchCurve, 5, 0.18, 6, false),
            weirwoodBarkMat
          )
        );
      }

      const canopySpecs = [
        [outerX - side * 0.55, 5.4, -1.3, 2.3, 1.35, 1.9],
        [outerX + 1.1, 4.8, -0.6, 1.65, 1.1, 1.5],
        [outerX - 1.25, 4.6, -1.7, 1.55, 1.05, 1.45],
      ];
      for (const [cx, cy, cz, sx, sy, sz] of canopySpecs) {
        const leaf = new THREE.Mesh(
          new THREE.DodecahedronGeometry(1, 1),
          weirwoodLeafMat
        );
        leaf.position.set(cx, cy, cz);
        leaf.scale.set(sx, sy, sz);
        pair.add(leaf);
      }
    } else if (propType === 1) {
      // Dense Snow-Laden Northern Pine Grove
      for (let t = 0; t < 2; t++) {
        const tx = outerX + side * t * 2.4;
        const tz = t * 3.1 - 1.6;
        const trunk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.2, 0.34, 2.2, 6),
          new THREE.MeshStandardMaterial({ color: 0x261a14, roughness: 0.95 })
        );
        trunk.position.set(tx, 1.0, tz);
        pair.add(trunk);

        for (let tier = 0; tier < 4; tier++) {
          const r = 2.05 - tier * 0.38;
          const cone = new THREE.Mesh(new THREE.ConeGeometry(r, 2.4, 7), pineMat);
          cone.position.set(tx, 2.5 + tier * 1.32, tz);
          pair.add(cone);

          const snowDust = new THREE.Mesh(
            new THREE.ConeGeometry(r * 0.78, 0.72, 7),
            snowMat
          );
          snowDust.position.set(tx, 3.35 + tier * 1.32, tz);
          pair.add(snowDust);
        }
      }
    } else if (propType === 2) {
      // Ruined Night's Watch Stone Watchtower + Fluttering Black Crow Banner!
      const towerX = outerX + side * 1.6;
      const tower = new THREE.Mesh(
        new THREE.CylinderGeometry(1.65, 2.05, 10.5, 8),
        stoneMat
      );
      tower.position.set(towerX, 4.9, -0.8);
      pair.add(tower);

      // Battlement merlons around top rim
      for (let m = 0; m < 6; m++) {
        const ang = (m / 6) * Math.PI * 2;
        const merlon = new THREE.Mesh(
          new THREE.BoxGeometry(0.62, 0.85, 0.55),
          stoneMat
        );
        merlon.position.set(
          towerX + Math.cos(ang) * 1.55,
          10.4,
          -0.8 + Math.sin(ang) * 1.55
        );
        merlon.rotation.y = -ang;
        pair.add(merlon);
      }

      // Tattered Night's Watch banner hanging from tower
      const bannerShape = new THREE.Shape();
      bannerShape.moveTo(-0.55, 0);
      bannerShape.lineTo(0.55, 0);
      bannerShape.lineTo(0.48, -3.4);
      bannerShape.lineTo(0, -2.75);
      bannerShape.lineTo(-0.48, -3.55);
      bannerShape.closePath();

      const banner = new THREE.Mesh(
        new THREE.ShapeGeometry(bannerShape),
        new THREE.MeshStandardMaterial({
          color: 0x090b10,
          roughness: 0.94,
          side: THREE.DoubleSide,
        })
      );
      banner.position.set(towerX - side * 1.75, 8.6, -0.8);
      banner.rotation.y = Math.PI / 2;
      pair.add(banner);
      banners.push(banner);
    } else if (propType === 3) {
      // First Men Ancient Standing Runestones dusted with snow
      for (let r = 0; r < 3; r++) {
        const rx = outerX + (r - 1) * 1.8;
        const rz = -1.2 + (r % 2) * 1.6;
        const rh = 3.8 + (r === 1 ? 2.2 : 0.6);
        const stone = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.58, rh, 5),
          stoneMat
        );
        stone.position.set(rx, rh * 0.45, rz);
        stone.rotation.z = (r - 1) * 0.14;
        pair.add(stone);
      }
    } else {
      // Towering Glacial Ice Spire Cluster
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(2.3, 9.6, 5),
        glacialCragMat
      );
      spire.position.set(outerX + side * 0.7, 4.3, -0.6);
      spire.rotation.z = side * -0.16;
      pair.add(spire);

      const subSpire = new THREE.Mesh(
        new THREE.ConeGeometry(1.3, 5.2, 5),
        glacialCragMat
      );
      subSpire.position.set(outerX - side * 0.9, 2.2, 0.8);
      subSpire.rotation.z = side * 0.22;
      pair.add(subSpire);
    }
  }

  return { group: pair, flames, banners };
}

/**
 * Builds sculpted, high-readability Game of Thrones obstacles preserving exact hitboxes:
 * - 'low'  (JUMP): Flaming Dragonglass & Timber Barricade + emerald UP chevrons
 * - 'high' (DUCK): Weathered Stone Watch-Arch crackling with Blue Viserion Frost Beam + cyan DOWN chevrons
 * - 'tall' (DODGE): Jagged Glacial Ice Spire Cluster with glowing fiery warning crest
 */
export function buildGotObstacle(
  kind: ObstacleKind,
  lanes: number[],
  laneWidth: number,
  materials: {
    fireBarMat: THREE.MeshStandardMaterial;
    frostBeamMat: THREE.MeshStandardMaterial;
    glacialTallMat: THREE.MeshStandardMaterial;
    darkStoneMat: THREE.MeshStandardMaterial;
    chevronGeom: THREE.ConeGeometry;
    jumpCueMat: THREE.MeshBasicMaterial;
    duckCueMat: THREE.MeshBasicMaterial;
    glacialMonolithGlb?: THREE.Group | null;
  }
): { mesh: THREE.Group; cueMeshes: THREE.Mesh[] } {
  const group = new THREE.Group();
  const cueMeshes: THREE.Mesh[] = [];
  const minLane = Math.min(...lanes);
  const maxLane = Math.max(...lanes);
  const centerX = ((minLane + maxLane) / 2) * laneWidth;
  const spanWidth = (maxLane - minLane + 1) * laneWidth - 0.35;

  if (kind === 'low') {
    // FLAMING DRAGONGLASS & CHARRED TIMBER CHEVAL-DE-FRISE — JUMP OVER!
    const timberLog = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.2, spanWidth, 8),
      materials.darkStoneMat
    );
    timberLog.rotation.z = Math.PI / 2;
    timberLog.position.set(centerX, 0.76, 0);
    group.add(timberLog);

    const fireEmberCore = new THREE.Mesh(
      new THREE.BoxGeometry(spanWidth - 0.14, 0.2, 0.32),
      materials.fireBarMat
    );
    fireEmberCore.position.set(centerX, 0.98, 0);
    group.add(fireEmberCore);

    // Jagged glowing dragonglass & fire spikes along top
    const spikeCount = Math.max(4, Math.floor(spanWidth / 0.75));
    for (let i = 0; i < spikeCount; i++) {
      const sx =
        centerX -
        spanWidth * 0.43 +
        (i / Math.max(1, spikeCount - 1)) * (spanWidth * 0.86);
      const spike = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 0.46, 5),
        materials.fireBarMat
      );
      spike.position.set(sx, 1.18, 0);
      group.add(spike);
    }

    // Crossed timber support legs at both ends
    for (const side of [-1, 1]) {
      const px = centerX + side * (spanWidth * 0.5 - 0.08);
      for (const tilt of [-0.32, 0.32]) {
        const leg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.09, 0.11, 1.2, 6),
          materials.darkStoneMat
        );
        leg.position.set(px, 0.54, 0);
        leg.rotation.x = tilt;
        group.add(leg);
      }
    }

    for (const l of lanes) {
      const cue = new THREE.Mesh(materials.chevronGeom, materials.jumpCueMat);
      cue.position.set(l * laneWidth, 1.52, 0.28);
      group.add(cue);
      cueMeshes.push(cue);
    }
  } else if (kind === 'high') {
    // WEATHERED STONE WATCH-GATE ARCH & VISERION FROST BEAM — DUCK / SLIDE UNDER!
    const lintel = new THREE.Mesh(
      new THREE.BoxGeometry(spanWidth + 0.26, 0.64, 0.66),
      materials.darkStoneMat
    );
    lintel.position.set(centerX, 2.28, 0);
    group.add(lintel);

    const frostBeam = new THREE.Mesh(
      new THREE.BoxGeometry(spanWidth + 0.14, 0.56, 0.52),
      materials.frostBeamMat
    );
    frostBeam.position.set(centerX, 1.66, 0);
    group.add(frostBeam);

    // Jagged hanging dragon-frost icicle fangs
    const icicleCount = Math.max(5, Math.floor(spanWidth / 0.65));
    for (let i = 0; i < icicleCount; i++) {
      const ix =
        centerX -
        spanWidth * 0.44 +
        (i / Math.max(1, icicleCount - 1)) * (spanWidth * 0.88);
      const icicle = new THREE.Mesh(
        new THREE.ConeGeometry(0.11, 0.36, 4),
        materials.frostBeamMat
      );
      icicle.rotation.x = Math.PI;
      icicle.position.set(ix, 1.28, 0.12);
      group.add(icicle);
    }

    // Carved stone arch side pillars
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.3, 2.75, 6),
        materials.darkStoneMat
      );
      pillar.position.set(centerX + side * (spanWidth * 0.5 + 0.08), 1.36, 0);
      group.add(pillar);
    }

    for (const l of lanes) {
      const cue = new THREE.Mesh(materials.chevronGeom, materials.duckCueMat);
      cue.rotation.z = Math.PI;
      cue.position.set(l * laneWidth, 1.9, 0.4);
      group.add(cue);
      cueMeshes.push(cue);
    }
  } else {
    // JAGGED GLACIAL ICE MONOLITH CLUSTER — DODGE LEFT OR RIGHT!
    if (materials.glacialMonolithGlb) {
      const glb = materials.glacialMonolithGlb.clone(true);
      const scaleX = Math.max(0.92, (spanWidth - 0.15) / 2.25);
      glb.scale.set(scaleX, 1.04, 1.05);
      glb.position.set(centerX, 0, 0);
      group.add(glb);
    } else {
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(
          (spanWidth - 0.35) * 0.44,
          (spanWidth - 0.1) * 0.54,
          2.95,
          6
        ),
        materials.glacialTallMat
      );
      core.position.set(centerX, 1.48, 0);
      core.scale.set(1, 1, 1.15);
      group.add(core);

      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(spanWidth * 0.42, 1.45, 5),
        materials.glacialTallMat
      );
      crown.position.set(centerX, 3.6, 0);
      group.add(crown);

      for (const side of [-1, 1]) {
        const shard = new THREE.Mesh(
          new THREE.ConeGeometry(0.45, 2.2, 5),
          materials.glacialTallMat
        );
        shard.position.set(centerX + side * (spanWidth * 0.34), 1.15, 0.25);
        shard.rotation.z = side * -0.24;
        group.add(shard);
      }
    }

    // High-contrast molten ember rune crest on front face so blocked lane pops instantly
    const frontWarning = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.58, 0),
      materials.fireBarMat
    );
    frontWarning.scale.set(0.95, 1.85, 0.28);
    frontWarning.position.set(centerX, 1.5, 1.18);
    group.add(frontWarning);
    cueMeshes.push(frontWarning);
  }

  return { mesh: group, cueMeshes };
}

/**
 * Helper to move a named child out of a loaded Blender GLB scene into a target pivot group
 * while resetting its local position so it rotates cleanly around the pivot origin.
 */
function attachGlbPartToPivot(
  glbRoot: THREE.Group,
  partName: string,
  pivotGroup: THREE.Group,
  preserveChildren: THREE.Object3D[] = []
): boolean {
  const part = glbRoot.getObjectByName(partName);
  if (!part) return false;
  // Remove old procedural meshes except preserved dynamic attachments (e.g. cloak, torchFlame)
  const keepSet = new Set(preserveChildren);
  for (const child of [...pivotGroup.children]) {
    if (!keepSet.has(child)) {
      pivotGroup.remove(child);
    }
  }
  part.position.set(0, 0, 0);
  pivotGroup.add(part);
  return true;
}

/**
 * Upgrades Jon Snow's rig with the high-detail Blender 5.2.2 sculpted GLB!
 * Preserves live vertex-wave Night's Watch Cloak + flickering Dragonglass Torch flame/light.
 */
export function upgradeJonSnowWithGlb(jon: JonSnowRig, glbRoot: THREE.Group): void {
  const clone = glbRoot.clone(true);
  attachGlbPartToPivot(clone, 'Torso', jon.torsoGroup, [jon.cloakCloth.mesh]);
  attachGlbPartToPivot(clone, 'Head', jon.headGroup);
  // Keep torchFlame parented cleanly on Arm_L right over the sculpted wrought-iron torch basket!
  const torchFlame = jon.torchFlame;
  attachGlbPartToPivot(clone, 'Arm_L', jon.leftArmPivot);
  torchFlame.position.set(-0.02, -0.26, -0.45);
  jon.leftArmPivot.add(torchFlame);
  attachGlbPartToPivot(clone, 'Arm_R', jon.rightArmPivot);
  attachGlbPartToPivot(clone, 'Leg_L', jon.leftLegPivot);
  attachGlbPartToPivot(clone, 'Leg_R', jon.rightLegPivot);
}

/**
 * Upgrades Ghost the Albino Direwolf with the sculpted Blender Metaball GLB!
 * Gives realistic anatomical wolf musculature, fur ruff, snout, crimson eyes, and articulated legs.
 */
export function upgradeGhostWithGlb(
  ghost: GhostDirewolfRig,
  glbRoot: THREE.Group
): void {
  const clone = glbRoot.clone(true);
  // Clear old procedural body meshes while keeping pivot groups
  const keep = new Set<THREE.Object3D>([
    ghost.frontLeftLeg,
    ghost.frontRightLeg,
    ghost.backLeftLeg,
    ghost.backRightLeg,
    ghost.tail,
    ghost.head,
  ]);
  for (const child of [...ghost.body.children]) {
    if (!keep.has(child)) {
      ghost.body.remove(child);
    }
  }
  ghost.head.clear();

  const bodyPart = clone.getObjectByName('Body');
  if (bodyPart) {
    bodyPart.position.set(0, 0.65, 0);
    ghost.body.add(bodyPart);
  }

  // Reposition exact joint pivots to match Blender GLB anatomy
  ghost.frontLeftLeg.position.set(-0.17, 0.64, -0.32);
  ghost.frontRightLeg.position.set(0.17, 0.64, -0.32);
  ghost.backLeftLeg.position.set(-0.17, 0.64, 0.38);
  ghost.backRightLeg.position.set(0.17, 0.64, 0.38);
  ghost.tail.position.set(0, 0.74, 0.48);

  attachGlbPartToPivot(clone, 'Leg_FL', ghost.frontLeftLeg);
  attachGlbPartToPivot(clone, 'Leg_FR', ghost.frontRightLeg);
  attachGlbPartToPivot(clone, 'Leg_BL', ghost.backLeftLeg);
  attachGlbPartToPivot(clone, 'Leg_BR', ghost.backRightLeg);
  attachGlbPartToPivot(clone, 'Tail', ghost.tail);

  // Scale Ghost slightly larger like a true Northern Direwolf!
  ghost.root.scale.setScalar(1.22);
}

/**
 * Upgrades the Night King with the sculpted Blender GLB (7-horn crown, ribbed frost armor, Ice Spear).
 */
export function upgradeNightKingWithGlb(
  army: ArmyOfTheDeadRig,
  glbRoot: THREE.Group
): void {
  const clone = glbRoot.clone(true);
  const keep = new Set<THREE.Object3D>([
    army.nkLeftArm,
    army.nkRightArm,
    army.nkLeftLeg,
    army.nkRightLeg,
    army.nkCapeCloth.mesh,
    army.nkGlowLight,
  ]);
  for (const child of [...army.nightKing.children]) {
    if (!keep.has(child)) {
      army.nightKing.remove(child);
    }
  }

  const torsoPart = clone.getObjectByName('Torso');
  if (torsoPart) {
    torsoPart.position.set(0, 1.25, 0);
    army.nightKing.add(torsoPart);
  }

  army.nkLeftArm.position.set(-0.44, 1.54, 0);
  army.nkRightArm.position.set(0.44, 1.54, 0);
  army.nkLeftLeg.position.set(-0.18, 0.82, 0);
  army.nkRightLeg.position.set(0.18, 0.82, 0);

  attachGlbPartToPivot(clone, 'Arm_L', army.nkLeftArm);
  attachGlbPartToPivot(clone, 'Arm_R', army.nkRightArm);
  attachGlbPartToPivot(clone, 'Leg_L', army.nkLeftLeg);
  attachGlbPartToPivot(clone, 'Leg_R', army.nkRightLeg);
}

/**
 * Upgrades Viserion the Ice Dragon with the sculpted Blender GLB!
 * Aligns head to +Z so Three.js `lookAt()` flies Viserion head-first across the sky.
 */
export function upgradeViserionWithGlb(
  viserion: ViserionRig,
  glbRoot: THREE.Group
): void {
  const clone = glbRoot.clone(true);
  const fireBreath = viserion.fireBreath;

  // Clear old procedural dragon parts
  viserion.root.clear();
  viserion.tailSegments.length = 0;

  // Rotate wrapper 180 deg around Y so Blender +Y (glTF -Z) head points +Z for lookAt()!
  const wrapper = new THREE.Group();
  wrapper.rotation.y = Math.PI;
  viserion.root.add(wrapper);

  const bodyPart = clone.getObjectByName('Body');
  if (bodyPart) {
    bodyPart.position.set(0, 0, 0);
    wrapper.add(bodyPart);
  }

  // Attach volumetric blue dragonfire right at Viserion's roaring jaws!
  fireBreath.position.set(0, 0.92, -5.65);
  fireBreath.rotation.y = Math.PI;
  wrapper.add(fireBreath);

  // Re-attach inner & outer articulated wings cleanly!
  viserion.leftWingInner.clear();
  viserion.leftWingOuter.clear();
  viserion.rightWingInner.clear();
  viserion.rightWingOuter.clear();

  viserion.leftWingInner.position.set(-0.85, 0.22, -0.75);
  viserion.rightWingInner.position.set(0.85, 0.22, -0.75);
  wrapper.add(viserion.leftWingInner, viserion.rightWingInner);

  const lIn = clone.getObjectByName('Wing_L_Inner');
  if (lIn) {
    lIn.position.set(0, 0, 0);
    viserion.leftWingInner.add(lIn);
  }
  const rIn = clone.getObjectByName('Wing_R_Inner');
  if (rIn) {
    rIn.position.set(0, 0, 0);
    viserion.rightWingInner.add(rIn);
  }

  // Parent outer wings onto inner wing tips so they flex naturally in flight!
  viserion.leftWingOuter.position.set(-3.85, 0.0, -0.3);
  viserion.rightWingOuter.position.set(3.85, 0.0, -0.3);
  viserion.leftWingInner.add(viserion.leftWingOuter);
  viserion.rightWingInner.add(viserion.rightWingOuter);

  const lOut = clone.getObjectByName('Wing_L_Outer');
  if (lOut) {
    lOut.position.set(0, 0, 0);
    viserion.leftWingOuter.add(lOut);
  }
  const rOut = clone.getObjectByName('Wing_R_Outer');
  if (rOut) {
    rOut.position.set(0, 0, 0);
    viserion.rightWingOuter.add(rOut);
  }
}
