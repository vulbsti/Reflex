import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { GameMode } from '../types';
import {
  cloneGotModel,
  loadAllGotModels,
  type LoadedGotModels,
} from './glbLoader';
import {
  animateClothMesh,
  type ArmyOfTheDeadRig,
  buildArmyOfTheDead,
  buildCanyonWallsForSegment,
  buildGhostDirewolf,
  buildGotObstacle,
  buildJonSnowRig,
  buildSideWildernessPair,
  buildTheWallBackdrop,
  buildViserionDragon,
  type GhostDirewolfRig,
  type GotTextures,
  type JonSnowRig,
  loadGotTextures,
  type TheWallBackdropRig,
  upgradeGhostWithGlb,
  upgradeJonSnowWithGlb,
  upgradeNightKingWithGlb,
  upgradeViserionWithGlb,
  type ViserionRig,
} from './gotAssets';
import type { IntroCameraPose } from './introDirector';

export const LANE_WIDTH = 2.65;

export type ObstacleKind = 'low' | 'high' | 'tall';

export interface ObstacleVisual {
  id: number;
  kind: ObstacleKind;
  lanes: number[]; // e.g. [-1], [0], [-1, 0, 1]
  z: number;
  depth: number;
  cleared?: boolean;
  cueMeshes?: THREE.Mesh[];
  mesh: THREE.Group;
}

export interface CoinVisual {
  id: number;
  lane: number;
  y: number;
  z: number;
  collected: boolean;
  mesh: THREE.Mesh;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

export interface PlayerVisualState {
  x: number;
  leanOffset: number; // immediate subtle visual shift from live shoulders (hitbox stays safe!)
  y: number;
  vx: number;
  vy: number;
  isDucking: boolean;
  isGrounded: boolean;
  speed: number;
  runTime: number;
  invulnTimer: number; // >0 blinks character during post-stumble invulnerability
  distanceM?: number;
  hearts?: number;
  maxHearts?: number;
  mode?: GameMode;
  introPose?: IntroCameraPose | null;
}

/**
 * AAA-style Game of Thrones: Beyond the Wall 3D Three.js renderer.
 * Combines Blender 5.2.2 LTS sculpted GLB models (Jon Snow, Ghost Direwolf, Night King,
 * Viserion, Weirwood trees, snow-laden pines, ruined watchtowers, canyon cliffs, glacial monoliths),
 * Nano Banana PBR textures + Sobel Normal/Roughness maps, 360° Northern Aurora skybox + PMREM reflections,
 * dynamic firelight braziers, live vertex-wave cloak cloth, and UnrealBloom cinematic post-processing.
 */
export class RunnerScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textures: GotTextures;

  private loadedModels: LoadedGotModels | null = null;
  private disposed = false;

  private readonly worldGroup = new THREE.Group();
  private readonly trackSegments: THREE.Group[] = [];
  private readonly canyonContainers: THREE.Group[] = [];
  private readonly sideWilderness: THREE.Group[] = [];
  private readonly brazierFlames: THREE.Mesh[] = [];
  private readonly towerBanners: THREE.Mesh[] = [];
  private readonly roadFireLights: THREE.PointLight[] = [];
  private readonly groundMistSprites: THREE.Sprite[] = [];
  private readonly blizzardSnow: THREE.Points;
  private readonly hearthEmbers: THREE.Points;

  private readonly wallBackdrop: TheWallBackdropRig;
  private readonly jon: JonSnowRig;
  private readonly ghost: GhostDirewolfRig;
  private readonly army: ArmyOfTheDeadRig;
  private readonly viserion: ViserionRig;

  private armyCurrentZ = 5.2;
  private armyCurrentX = 0;

  // Shared geometries & PBR materials for zero-hitch spawning
  private readonly dragonglassGeom = new THREE.OctahedronGeometry(0.42, 0);
  private readonly dragonglassMat = new THREE.MeshStandardMaterial({
    color: 0x1c1917,
    emissive: 0xf97316,
    emissiveIntensity: 1.45,
    metalness: 0.85,
    roughness: 0.14,
  });

  private readonly fireBarMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 1.35,
    roughness: 0.25,
    metalness: 0.25,
  });

  private readonly frostBeamMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.4,
    roughness: 0.14,
    metalness: 0.35,
  });

  private readonly glacialTallMat: THREE.MeshStandardMaterial;
  private readonly darkStoneMat: THREE.MeshStandardMaterial;

  private readonly chevronGeom = new THREE.ConeGeometry(0.28, 0.44, 3);
  private readonly jumpCueMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
  });
  private readonly duckCueMat = new THREE.MeshBasicMaterial({
    color: 0x38e8ff,
  });

  private readonly particleGeom = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  private readonly particles: BurstParticle[] = [];

  private shakeIntensity = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050e1c);
    this.scene.fog = new THREE.FogExp2(0x08162b, 0.0102);

    this.camera = new THREE.PerspectiveCamera(
      60,
      window.innerWidth / window.innerHeight,
      0.1,
      260
    );
    this.camera.position.set(0, 4.25, 7.6);
    this.camera.lookAt(0, 1.35, -18);

    // Cinematic Post-Processing Pipeline (RenderPass -> UnrealBloom -> ACES OutputPass)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.38, // subtle filmic bloom strength
      0.52, // soft glow radius
      0.78  // high threshold so only flames, blue eyes, dragonfire & dragonglass bloom!
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.textures = loadGotTextures();
    this.setupSkyAndEnvironment();

    this.glacialTallMat = new THREE.MeshStandardMaterial({
      map: this.textures.iceMap,
      normalMap: this.textures.iceNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: this.textures.iceRoughness,
      color: 0x93c5fd,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.5,
      roughness: 0.2,
      metalness: 0.24,
      envMapIntensity: 1.5,
    });
    this.darkStoneMat = new THREE.MeshStandardMaterial({
      map: this.textures.stoneMap,
      normalMap: this.textures.stoneNormal,
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughnessMap: this.textures.stoneRoughness,
      color: 0x6b7f96,
      roughness: 0.82,
      metalness: 0.22,
    });

    // Northern Moonlit + Firelight Contrast Lighting
    const hemi = new THREE.HemisphereLight(0xa3d1ff, 0x0d1729, 0.92);
    this.scene.add(hemi);

    const moonlight = new THREE.DirectionalLight(0xdbeafe, 1.65);
    moonlight.position.set(-16, 28, -14);
    moonlight.castShadow = true;
    moonlight.shadow.mapSize.width = 1024;
    moonlight.shadow.mapSize.height = 1024;
    moonlight.shadow.camera.near = 2;
    moonlight.shadow.camera.far = 75;
    moonlight.shadow.camera.left = -16;
    moonlight.shadow.camera.right = 16;
    moonlight.shadow.camera.top = 18;
    moonlight.shadow.camera.bottom = -18;
    moonlight.shadow.bias = -0.0005;
    this.scene.add(moonlight);

    const warmRim = new THREE.DirectionalLight(0xfb923c, 0.42);
    warmRim.position.set(12, 8, 16);
    this.scene.add(warmRim);

    // 2 Recycled dynamic brazier fire lights sweeping pools of warm orange firelight along the road!
    for (let i = 0; i < 2; i++) {
      const fireLight = new THREE.PointLight(0xff7a1a, 6.2, 24, 1.45);
      fireLight.position.set(i === 0 ? -5.6 : 5.6, 4.2, -10 - i * 18);
      this.scene.add(fireLight);
      this.roadFireLights.push(fireLight);
    }

    // Monumental 700-foot Ice Wall + Castle Black Beacons on the northern horizon
    this.wallBackdrop = buildTheWallBackdrop(this.textures);
    this.scene.add(this.wallBackdrop.root);

    // Infinite Frozen Causeway, Canyon Cliffs & Westerosi Landmarks
    this.scene.add(this.worldGroup);
    this.buildFrozenCauseway();
    this.buildSideWilderness();
    this.buildGroundBlizzardMist();

    // Dual Weather System: Swirling Blizzard Snow + Warm Brazier Embers
    this.blizzardSnow = this.buildBlizzardSnow();
    this.scene.add(this.blizzardSnow);
    this.hearthEmbers = this.buildHearthEmbers();
    this.scene.add(this.hearthEmbers);

    // Hero: Jon Snow (instantly visible procedural base -> seamlessly hot-swaps to Blender GLB!)
    this.jon = buildJonSnowRig(this.textures.glowSprite);
    this.scene.add(this.jon.playerGroup);
    this.scene.add(this.jon.shadowBlob);

    // Loyal Companion: Ghost the Albino Direwolf
    this.ghost = buildGhostDirewolf();
    this.ghost.root.position.set(-(LANE_WIDTH * 1.5 + 2.45), 0.02, -2.0);
    this.scene.add(this.ghost.root);

    // Pursuers: The Night King & 6 Wights
    this.army = buildArmyOfTheDead(this.textures.glowSprite);
    this.army.root.position.set(0, 0, this.armyCurrentZ);
    this.scene.add(this.army.root);

    // Sky Threat: Viserion, Undead Ice Dragon
    this.viserion = buildViserionDragon(this.textures.glowSprite);
    this.viserion.root.position.set(-28, 22, -68);
    this.scene.add(this.viserion.root);

    // Async load all 10 high-detail Blender 5.2.2 LTS GLB models & hot-swap seamlessly!
    void this.loadAndApplyBlenderModels();

    window.addEventListener('resize', this.handleResize);
  }

  private setupSkyAndEnvironment(): void {
    const loader = new THREE.TextureLoader();
    loader.load('/textures/northern_sky_pano.jpg', (skyTex) => {
      if (this.disposed) {
        skyTex.dispose();
        return;
      }
      skyTex.mapping = THREE.EquirectangularReflectionMapping;
      skyTex.colorSpace = THREE.SRGBColorSpace;
      this.scene.background = skyTex;
      this.scene.backgroundIntensity = 1.08;

      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      const envRT = pmrem.fromEquirectangular(skyTex);
      this.scene.environment = envRT.texture;
      pmrem.dispose();
    });
  }

  private async loadAndApplyBlenderModels(): Promise<void> {
    const models = await loadAllGotModels();
    if (this.disposed) return;
    this.loadedModels = models;

    // 1. Upgrade Hero & Creature Rigs with Sculpted Blender 5.2.2 GLBs!
    const jonGlb = models.scenes.jon_snow;
    if (jonGlb) upgradeJonSnowWithGlb(this.jon, jonGlb);

    const ghostGlb = models.scenes.ghost_direwolf;
    if (ghostGlb) upgradeGhostWithGlb(this.ghost, ghostGlb);

    const nkGlb = models.scenes.night_king;
    if (nkGlb) upgradeNightKingWithGlb(this.army, nkGlb);

    const viserionGlb = models.scenes.viserion_dragon;
    if (viserionGlb) upgradeViserionWithGlb(this.viserion, viserionGlb);

    // 2. Upgrade Canyon Mountain Cliffs on every road segment with Voronoi-sculpted snowy cliffs!
    const cliffSrc = models.scenes.canyon_cliff;
    if (cliffSrc) {
      const totalRoadWidth = LANE_WIDTH * 3 + 1.25;
      this.canyonContainers.forEach((container, segIndex) => {
        // Keep the snowy tundra floor mesh (index 0), replace the procedural cone cliffs!
        while (container.children.length > 1) {
          container.remove(container.children[container.children.length - 1]);
        }
        for (const side of [-1, 1]) {
          const seed = (segIndex * 7 + (side > 0 ? 3 : 1)) % 5;
          const cliff = cliffSrc.clone(true);
          const s = 0.85 + seed * 0.14;
          cliff.scale.set(s, 0.85 + seed * 0.18, s * 0.95);
          cliff.position.set(
            side * (totalRoadWidth * 0.5 + 15.5 + seed * 1.4),
            -0.6,
            (seed % 2 === 0 ? -1 : 1) * 1.8
          );
          cliff.rotation.y = seed * 1.25 + (side < 0 ? 0.5 : 2.1);
          container.add(cliff);
        }
      });
    }

    // 3. Upgrade Flanking Landmarks with Blender Brazier Pillars, Weirwoods, Pines & Watchtowers!
    this.upgradeRoadsideLandmarksWithGlb(models);
  }

  private upgradeRoadsideLandmarksWithGlb(models: LoadedGotModels): void {
    const brazierSrc = models.scenes.brazier_pillar;
    const weirwoodSrc = models.scenes.weirwood_tree;
    const pineSrc = models.scenes.northern_pine;
    const towerSrc = models.scenes.watchtower_ruin;
    const iceSrc = models.scenes.glacial_monolith;
    if (!brazierSrc && !weirwoodSrc && !pineSrc && !towerSrc) return;

    const innerEdge = LANE_WIDTH * 1.5 + 1.55;
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const flameCoreMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    this.brazierFlames.length = 0;
    this.towerBanners.length = 0;

    this.sideWilderness.forEach((pair, index) => {
      pair.clear();

      for (const side of [-1, 1]) {
        // Forged-iron sculpted Night's Watch Brazier Pillar + animated roaring flame!
        const pillarX = side * innerEdge;
        if (brazierSrc) {
          const bp = brazierSrc.clone(true);
          bp.position.set(pillarX, 0, 0);
          pair.add(bp);
        }

        const flame = new THREE.Mesh(
          new THREE.ConeGeometry(0.32, 0.98, 6),
          flameMat
        );
        flame.position.set(pillarX, 4.18, 0);
        pair.add(flame);
        this.brazierFlames.push(flame);

        const core = new THREE.Mesh(
          new THREE.ConeGeometry(0.16, 0.56, 5),
          flameCoreMat
        );
        core.position.set(pillarX, 3.96, 0);
        pair.add(core);

        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.textures.glowSprite,
            color: 0xff8a2b,
            transparent: true,
            opacity: 0.52,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        halo.scale.set(2.9, 2.9, 1);
        halo.position.set(pillarX, 4.1, 0);
        pair.add(halo);

        // High-detail Blender Westerosi landmarks flanking the pass!
        const outerX =
          side * (innerEdge + 4.4 + ((index * 3 + (side > 0 ? 1 : 0)) % 3) * 1.6);
        const propType = (index + (side > 0 ? 2 : 0)) % 4;

        if (propType === 0 && weirwoodSrc) {
          const tree = weirwoodSrc.clone(true);
          tree.position.set(outerX, -0.1, -1.2);
          tree.rotation.y = index * 1.1 + side;
          tree.scale.setScalar(1.15);
          pair.add(tree);
        } else if (propType === 1 && pineSrc) {
          for (let t = 0; t < 2; t++) {
            const pine = pineSrc.clone(true);
            pine.position.set(outerX + side * t * 2.8, -0.15, t * 3.2 - 1.8);
            pine.rotation.y = (index + t) * 1.7;
            pine.scale.setScalar(1.05 + t * 0.2);
            pair.add(pine);
          }
        } else if (propType === 2 && towerSrc) {
          const tower = towerSrc.clone(true);
          tower.position.set(outerX + side * 1.5, -0.15, -0.8);
          tower.rotation.y = index * 0.9;
          pair.add(tower);

          // Fluttering black Night's Watch crow banner hanging off the watchtower!
          const bannerShape = new THREE.Shape();
          bannerShape.moveTo(-0.55, 0);
          bannerShape.lineTo(0.55, 0);
          bannerShape.lineTo(0.48, -3.5);
          bannerShape.lineTo(0, -2.8);
          bannerShape.lineTo(-0.48, -3.6);
          bannerShape.closePath();

          const banner = new THREE.Mesh(
            new THREE.ShapeGeometry(bannerShape),
            new THREE.MeshStandardMaterial({
              color: 0x090b10,
              roughness: 0.94,
              side: THREE.DoubleSide,
            })
          );
          banner.position.set(outerX + side * 1.5 - side * 1.9, 8.9, -0.8);
          banner.rotation.y = Math.PI / 2;
          pair.add(banner);
          this.towerBanners.push(banner);
        } else if (iceSrc) {
          const crag = iceSrc.clone(true);
          crag.position.set(outerX + side * 0.7, -0.2, -0.6);
          crag.scale.set(2.1, 2.3, 2.1);
          crag.rotation.y = index * 1.3;
          pair.add(crag);
        }
      }
    });
  }

  private handleResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.bloomPass.setSize(window.innerWidth, window.innerHeight);
  };

  private buildFrozenCauseway(): void {
    const segmentLen = 12;
    const segmentCount = 15;
    const totalWidth = LANE_WIDTH * 3 + 1.25;

    const deckMat = new THREE.MeshStandardMaterial({
      map: this.textures.cobbleMap,
      normalMap: this.textures.cobbleNormal,
      normalScale: new THREE.Vector2(1.6, 1.6),
      roughnessMap: this.textures.cobbleRoughness,
      color: 0xc2d4e8,
      roughness: 0.72,
      metalness: 0.2,
      envMapIntensity: 1.35,
    });
    const frostLaneMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.3,
    });
    const parapetMat = new THREE.MeshStandardMaterial({
      map: this.textures.stoneMap,
      normalMap: this.textures.stoneNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: this.textures.stoneRoughness,
      color: 0x6b7f96,
      roughness: 0.85,
      metalness: 0.18,
    });
    const snowTrimMat = new THREE.MeshStandardMaterial({
      map: this.textures.snowMap,
      normalMap: this.textures.snowNormal,
      color: 0xeaf2fc,
      roughness: 0.9,
    });

    const deckGeo = new THREE.BoxGeometry(totalWidth, 0.5, segmentLen - 0.02);
    const lineGeo = new THREE.BoxGeometry(0.08, 0.02, segmentLen);
    const parapetGeo = new THREE.BoxGeometry(0.46, 0.66, segmentLen);
    const snowTrimGeo = new THREE.BoxGeometry(0.5, 0.16, segmentLen);

    for (let i = 0; i < segmentCount; i++) {
      const seg = new THREE.Group();
      seg.position.z = 12 - i * segmentLen;

      const canyon = buildCanyonWallsForSegment(
        i,
        segmentLen,
        totalWidth,
        this.textures
      );
      seg.add(canyon);
      this.canyonContainers.push(canyon);

      const deck = new THREE.Mesh(deckGeo, deckMat);
      deck.position.y = -0.25;
      deck.receiveShadow = true;
      seg.add(deck);

      for (const lx of [-LANE_WIDTH * 0.5, LANE_WIDTH * 0.5]) {
        const line = new THREE.Mesh(lineGeo, frostLaneMat);
        line.position.set(lx, 0.015, 0);
        seg.add(line);
      }

      for (const side of [-1, 1]) {
        const px = side * (totalWidth * 0.5 + 0.16);
        const parapet = new THREE.Mesh(parapetGeo, parapetMat);
        parapet.position.set(px, 0.18, 0);
        parapet.receiveShadow = true;
        seg.add(parapet);

        const snowCap = new THREE.Mesh(snowTrimGeo, snowTrimMat);
        snowCap.position.set(px, 0.54, 0);
        seg.add(snowCap);
      }

      this.worldGroup.add(seg);
      this.trackSegments.push(seg);
    }
  }

  private buildSideWilderness(): void {
    const count = 12;
    const spacing = 15;
    for (let i = 0; i < count; i++) {
      const { group, flames, banners } = buildSideWildernessPair(
        i,
        LANE_WIDTH,
        this.textures
      );
      group.position.z = 10 - i * spacing;
      this.worldGroup.add(group);
      this.sideWilderness.push(group);
      this.brazierFlames.push(...flames);
      this.towerBanners.push(...banners);
    }
  }

  private buildGroundBlizzardMist(): void {
    const mistMat = new THREE.SpriteMaterial({
      map: this.textures.glowSprite,
      color: 0x9ec5e8,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
    });
    for (let i = 0; i < 16; i++) {
      const sprite = new THREE.Sprite(mistMat);
      const side = i % 2 === 0 ? -1 : 1;
      sprite.position.set(
        side * (4.5 + (i % 4) * 2.5),
        1.2 + (i % 3) * 0.6,
        8 - i * 8.5
      );
      sprite.scale.set(14, 5.2, 1);
      this.scene.add(sprite);
      this.groundMistSprites.push(sprite);
    }
  }

  private buildBlizzardSnow(): THREE.Points {
    const count = 520;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 60;
      positions[i * 3 + 1] = Math.random() * 24;
      positions[i * 3 + 2] = 10 - Math.random() * 145;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xeaf6ff,
      size: 0.24,
      transparent: true,
      opacity: 0.72,
    });
    return new THREE.Points(geo, mat);
  }

  private buildHearthEmbers(): THREE.Points {
    const count = 95;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      positions[i * 3] = side * (LANE_WIDTH * 1.5 + 1.2 + Math.random() * 2.4);
      positions[i * 3 + 1] = 1.5 + Math.random() * 8.0;
      positions[i * 3 + 2] = 8 - Math.random() * 120;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfb923c,
      size: 0.22,
      transparent: true,
      opacity: 0.88,
    });
    return new THREE.Points(geo, mat);
  }

  createObstacleMesh(
    kind: ObstacleKind,
    lanes: number[]
  ): { mesh: THREE.Group; cueMeshes: THREE.Mesh[] } {
    const built = buildGotObstacle(kind, lanes, LANE_WIDTH, {
      fireBarMat: this.fireBarMat,
      frostBeamMat: this.frostBeamMat,
      glacialTallMat: this.glacialTallMat,
      darkStoneMat: this.darkStoneMat,
      chevronGeom: this.chevronGeom,
      jumpCueMat: this.jumpCueMat,
      duckCueMat: this.duckCueMat,
      glacialMonolithGlb: cloneGotModel(this.loadedModels, 'glacial_monolith'),
    });
    this.scene.add(built.mesh);
    return built;
  }

  removeObject(obj: THREE.Object3D): void {
    this.scene.remove(obj);
  }

  createCoinMesh(lane: number, y: number, z: number): THREE.Mesh {
    const mesh = new THREE.Mesh(this.dragonglassGeom, this.dragonglassMat);
    mesh.scale.set(0.75, 1.35, 0.56);
    mesh.position.set(lane * LANE_WIDTH, y, z);
    this.scene.add(mesh);
    return mesh;
  }

  spawnBurst(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count = 14
  ): void {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.particleGeom, mat);
      mesh.position.set(x, y, z);
      const angle = Math.random() * Math.PI * 2;
      const spd = 2 + Math.random() * 5.5;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: 1.5 + Math.random() * 4.5,
        vz: (Math.random() - 0.5) * 4,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
      });
    }
  }

  triggerCameraShake(intensity = 0.45): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  update(
    dt: number,
    player: PlayerVisualState,
    coins: CoinVisual[],
    obstacles: ObstacleVisual[] = []
  ): void {
    const t = player.runTime;
    const introPose = player.introPose ?? null;

    // 1. Scroll frozen causeway & canyon cliffs seamlessly
    const scrollDelta = player.speed * dt;
    const segLen = 12;
    const totalTrackLen = segLen * this.trackSegments.length;
    for (const seg of this.trackSegments) {
      seg.position.z += scrollDelta;
      if (seg.position.z > 18) {
        seg.position.z -= totalTrackLen;
      }
    }

    // 2. Scroll flanking Westerosi landmarks
    const propSpacing = 15;
    const totalPropLen = propSpacing * this.sideWilderness.length;
    let nearestAheadZ = -999;
    let secondAheadZ = -999;
    for (const pair of this.sideWilderness) {
      pair.position.z += scrollDelta;
      if (pair.position.z > 16) {
        pair.position.z -= totalPropLen;
      }
      if (pair.position.z <= 4 && pair.position.z > nearestAheadZ) {
        secondAheadZ = nearestAheadZ;
        nearestAheadZ = pair.position.z;
      } else if (pair.position.z <= 4 && pair.position.z > secondAheadZ) {
        secondAheadZ = pair.position.z;
      }
    }

    // Scroll drifting low-lying blizzard ground mist
    for (let i = 0; i < this.groundMistSprites.length; i++) {
      const m = this.groundMistSprites[i];
      m.position.z += scrollDelta * 1.08;
      m.position.x += Math.sin(t * 0.6 + i) * 0.6 * dt;
      if (m.position.z > 12) m.position.z -= 136;
    }

    // Dynamic flickering orange firelight pools attached to nearest brazier pairs!
    if (this.roadFireLights.length >= 2) {
      const flickerA = 5.8 + Math.sin(t * 21) * 1.3;
      const flickerB = 5.8 + Math.cos(t * 19 + 1.4) * 1.3;
      this.roadFireLights[0].position.set(
        -(LANE_WIDTH * 1.5 + 1.55),
        4.35,
        nearestAheadZ > -900 ? nearestAheadZ : -8
      );
      this.roadFireLights[0].intensity = flickerA;
      this.roadFireLights[1].position.set(
        LANE_WIDTH * 1.5 + 1.55,
        4.35,
        secondAheadZ > -900 ? secondAheadZ : -22
      );
      this.roadFireLights[1].intensity = flickerB;
    }

    for (let i = 0; i < this.brazierFlames.length; i++) {
      const f = this.brazierFlames[i];
      const pulse = 0.85 + Math.sin(t * 15 + i * 1.9) * 0.22;
      f.scale.set(1, pulse, 1);
    }
    for (let i = 0; i < this.towerBanners.length; i++) {
      this.towerBanners[i].rotation.z =
        0.12 + Math.sin(t * 6.5 + i * 1.7) * 0.14;
    }
    for (let i = 0; i < this.wallBackdrop.beaconFlames.length; i++) {
      const f = this.wallBackdrop.beaconFlames[i];
      f.scale.y = 0.85 + Math.sin(t * 11 + i * 2.3) * 0.24;
    }

    const wallProgress = Math.min(1, (player.distanceM ?? 0) / 1800);
    this.wallBackdrop.wallGroup.scale.set(1, 1 + wallProgress * 0.22, 1);

    for (let i = 0; i < this.wallBackdrop.auroraMeshes.length; i++) {
      const ribbon = this.wallBackdrop.auroraMeshes[i];
      ribbon.position.x = (i - 1) * 26 + Math.sin(t * 0.28 + i) * 7;
      ribbon.position.y = 48 + i * 5.8 + Math.cos(t * 0.35 + i * 1.4) * 1.6;
    }

    // 3. Swirling blizzard snow + rising brazier embers
    const snowAttr = this.blizzardSnow.geometry.getAttribute(
      'position'
    ) as THREE.BufferAttribute;
    const windSpeed = 2.8 + player.speed * 0.1;
    for (let i = 0; i < snowAttr.count; i++) {
      let x = snowAttr.getX(i) + windSpeed * dt;
      let y = snowAttr.getY(i) - (2.6 + (i % 4) * 0.45) * dt;
      let z = snowAttr.getZ(i) + (scrollDelta * 1.38 + 4.8 * dt);
      if (z > 12) z -= 148;
      if (y < 0.1) y += 24;
      if (x > 30) x -= 60;
      snowAttr.setXYZ(i, x, y, z);
    }
    snowAttr.needsUpdate = true;

    const emberAttr = this.hearthEmbers.geometry.getAttribute(
      'position'
    ) as THREE.BufferAttribute;
    for (let i = 0; i < emberAttr.count; i++) {
      let y = emberAttr.getY(i) + (1.8 + (i % 3) * 0.5) * dt;
      let z = emberAttr.getZ(i) + scrollDelta;
      if (z > 12) z -= 122;
      if (y > 11.5) y = 2.6;
      emberAttr.setY(i, y);
      emberAttr.setZ(i, z);
    }
    emberAttr.needsUpdate = true;

    // 4. Spin Dragonglass shards
    for (const coin of coins) {
      if (!coin.collected) {
        coin.mesh.rotation.y += dt * 3.6;
        coin.mesh.position.y =
          coin.y + Math.sin(t * 4.4 + coin.id) * 0.14;
      }
    }

    // 4b. Strike-window pulse on incoming obstacles
    const strikeNearZ = -Math.max(2.5, player.speed * 0.12);
    const strikeFarZ = -Math.max(8.5, player.speed * 0.44);
    for (const obs of obstacles) {
      if (!obs.cueMeshes || obs.cueMeshes.length === 0) continue;
      const inStrikeZone =
        !obs.cleared && obs.z <= strikeNearZ && obs.z >= strikeFarZ;
      const targetScale = inStrikeZone
        ? 1.28 + Math.sin(t * 28) * 0.16
        : 1.0;
      for (const cue of obs.cueMeshes) {
        cue.scale.setScalar(
          cue.scale.x + (targetScale - cue.scale.x) * Math.min(1, dt * 18)
        );
      }
    }

    // 5. Animate Jon Snow
    const renderX = player.x + player.leanOffset;
    this.jon.playerGroup.position.set(renderX, player.y, 0);

    if (player.invulnTimer > 0) {
      this.jon.playerGroup.visible = Math.floor(player.invulnTimer * 18) % 2 === 0;
    } else {
      this.jon.playerGroup.visible = true;
    }

    const targetRoll = THREE.MathUtils.clamp(
      -player.vx * 0.045 - player.leanOffset * 0.32,
      -0.38,
      0.38
    );
    this.jon.bodyRig.rotation.z +=
      (targetRoll - this.jon.bodyRig.rotation.z) * Math.min(1, dt * 16);

    const targetScaleY = player.isDucking ? 0.5 : 1.0;
    const targetPitch = player.isDucking
      ? -0.46
      : !player.isGrounded
        ? THREE.MathUtils.clamp(player.vy * 0.025, -0.25, 0.3)
        : 0.11;

    this.jon.bodyRig.scale.y +=
      (targetScaleY - this.jon.bodyRig.scale.y) * Math.min(1, dt * 20);
    this.jon.bodyRig.rotation.x +=
      (targetPitch - this.jon.bodyRig.rotation.x) * Math.min(1, dt * 18);

    const effectiveSpeed = introPose ? introPose.jonReadyPose * 18 : player.speed;
    const strideFreq = 10 + effectiveSpeed * 0.28;
    const phase = t * strideFreq;

    if (introPose && introPose.jonReadyPose < 0.35) {
      this.jon.leftLegPivot.rotation.x = -0.18;
      this.jon.rightLegPivot.rotation.x = 0.22;
      this.jon.leftArmPivot.rotation.x = -0.35;
      this.jon.rightArmPivot.rotation.x = 0.15;
      this.jon.bodyRig.position.y = 0;
    } else if (player.isGrounded && !player.isDucking) {
      const swing = Math.sin(phase) * 0.85;
      this.jon.leftLegPivot.rotation.x = swing;
      this.jon.rightLegPivot.rotation.x = -swing;
      this.jon.leftArmPivot.rotation.x = -0.35 - swing * 0.42;
      this.jon.rightArmPivot.rotation.x = swing * 0.85;
      this.jon.bodyRig.position.y = Math.abs(Math.cos(phase)) * 0.085;
    } else if (!player.isGrounded) {
      this.jon.leftLegPivot.rotation.x = -0.68;
      this.jon.rightLegPivot.rotation.x = 0.48;
      this.jon.leftArmPivot.rotation.x = -0.95;
      this.jon.rightArmPivot.rotation.x = -0.75;
      this.jon.bodyRig.position.y = 0;
    } else {
      this.jon.leftLegPivot.rotation.x = -0.52;
      this.jon.rightLegPivot.rotation.x = 0.38;
      this.jon.leftArmPivot.rotation.x = 0.42;
      this.jon.rightArmPivot.rotation.x = 0.58;
      this.jon.bodyRig.position.y = 0;
    }

    animateClothMesh(
      this.jon.cloakCloth,
      t,
      effectiveSpeed,
      player.vx,
      !player.isGrounded ? 1.0 : 0.0
    );

    const flameFlicker =
      0.86 + Math.sin(t * 25) * 0.17 + Math.cos(t * 39) * 0.08;
    this.jon.torchFlame.scale.set(1, flameFlicker, 1);
    this.jon.torchLight.intensity = 5.0 + flameFlicker * 1.5;

    this.jon.headGroup.rotation.y = THREE.MathUtils.clamp(
      player.vx * 0.03,
      -0.25,
      0.25
    );
    this.jon.torsoGroup.rotation.y = this.jon.headGroup.rotation.y * 0.5;

    this.jon.shadowBlob.position.x = renderX;
    const shadowScale = Math.max(0.35, 1 - player.y * 0.22);
    this.jon.shadowBlob.scale.set(shadowScale, shadowScale, 1);

    // 5b. Animate Ghost the Realistic Blender Direwolf!
    this.updateGhostDirewolf(t, effectiveSpeed);

    // 6. Animate the Night King & 6 Wights
    this.updateArmyOfTheDead(dt, t, player, introPose);

    // 7. Animate Viserion, the Undead Ice Dragon
    this.updateViserion(t, introPose);

    // 8. Update burst particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 14 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const remain = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(remain);
    }

    // 9. Camera Update
    if (introPose) {
      this.camera.position.set(introPose.posX, introPose.posY, introPose.posZ);
      if (Math.abs(this.camera.fov - introPose.fov) > 0.05) {
        this.camera.fov = introPose.fov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.lookAt(introPose.lookX, introPose.lookY, introPose.lookZ);
    } else {
      const targetCamX = player.x * 0.36;
      const targetCamY = 4.25 + player.y * 0.24 - (player.isDucking ? 0.35 : 0);
      this.camera.position.x +=
        (targetCamX - this.camera.position.x) * Math.min(1, dt * 8);
      this.camera.position.y +=
        (targetCamY - this.camera.position.y) * Math.min(1, dt * 8);
      this.camera.position.z +=
        (7.6 - this.camera.position.z) * Math.min(1, dt * 8);

      if (this.shakeIntensity > 0.005) {
        this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
        this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
        this.shakeIntensity *= Math.pow(0.02, dt);
      } else {
        this.shakeIntensity = 0;
      }

      const targetFov =
        60 + Math.min(14, Math.max(0, (player.speed - 20) * 0.45));
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 4);
        this.camera.updateProjectionMatrix();
      }

      this.camera.lookAt(player.x * 0.22, 1.35, -18);
    }

    // Render with ACES + UnrealBloom cinematic post-processing!
    this.composer.render();
  }

  private updateGhostDirewolf(t: number, speed: number): void {
    const gallop = t * (9.2 + speed * 0.26);
    const frontSwing = Math.sin(gallop) * 0.72;
    const backSwing = Math.sin(gallop + Math.PI * 0.78) * 0.72;

    this.ghost.frontLeftLeg.rotation.x = frontSwing;
    this.ghost.frontRightLeg.rotation.x = frontSwing * 0.88 + 0.14;
    this.ghost.backLeftLeg.rotation.x = backSwing;
    this.ghost.backRightLeg.rotation.x = backSwing * 0.88 - 0.14;

    this.ghost.body.position.y = Math.abs(Math.sin(gallop)) * 0.22;
    this.ghost.body.rotation.x = Math.cos(gallop) * 0.1;
    this.ghost.tail.rotation.y = Math.sin(t * 7.5) * 0.22;
    this.ghost.tail.rotation.x = Math.sin(gallop) * 0.15;
    this.ghost.root.position.z = -2.2 + Math.sin(t * 0.85) * 1.15;
  }

  private updateArmyOfTheDead(
    dt: number,
    t: number,
    player: PlayerVisualState,
    introPose: IntroCameraPose | null
  ): void {
    const hearts = player.hearts ?? 3;
    const mode = player.mode ?? 'playing';

    let targetZ = 5.2;
    if (introPose) {
      targetZ = 5.4;
    } else if (mode === 'gameover') {
      targetZ = 1.65;
    } else if (mode === 'menu' || mode === 'calibrating') {
      targetZ = 5.4;
    } else {
      targetZ = hearts >= 3 ? 5.1 : hearts === 2 ? 3.2 : 2.1;
    }

    this.armyCurrentZ += (targetZ - this.armyCurrentZ) * Math.min(1, dt * 3.2);
    this.armyCurrentX +=
      (player.x * 0.55 - this.armyCurrentX) * Math.min(1, dt * 2.8);
    this.army.root.position.set(this.armyCurrentX, 0, this.armyCurrentZ);

    const eyeBoost = introPose ? introPose.wightEyesGlow : 1.0;
    const blueCol = new THREE.Color(0x0b2538).lerp(
      new THREE.Color(0x38e8ff),
      eyeBoost
    );
    this.army.eyeMaterial.color.copy(blueCol);
    this.army.eyeSpriteMat.opacity = 0.2 + eyeBoost * 0.8;
    this.army.nkGlowLight.intensity = 2.4 + eyeBoost * 4.0;

    animateClothMesh(this.army.nkCapeCloth, t + 1.3, player.speed * 0.85, 0, 0);

    if (introPose) {
      const raise = introPose.nightKingRaise;
      this.army.nkLeftArm.rotation.z = -raise * 1.45;
      this.army.nkRightArm.rotation.z = raise * 1.45;
      this.army.nkLeftArm.rotation.x = -raise * 0.45;
      this.army.nkRightArm.rotation.x = -raise * 0.45;
      this.army.nkLeftLeg.rotation.x = 0;
      this.army.nkRightLeg.rotation.x = 0;
    } else {
      const stride = Math.sin(t * 7.8) * 0.55;
      this.army.nkLeftLeg.rotation.x = stride;
      this.army.nkRightLeg.rotation.x = -stride;
      this.army.nkLeftArm.rotation.z = -0.18;
      this.army.nkRightArm.rotation.z = 0.22;
      this.army.nkLeftArm.rotation.x = -stride * 0.5;
      this.army.nkRightArm.rotation.x = -0.58 + stride * 0.25;
    }

    for (const w of this.army.wights) {
      const wPhase = t * 11.5 + w.phaseOffset;
      const runSwing =
        introPose && introPose.beat.phase !== 'handoff'
          ? 0
          : Math.sin(wPhase) * 0.8;
      w.leftLeg.rotation.x = runSwing;
      w.rightLeg.rotation.x = -runSwing;
      w.leftArm.rotation.x = -1.15 + Math.sin(wPhase + 1) * 0.35;
      w.rightArm.rotation.x = -1.15 - Math.sin(wPhase + 1) * 0.35;
      w.group.position.y = Math.abs(Math.cos(wPhase)) * (introPose ? 0.02 : 0.11);
    }
  }

  private updateViserion(t: number, introPose: IntroCameraPose | null): void {
    const flapSpeed =
      introPose && introPose.beat.phase === 'viserion' ? 5.6 : 3.5;
    const flap = Math.sin(t * flapSpeed);
    const outerFlap = Math.sin(t * flapSpeed - 0.85);

    this.viserion.leftWingInner.rotation.z = flap * 0.48;
    this.viserion.rightWingInner.rotation.z = -flap * 0.48;
    this.viserion.leftWingOuter.rotation.z = outerFlap * 0.38;
    this.viserion.rightWingOuter.rotation.z = -outerFlap * 0.38;

    this.viserion.tailSegments.forEach((seg, idx) => {
      seg.rotation.y = Math.sin(t * 4.5 - idx * 0.7) * 0.24;
      seg.rotation.x = Math.cos(t * 3.8 - idx * 0.6) * 0.1;
    });

    if (introPose && introPose.beat.phase === 'viserion') {
      const p = introPose.viserionPass;
      const vx = -34 + p * 68;
      const vy = 15.5 - Math.sin(p * Math.PI) * 5.2;
      const vz = -52 + Math.sin(p * Math.PI) * 20;
      this.viserion.root.position.set(vx, vy, vz);
      this.viserion.root.rotation.set(0.18, Math.PI * 0.42, -0.22);
      this.viserion.root.scale.setScalar(1.38);

      this.viserion.fireBreath.visible = introPose.viserionFire;
      this.viserion.fireLight.intensity = introPose.viserionFire
        ? 15 + Math.sin(t * 35) * 4
        : 0;
    } else {
      const orbit = t * 0.24;
      const vx = Math.sin(orbit) * 44;
      const vy = 20.5 + Math.sin(orbit * 2) * 4.2;
      const vz = -68 + Math.cos(orbit) * 18;
      const nextX = Math.sin(orbit + 0.05) * 44;
      const nextZ = -68 + Math.cos(orbit + 0.05) * 18;

      this.viserion.root.position.set(vx, vy, vz);
      this.viserion.root.lookAt(nextX, vy - 0.5, nextZ);
      this.viserion.root.scale.setScalar(1.22);

      const breathCycle = t % 13;
      const breathing = breathCycle > 9.5 && breathCycle < 11.8;
      this.viserion.fireBreath.visible = breathing;
      this.viserion.fireLight.intensity = breathing
        ? 13 + Math.sin(t * 32) * 3
        : 0;
    }
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener('resize', this.handleResize);
    this.composer.dispose();
    this.renderer.dispose();
  }
}
