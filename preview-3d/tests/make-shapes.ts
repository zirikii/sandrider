import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import * as M from '../src/world/meshes';
import { hookGeometry, riderGeometry } from '../src/world/rider';

/** Measures every procedural shape so the Unity port can be checked against it. */
function measure(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position');
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(p, g.index ? g.index.getX(i) : i);
  const n = g.index ? g.index.count : p.count;
  let area = 0;
  let volume = 0;
  for (let i = 0; i < n; i += 3) {
    const a = at(i);
    const b = at(i + 1);
    const c = at(i + 2);
    volume += a.dot(b.clone().cross(c)) / 6;
    area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  g.computeBoundingBox();
  return { min: g.boundingBox!.min.toArray(), max: g.boundingBox!.max.toArray(), area, volume };
}

const jaw = M.jawGeometry();
const dredger = M.dredgerGeometry();
const rider = riderGeometry();
const shapes: Record<string, THREE.BufferGeometry> = {
  Ring: M.ringGeometry(), Spine: M.bladeGeometry(1.25, 1.35, 0.95, 0.13), Jaw: jaw.shell, JawTeeth: jaw.teeth,
  ThroatTeeth: M.throatTeethGeometry(), Skull: M.skullGeometry(), Horn: M.hornGeometry(3.7, 0.3),
  Ridge: M.basaltGeometry(42, 7, 2.6, -32, 5), Shelf: M.basaltGeometry(43, 16, 11.5, -32, -8),
  DredgerHull: dredger.hull, DredgerDark: dredger.dark, DredgerLamps: dredger.lamps, TreadPad: M.treadPadGeometry(), Drum: M.drumGeometry(),
  MothcraftBody: M.mothcraftBody(), MothWing: M.mothWing(5.2, 2.7), Crystal: M.crystalGeometry(),
  RiderSuit: rider.suit, RiderPlate: rider.plate, RiderVisor: rider.visor, RiderSaddle: rider.saddle, Hook: hookGeometry(),
};
writeFileSync(
  new URL('../../shared/golden-shapes.json', import.meta.url),
  JSON.stringify(Object.fromEntries(Object.entries(shapes).map(([k, g]) => [k, measure(g)])), null, 1) + '\n',
);
