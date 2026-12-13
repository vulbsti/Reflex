import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type GotModelId =
  | 'ghost_direwolf'
  | 'jon_snow'
  | 'viserion_dragon'
  | 'night_king'
  | 'weirwood_tree'
  | 'northern_pine'
  | 'canyon_cliff'
  | 'glacial_monolith'
  | 'watchtower_ruin'
  | 'brazier_pillar';

const MODEL_URLS: Record<GotModelId, string> = {
  ghost_direwolf: '/models/ghost_direwolf.glb',
  jon_snow: '/models/jon_snow.glb',
  viserion_dragon: '/models/viserion_dragon.glb',
  night_king: '/models/night_king.glb',
  weirwood_tree: '/models/weirwood_tree.glb',
  northern_pine: '/models/northern_pine.glb',
  canyon_cliff: '/models/canyon_cliff.glb',
  glacial_monolith: '/models/glacial_monolith.glb',
  watchtower_ruin: '/models/watchtower_ruin.glb',
  brazier_pillar: '/models/brazier_pillar.glb',
};

export interface LoadedGotModels {
  scenes: Partial<Record<GotModelId, THREE.Group>>;
}

/**
 * Loads all Blender 5.2.2 LTS sculpted GLB 2.0 assets in parallel and configures
 * shadow casting/receiving & realistic PBR environment reflection intensity.
 */
export async function loadAllGotModels(): Promise<LoadedGotModels> {
  const loader = new GLTFLoader();
  const entries = Object.entries(MODEL_URLS) as [GotModelId, string][];
  const scenes: Partial<Record<GotModelId, THREE.Group>> = {};

  await Promise.all(
    entries.map(async ([id, url]) => {
      try {
        const gltf = await loader.loadAsync(url);
        const root = gltf.scene;
        root.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.castShadow =
              id === 'jon_snow' ||
              id === 'ghost_direwolf' ||
              id === 'night_king' ||
              id === 'glacial_monolith';
            child.receiveShadow = true;
            const mats = Array.isArray(child.material)
              ? child.material
              : [child.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.envMapIntensity = 1.25;
                m.needsUpdate = true;
              }
            }
          }
        });
        scenes[id] = root;
      } catch (err) {
        console.warn(`[GotModels] Failed to load ${id} from ${url}:`, err);
      }
    })
  );

  return { scenes };
}

/**
 * Helper to clone a loaded GLB scene cleanly for instanced roadside props/obstacles.
 */
export function cloneGotModel(
  models: LoadedGotModels | null,
  id: GotModelId
): THREE.Group | null {
  const src = models?.scenes[id];
  if (!src) return null;
  return src.clone(true);
}
