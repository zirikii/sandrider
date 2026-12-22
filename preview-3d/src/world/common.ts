import * as THREE from 'three';

/** Visible sun; must match SUN_DIR in tools/generate_textures.py. */
export const SUN_DIR = new THREE.Vector3(0.6, 0.17, -0.78).normalize();
/** Key light sits higher and further round than the visible sun so faces toward the camera still read. */
export const KEY_DIR = new THREE.Vector3(0.62, 0.52, -0.46).normalize();
export const SUN_COLOR = new THREE.Color(1.0, 0.66, 0.38);
export const FOG_COLOR = new THREE.Color(0.43, 0.19, 0.085);
export const TEAL = new THREE.Color(0.1, 0.85, 0.78);

/** The trench the body travels in: sand is cut away between these two planes. */
export const TRENCH_FRONT = 3.2;
export const TRENCH_BACK = -3.4;

/** Uniform objects shared by every patched material. */
export const shared = {
  uTime: { value: 0 },
  uGlowPoints: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, -999, 0, 0)) },
  uBulge: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, 0, 1)) },
};

export function installAtmosphere(): void {
  THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vFogPos;
    #endif`;
  THREE.ShaderChunk.fog_vertex = /* glsl */ `
    #ifdef USE_FOG
      vFogPos = (inverse(viewMatrix) * mvPosition).xyz;
    #endif`;
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vFogPos;
      uniform vec3 fogColor;
      uniform float fogDensity;
      vec3 applyHaze(vec3 col) {
        vec3 ray = vFogPos - cameraPosition;
        float dist = length(ray);
        ray /= dist;
        float low = exp(-max(vFogPos.y + 6.0, 0.0) * 0.018);
        float amount = 1.0 - exp(-pow(dist * fogDensity, 1.25) * (0.35 + 0.65 * low));
        float toward = max(dot(ray, vec3(${SUN_DIR.toArray().map((n) => n.toFixed(4)).join(',')})), 0.0);
        vec3 haze = fogColor * (0.75 + 0.5 * toward) + vec3(0.95, 0.5, 0.19) * pow(toward, 14.0) * 0.5;
        return mix(col, haze, clamp(amount, 0.0, 0.97));
      }
    #endif`;
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
    #ifdef USE_FOG
      gl_FragColor.rgb = applyHaze(gl_FragColor.rgb);
    #endif`;
}

export interface TextureSet {
  [name: string]: THREE.Texture;
}

const COLOR = ['sand_albedo', 'strata_albedo', 'carapace_albedo', 'basalt_albedo', 'hull_albedo', 'lumen_sprite', 'sky_dusk'];
const LINEAR = [
  'sand_normal', 'sand_mask', 'strata_normal', 'carapace_normal', 'carapace_mask',
  'basalt_normal', 'basalt_mask', 'hull_normal', 'hull_mask', 'plume_atlas',
];

export async function loadTextures(renderer: THREE.WebGLRenderer): Promise<TextureSet> {
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const set: TextureSet = {};
  await Promise.all(
    [...COLOR, ...LINEAR].map(async (name) => {
      const tex = await loader.loadAsync(`${import.meta.env.BASE_URL}textures/${name}.png`);
      tex.colorSpace = COLOR.includes(name) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      const sprite = name.startsWith('plume') || name.startsWith('lumen');
      if (!sprite) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = sprite ? 1 : aniso;
      if (name === 'sky_dusk') {
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearFilter;
        tex.mapping = THREE.EquirectangularReflectionMapping;
      }
      set[name] = tex;
    }),
  );
  return set;
}

export function pbr(tex: TextureSet, name: string, params: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const mask = tex[`${name}_mask`];
  return new THREE.MeshStandardMaterial({
    map: tex[`${name}_albedo`],
    normalMap: tex[`${name}_normal`],
    ...(mask ? { roughnessMap: mask, metalnessMap: mask, roughness: 1, metalness: 0 } : { roughness: 0.9 }),
    ...params,
  });
}
