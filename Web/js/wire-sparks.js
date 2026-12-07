import * as THREE from 'three/webgpu';
import { random } from '../lamp-game.js';
import { groundHeight } from './terrain.js';

// The sparks off a utility pole's power lines as it's knocked down (utility-poles.js, knockdowns.js): a short burst of
// thin, hot white streaks where the lines tear as it starts over, a bigger one where they snap as it hits the ground,
// then a pop or two from the ends lying there. Each streak flies out, falls, skips off the ground and is gone in about
// half a second: no glow, no flame, nothing that lingers. Small in daylight; they show as they would at night.
// And the sparks off steel ground along the road (`scrape`): a car's body sliding on its side or roof (car-tumble.js),
// rubbed hard along a guardrail or bottoming out on a hard landing (controllers.js): shorter, orange streaks thrown
// back against the slide, with a metallic screech, as long as it goes on.

const MAX = 160, SCRAPE_MAX = 260;
const G = 22;

// `cue(kind, at, intensity)`: a sound there (audio-system.js): the arc's pop as the lines tear and snap, the screech
function createWireSparks(scene, { cue = null } = {}) {
  for (const old of scene.children.filter((c) => c.name === 'WireSparks' || c.name === 'ScrapeSparks')) {
    scene.remove(old);
    old.geometry.dispose(); old.material.dispose(); old.dispose?.();
  }
  const pool = (name, hex, max, len) => {
    const mat = new THREE.MeshBasicNodeMaterial({ color: hex });
    mat.toneMapped = false;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.022, 0.022, len), mat, max);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, sparks: Array.from({ length: max }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1 })), cursor: 0, max };
  };
  const wire = pool('WireSparks', 0xfff3d6, MAX, 0.22);
  // (hot steel: orange-yellow, a little shorter)
  const steel = pool('ScrapeSparks', 0xffb45a, SCRAPE_MAX, 0.16);
  const { sparks } = wire;
  const later = [];
  const dummy = new THREE.Object3D();
  let clock = 0, screechAt = -1, arcAt = -1;
  const sound = (kind, x, y, z, i) => cue?.(kind, { x, y, z }, i);

  // n streaks from (x, y, z), flung every way at up to `power` m/s, a little upward
  function burst(x, y, z, n, power) {
    for (let k = 0; k < n; k++) {
      const s = sparks[wire.cursor];
      wire.cursor = (wire.cursor + 1) % MAX;
      const a = random() * Math.PI * 2, v = power * (0.35 + random() * 0.65);
      s.x = x; s.y = y; s.z = z;
      s.vx = Math.cos(a) * v; s.vz = Math.sin(a) * v; s.vy = (random() - 0.25) * power * 0.7;
      s.max = s.life = 0.25 + random() * 0.3;
    }
  }

  // a pole going over: the lines tearing at its crossarm (x, y, z)
  function tear(x, y, z) { burst(x, y, z, 7, 4); arc(x, y, z, 0.8); }
  // the arc's crack (not two on one frame)
  function arc(x, y, z, i) {
    if (clock - arcAt < 0.06) return;
    arcAt = clock;
    sound('arc', x, y, z, i);
  }
  // the pole down, its top at (x, z): the lines snapping, then a pop or two from their ends on the ground
  function snap(x, z) {
    const y = groundHeight(x, z) + 0.3;
    burst(x, y, z, 16, 6);
    arc(x, y, z, 1);
    const pops = 1 + Math.floor(random() * 2);
    for (let k = 0; k < pops; k++) later.push({ t: 0.5 + random() * 1.6, x: x + (random() - 0.5) * 3, y, z: z + (random() - 0.5) * 3 });
  }

  function update(dt) {
    for (let k = later.length - 1; k >= 0; k--) {
      const p = later[k];
      if ((p.t -= dt) > 0) continue;
      later.splice(k, 1);
      burst(p.x, p.y, p.z, 5 + Math.floor(random() * 4), 3.5);
      arc(p.x, p.y, p.z, 0.55);
    }
    clock += dt;
    if (wire.mesh.visible || wire.sparks.some((s) => s.life > 0)) step(wire, dt);
    if (steel.mesh.visible || steel.sparks.some((s) => s.life > 0)) step(steel, dt);
  }

  // steel scraping on the road at (x, y, z), going (vx, vy, vz): n streaks thrown back against the slide, spread a
  // little and kicked up off the ground, faster the faster it slides; and the screech, renewed as it goes on
  function scrape(x, y, z, vx, vy, vz, n) {
    const sp = Math.hypot(vx, vy, vz);
    if (!(sp > 0.5) || !(n > 0)) return;
    const ux = -vx / sp, uy = -vy / sp, uz = -vz / sp;
    for (let k = 0; k < n; k++) {
      const s = steel.sparks[steel.cursor];
      steel.cursor = (steel.cursor + 1) % SCRAPE_MAX;
      const v = Math.min(14, 1.5 + sp * (0.25 + random() * 0.45)), a = (random() - 0.5) * 1.1;
      const ca = Math.cos(a), sa = Math.sin(a);
      s.x = x + (random() - 0.5) * 0.3; s.y = y; s.z = z + (random() - 0.5) * 0.3;
      s.vx = (ux * ca - uz * sa) * v; s.vz = (uz * ca + ux * sa) * v;
      s.vy = Math.max(0.4, uy * v + 0.8 + random() * (1.2 + sp * 0.12));
      s.max = s.life = 0.18 + random() * 0.32;
    }
    if (clock - screechAt > 0.3) {
      screechAt = clock;
      sound('scrape', x, y, z, Math.min(1, 0.25 + sp / 22));
    }
  }

  function step(P, dt) {
    let n = 0;
    for (const s of P.sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.vy -= G * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      const floor = groundHeight(s.x, s.z) + 0.02;
      if (s.y < floor) {
        // (a bounce takes some of its way at once; skidding along, the ground takes it however fast the frames come)
        const k = s.vy < -1 ? 0.6 : Math.exp(-30 * dt);
        s.y = floor; s.vy = Math.abs(s.vy) * 0.35; s.vx *= k; s.vz *= k;
      }
      const t = Math.max(0, s.life / s.max), sp = Math.hypot(s.vx, s.vz) || 0.001;
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(-Math.atan2(s.vy, sp), Math.atan2(s.vx, s.vz), 0, 'YXZ');
      dummy.scale.set(t, t, Math.max(0.5, Math.min(2, Math.hypot(sp, s.vy) * 0.18)) * t);
      dummy.updateMatrix();
      P.mesh.setMatrixAt(n++, dummy.matrix);
    }
    P.mesh.count = n;
    P.mesh.visible = n > 0;
    if (n) P.mesh.instanceMatrix.needsUpdate = true;
  }

  return { tear, snap, scrape, update };
}

export { createWireSparks };
