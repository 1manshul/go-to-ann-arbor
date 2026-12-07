import * as THREE from 'three/webgpu';
import { random } from '../lamp-game.js';
import { groundHeight } from './terrain.js';

// The sparks off a utility pole's power lines as it's knocked down (utility-poles.js, knockdowns.js): a short burst of
// thin, hot white streaks where the lines tear as it starts over, a bigger one where they snap as it hits the ground,
// then a pop or two from the ends lying there. Each streak flies out, falls, skips off the ground and is gone in about
// half a second: no glow, no flame, nothing that lingers. Small in daylight; they show as they would at night.

const MAX = 160;
const G = 22;

function createWireSparks(scene) {
  for (const old of scene.children.filter((c) => c.name === 'WireSparks')) scene.remove(old);
  const mat = new THREE.MeshBasicNodeMaterial({ color: 0xfff3d6 });
  mat.toneMapped = false;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.025, 0.025, 0.22), mat, MAX);
  mesh.name = 'WireSparks';
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const sparks = Array.from({ length: MAX }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1 }));
  let cursor = 0;
  const later = [];
  const dummy = new THREE.Object3D();

  // n streaks from (x, y, z), flung every way at up to `power` m/s, a little upward
  function burst(x, y, z, n, power) {
    for (let k = 0; k < n; k++) {
      const s = sparks[cursor];
      cursor = (cursor + 1) % MAX;
      const a = random() * Math.PI * 2, v = power * (0.35 + random() * 0.65);
      s.x = x; s.y = y; s.z = z;
      s.vx = Math.cos(a) * v; s.vz = Math.sin(a) * v; s.vy = (random() - 0.25) * power * 0.7;
      s.max = s.life = 0.25 + random() * 0.3;
    }
  }

  // a pole going over: the lines tearing at its crossarm (x, y, z)
  function tear(x, y, z) { burst(x, y, z, 7, 4); }
  // the pole down, its top at (x, z): the lines snapping, then a pop or two from their ends on the ground
  function snap(x, z) {
    const y = groundHeight(x, z) + 0.3;
    burst(x, y, z, 16, 6);
    const pops = 1 + Math.floor(random() * 2);
    for (let k = 0; k < pops; k++) later.push({ t: 0.5 + random() * 1.6, x: x + (random() - 0.5) * 3, y, z: z + (random() - 0.5) * 3 });
  }

  function update(dt) {
    for (let k = later.length - 1; k >= 0; k--) {
      const p = later[k];
      if ((p.t -= dt) > 0) continue;
      later.splice(k, 1);
      burst(p.x, p.y, p.z, 5 + Math.floor(random() * 4), 3.5);
    }
    let n = 0;
    for (const s of sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.vy -= G * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      const floor = groundHeight(s.x, s.z) + 0.02;
      if (s.y < floor) { s.y = floor; s.vy = Math.abs(s.vy) * 0.35; s.vx *= 0.6; s.vz *= 0.6; }
      const t = Math.max(0, s.life / s.max), sp = Math.hypot(s.vx, s.vz) || 0.001;
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(-Math.atan2(s.vy, sp), Math.atan2(s.vx, s.vz), 0, 'YXZ');
      dummy.scale.set(t, t, Math.max(0.5, Math.min(2, Math.hypot(sp, s.vy) * 0.18)) * t);
      dummy.updateMatrix();
      mesh.setMatrixAt(n++, dummy.matrix);
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (n) mesh.instanceMatrix.needsUpdate = true;
  }

  return { tear, snap, update };
}

export { createWireSparks };
