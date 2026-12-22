import * as THREE from 'three';
import type { DuneField } from '../sim/dunes';
import { smooth01 } from '../sim/dunes';
import { FOG_COLOR, KEY_DIR, pbr, shared, SUN_DIR, TRENCH_BACK, TRENCH_FRONT } from './common';
import type { TextureSet } from './common';

const CHUNK = 48;
const COLS = 72;
const ROWS = 58;
const NEAR_DEPTH = 240;
const FAR_CHUNK = 320;
const FAR_COLS = 56;
const FAR_ROWS = 26;
const FAR_DEPTH = 1300;
const WALL_BOTTOM = -70;

interface Chunk {
  index: number;
  objects: THREE.Mesh[];
}

const BULGE_GLSL = /* glsl */ `
  uniform vec3 uBulge[6];
  float bulgeAt(vec2 p) {
    float b = 0.0;
    for (int i = 0; i < 6; i++) {
      float dx = (p.x - uBulge[i].x) / uBulge[i].z;
      float dz = p.y / 3.4;
      b = max(b, uBulge[i].y * exp(-dx * dx - dz * dz));
    }
    return b;
  }`;

const NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }`;

export class TerrainView {
  readonly group = new THREE.Group();
  private readonly sand: THREE.MeshStandardMaterial;
  private readonly farSand: THREE.MeshStandardMaterial;
  private readonly wall: THREE.MeshStandardMaterial;
  private readonly veil: THREE.ShaderMaterial;
  private near = new Map<number, Chunk>();
  private far = new Map<number, Chunk>();
  private dunes: DuneField | null = null;

  constructor(tex: TextureSet) {
    this.sand = this.makeSand(tex, true);
    this.farSand = this.makeSand(tex, false);
    this.wall = this.makeWall(tex);
    this.veil = this.makeVeil();
  }

  private makeSand(tex: TextureSet, near: boolean): THREE.MeshStandardMaterial {
    const m = pbr(tex, 'sand', { metalnessMap: null, side: near ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: 0.75 });
    m.normalScale.set(0.9, 0.9);
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uBulge: shared.uBulge, uTime: shared.uTime });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\nattribute float aShade; varying float vShade; varying vec3 vWorldP; varying vec3 vWorldN;\n${BULGE_GLSL}`)
        .replace('#include <beginnormal_vertex>', /* glsl */ `
          vec3 objectNormal = normal;
          ${near ? `vec2 bp = position.xz;
          float bx = bulgeAt(bp + vec2(0.35, 0.0)) - bulgeAt(bp - vec2(0.35, 0.0));
          float bz = bulgeAt(bp + vec2(0.0, 0.35)) - bulgeAt(bp - vec2(0.0, 0.35));
          objectNormal = normalize(objectNormal + vec3(-bx, 0.0, -bz) / 0.7);` : ''}`)
        .replace('#include <begin_vertex>', /* glsl */ `
          vec3 transformed = position;
          ${near ? 'transformed.y += bulgeAt(position.xz);' : ''}
          vShade = aShade; vWorldP = transformed; vWorldN = normal;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying float vShade; varying vec3 vWorldP; varying vec3 vWorldN; uniform float uTime;\n${NOISE_GLSL}`)
        .replace('#include <map_fragment>', /* glsl */ `
          vec4 fine = texture2D(map, vMapUv);
          vec4 broad = texture2D(map, vMapUv.yx * 0.137 + 0.31);
          vec3 sandCol = fine.rgb * (0.42 + broad.rgb * 1.35);
          float drift = vnoise(vWorldP.xz * 0.035);
          sandCol *= mix(vec3(0.86, 0.78, 0.76), vec3(1.1, 1.05, 0.98), drift);
          diffuseColor.rgb = sandCol * (gl_FrontFacing ? 1.0 : 0.28);`)
        .replace('#include <normal_fragment_maps>', /* glsl */ `
          vec3 nA = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          vec3 nB = texture2D(normalMap, vNormalMapUv * 3.7 + 0.17).xyz * 2.0 - 1.0;
          float fadeN = clamp(1.0 - length(vViewPosition) / 170.0, 0.12, 1.0);
          vec3 mapN = normalize(vec3((nA.xy + nB.xy * 0.45) * normalScale * fadeN, 1.0));
          normal = normalize(tbn * mapN);`)
        .replace('#include <lights_fragment_end>', /* glsl */ `
          #include <lights_fragment_end>
          float lit = mix(0.05, 1.0, vShade);
          reflectedLight.directDiffuse *= lit;
          reflectedLight.directSpecular *= lit;`)
        .replace('#include <opaque_fragment>', /* glsl */ `
          vec3 Vw = normalize(cameraPosition - vWorldP);
          vec3 Lw = vec3(${SUN_DIR.toArray().map((n) => n.toFixed(4)).join(',')});
          float graze = pow(1.0 - clamp(dot(normalize(vWorldN), Vw), 0.0, 1.0), 3.0);
          float back = pow(clamp(dot(-Vw, Lw), 0.0, 1.0), 2.0);
          outgoingLight += vec3(1.0, 0.56, 0.24) * graze * back * vShade * 0.75;
          float gl = texture2D(roughnessMap, vMapUv * 2.3 + Vw.xy * 0.05).r;
          float facet = hash21(floor(vWorldP.xz * 26.0));
          float flash = smoothstep(0.86, 1.0, fract(facet + dot(Vw, vec3(3.1, 5.7, 2.3))));
          float nearCam = clamp(1.0 - length(vViewPosition) / 75.0, 0.0, 1.0);
          outgoingLight += vec3(1.0, 0.86, 0.62) * gl * flash * nearCam * (0.35 + vShade) * 2.4;
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => `sand-${near}`;
    return m;
  }

  private makeWall(tex: TextureSet): THREE.MeshStandardMaterial {
    const m = pbr(tex, 'strata', { roughness: 0.95, envMapIntensity: 0.5 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uGlowPoints: shared.uGlowPoints, uTime: shared.uTime,
        tRock: { value: tex.basalt_albedo },
      });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aDepth; varying float vDepth; varying vec3 vWorldP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = aDepth; vWorldP = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying float vDepth; varying vec3 vWorldP; uniform vec4 uGlowPoints[6]; uniform float uTime; uniform sampler2D tRock;\n${NOISE_GLSL}`)
        .replace('#include <map_fragment>', /* glsl */ `
          #include <map_fragment>
          float rockLine = 20.5 + 3.0 * vnoise(vec2(vWorldP.x * 0.09, 2.0)) + 1.3 * vnoise(vec2(vWorldP.x * 0.6, 7.0));
          float rock = smoothstep(rockLine - 0.35, rockLine + 0.35, vDepth);
          diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(tRock, vMapUv * 1.3).rgb * 0.8, rock);
          float damp = exp(-vDepth * 0.055);
          diffuseColor.rgb *= 0.34 + 0.8 * damp;`)
        .replace('#include <opaque_fragment>', /* glsl */ `
          vec3 glow = vec3(0.0);
          for (int i = 0; i < 6; i++) {
            float d = distance(vWorldP, uGlowPoints[i].xyz);
            glow += vec3(0.10, 0.62, 0.56) * uGlowPoints[i].w * exp(-d * d * 0.045);
          }
          outgoingLight += diffuseColor.rgb * glow * 2.6;
          outgoingLight += diffuseColor.rgb * vec3(1.0, 0.55, 0.26) * 0.75 * exp(-vDepth * 0.16);
          float speck = step(0.9965, hash21(floor(vWorldP.xy * 9.0)));
          outgoingLight += vec3(0.95, 0.7, 0.35) * speck * (0.12 + length(glow));
          #include <opaque_fragment>`);
    };
    return m;
  }

  /** Thin front layer of sand: keeps the body reading as submerged rather than on display. */
  private makeVeil(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: shared.uTime, uGlowPoints: shared.uGlowPoints },
      vertexShader: /* glsl */ `
        attribute float aDepth; varying float vDepth; varying vec3 vP;
        void main() { vDepth = aDepth; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying float vDepth; varying vec3 vP; uniform float uTime; uniform vec4 uGlowPoints[6];
        ${NOISE_GLSL}
        void main() {
          float n = vnoise(vP.xy * vec2(0.22, 0.5) + vec2(uTime * 0.25, 0.0)) * 0.6 + vnoise(vP.xy * vec2(1.1, 2.3)) * 0.4;
          float edge = 0.55 + 0.5 * n;
          float lip = 1.0 - smoothstep(edge * 0.55, edge * 1.35, vDepth);
          float near = 1e3;
          for (int i = 0; i < 6; i++) near = min(near, distance(vP.xy, uGlowPoints[i].xy));
          float reveal = 1.0 - 0.55 * exp(-near * near * 0.02);
          float haze = (0.13 + 0.2 * n) * reveal * smoothstep(0.0, 2.0, vDepth);
          vec3 col = mix(vec3(0.17, 0.075, 0.032), vec3(0.42, 0.2, 0.085), lip);
          gl_FragColor = vec4(col * (0.7 + 0.5 * n), clamp(max(lip * 0.97, haze), 0.0, 1.0));
        }`,
    });
  }

  setDunes(dunes: DuneField): void {
    this.dunes = dunes;
    for (const map of [this.near, this.far]) {
      for (const c of map.values()) this.dispose(c);
      map.clear();
    }
  }

  private dispose(c: Chunk): void {
    for (const o of c.objects) {
      this.group.remove(o);
      o.geometry.dispose();
    }
  }

  /** maxBuilds caps chunk construction per frame so play never hitches; 0 builds everything needed. */
  update(camX: number, maxBuilds: number): void {
    if (!this.dunes) return;
    let budget = maxBuilds > 0 ? maxBuilds : Infinity;
    budget = this.sync(this.near, CHUNK, camX - 130, camX + 330, budget, (i) => this.buildNear(i));
    this.sync(this.far, FAR_CHUNK, camX - 900, camX + 2100, budget, (i) => this.buildFar(i));
  }

  private sync(map: Map<number, Chunk>, size: number, from: number, to: number, budget: number, build: (i: number) => Chunk): number {
    const a = Math.floor(from / size);
    const b = Math.floor(to / size);
    for (const [i, c] of map) {
      if (i < a - 1 || i > b + 1) {
        this.dispose(c);
        map.delete(i);
      }
    }
    for (let i = a; i <= b && budget > 0; i++) {
      if (map.has(i)) continue;
      map.set(i, build(i));
      budget--;
    }
    return budget;
  }

  private farHeight(x: number, z: number): number {
    const d = this.dunes!;
    const k = smooth01((-z - 200) / 800);
    const range = 44 * Math.pow(0.5 + 0.5 * Math.sin(x * 0.0061 + z * 0.0043), 1.6) + 26 * Math.sin(x * 0.0023 - z * 0.0067) + 18;
    return d.height3(x, z) * (1 + k * 0.8) + range * k;
  }

  private heightGrid(
    x0: number, width: number, cols: number, rows: number, zAt: (v: number) => number,
    h: (x: number, z: number) => number, tile: number, shadeStep: number,
  ): THREE.BufferGeometry {
    const n = (cols + 1) * (rows + 1);
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    const shade = new Float32Array(n);
    const idx: number[] = [];
    let k = 0;
    for (let r = 0; r <= rows; r++) {
      const z = zAt(r / rows);
      const e = 0.3 + Math.abs(z) * 0.006;
      for (let c = 0; c <= cols; c++, k++) {
        const x = x0 + (c / cols) * width;
        const y = h(x, z);
        pos.set([x, y, z], k * 3);
        const nx = (h(x - e, z) - h(x + e, z)) / (2 * e);
        const nz = (h(x, z - e) - h(x, z + e)) / (2 * e);
        const l = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
        nor.set([nx * l, l, nz * l], k * 3);
        uv.set([x / tile, -z / tile], k * 2);
        // March toward the key light so crests throw long soft shadows.
        let open = 1;
        for (let s = 1; s <= 7; s++) {
          const d = shadeStep * s * (0.6 + s * 0.35);
          const gap = y + 0.15 + KEY_DIR.y * 0.62 * d - h(x + KEY_DIR.x * d, z + KEY_DIR.z * d);
          open = Math.min(open, 0.5 + gap / (0.12 * d + 0.25));
        }
        shade[k] = Math.max(0, open);
      }
    }
    const w = cols + 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * w + c;
        idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aShade', new THREE.BufferAttribute(shade, 1));
    g.setIndex(idx);
    return g;
  }

  private buildNear(index: number): Chunk {
    const d = this.dunes!;
    const x0 = index * CHUNK;
    const zAt = (v: number) => TRENCH_FRONT - v * 14 - (NEAR_DEPTH - 14 + TRENCH_FRONT) * Math.pow(v, 2.6);
    const top = new THREE.Mesh(this.heightGrid(x0, CHUNK, COLS, ROWS, zAt, (x, z) => d.height3(x, z), 11, 2.2), this.sand);
    top.receiveShadow = true;
    const wall = new THREE.Mesh(this.curtain(x0, TRENCH_BACK, 15), this.wall);
    wall.receiveShadow = true;
    const veil = new THREE.Mesh(this.curtain(x0, TRENCH_FRONT, 15), this.veil);
    veil.renderOrder = 5;
    const objects = [top, wall, veil];
    this.group.add(...objects);
    return { index, objects };
  }

  private curtain(x0: number, z: number, tile: number): THREE.BufferGeometry {
    const d = this.dunes!;
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const depth: number[] = [];
    const idx: number[] = [];
    for (let c = 0; c <= COLS; c++) {
      const x = x0 + (c / COLS) * CHUNK;
      const y = d.height3(x, z);
      const yb = Math.min(y - 40, WALL_BOTTOM);
      pos.push(x, y, z, x, yb, z);
      nor.push(0, 0, 1, 0, 0, 1);
      uv.push(x / tile, y / tile, x / tile, yb / tile);
      depth.push(0, y - yb);
      if (c < COLS) idx.push(c * 2, c * 2 + 1, c * 2 + 2, c * 2 + 1, c * 2 + 3, c * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
    g.setIndex(idx);
    return g;
  }

  private buildFar(index: number): Chunk {
    const zAt = (v: number) => -NEAR_DEPTH + 14 - (FAR_DEPTH - NEAR_DEPTH) * Math.pow(v, 1.5);
    const h = (x: number, z: number) => this.farHeight(x, z) - 1.2 * smooth01((z + NEAR_DEPTH + 4) / 14);
    const mesh = new THREE.Mesh(this.heightGrid(index * FAR_CHUNK, FAR_CHUNK, FAR_COLS, FAR_ROWS, zAt, h, 11, 16), this.farSand);
    this.group.add(mesh);
    return { index, objects: [mesh] };
  }
}

export function makeSky(tex: TextureSet): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { tSky: { value: tex.sky_dusk }, uHaze: { value: FOG_COLOR } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir; uniform sampler2D tSky; uniform vec3 uHaze;
      void main() {
        vec3 d = normalize(vDir);
        vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        vec3 c = textureLod(tSky, uv, 0.0).rgb;
        float mu = max(dot(d, vec3(${SUN_DIR.toArray().map((n) => n.toFixed(4)).join(',')})), 0.0);
        c *= 1.0 + 0.5 * pow(mu, 24.0);
        c += vec3(9.0, 5.6, 2.6) * smoothstep(0.99935, 0.9997, mu);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}
