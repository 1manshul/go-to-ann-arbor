import { STADIUM } from './stadium-geodata.js';

// Michigan Stadium's bowl, shared by terrain.js (which digs the ground out under it) and landmarks.js (which builds its
// stands): the real field wall and outer wall from OpenStreetMap (stadium-geodata.js), and along every ray from the
// field's middle the same cross-section, in metres from the ground around the stadium:
//   the field 15 m down · its wall · the rows of seats rising to the rim 5 m up · a walkway · the outer wall.

const N = STADIUM.rIn.length;
const FIELD_Y = -15, WALL_TOP = -13.6, SEAT_TOP = 5, RIM_Y = 5.6, WALL_Y = 7.2;
const AISLE_IN = 1.6;   // the walk between the field wall and the first row
const CONCOURSE = 6.5;  // from the top row to the outer wall's face

// Field-wall and outer-wall radii at an angle (radians, from +x toward +z)
function radiiAt(angle) {
  let f = (angle / (Math.PI * 2)) * N;
  f = ((f % N) + N) % N;
  const k = Math.floor(f), a = f - k, j = (k + 1) % N;
  return [STADIUM.rIn[k] * (1 - a) + STADIUM.rIn[j] * a, STADIUM.rOut[k] * (1 - a) + STADIUM.rOut[j] * a];
}

// The bowl's surface under (x, z), relative to the ground around, or null outside the outer wall
function bowlSurface(x, z) {
  const dx = x - STADIUM.cx, dz = z - STADIUM.cz, r = Math.hypot(dx, dz);
  const [rIn, rOut] = radiiAt(Math.atan2(dz, dx));
  if (r >= rOut) return null;
  if (r <= rIn + AISLE_IN) return r <= rIn ? FIELD_Y : WALL_TOP;
  const r1 = rOut - CONCOURSE;
  // the concourse, rising (Lamp) to just under the wall's curb where the ground outside stands higher, so it meets the
  // apron round the stadium level (terrain.js digBowl)
  if (r >= r1) return RIM_Y + (wallTopAt(Math.atan2(dz, dx)) - 0.4 - RIM_Y) * Math.min(1, (r - r1) / (rOut - 0.6 - r1));
  return WALL_TOP + (SEAT_TOP - WALL_TOP) * (r - rIn - AISLE_IN) / (r1 - rIn - AISLE_IN);
}

// The outer wall's top along each ray (N + 1 values, the last the first again), relative to the ground around: a low
// curb (Lamp), 0.4 m over the concourse or over the apron outside where that stands higher. terrain.js works it out
// as it smooths the apron and hands it here, before it digs the bowl, so the concourse rises to it; RIM_Y + 0.4 until.
let wallTops = null;
function setWallTops(tops) { wallTops = tops; }
function wallTopAt(angle) {
  if (!wallTops) return RIM_Y + 0.4;
  let f = (angle / (Math.PI * 2)) * N;
  f = ((f % N) + N) % N;
  const k = Math.floor(f), a = f - k;
  return wallTops[k] * (1 - a) + wallTops[k + 1] * a;
}

// What a car drives on inside the outer wall (relative to the ground around), or null outside it: the field, its
// padded wall, the stands as one slope down their rows, the top row easing up to the walkway, and the parapet
function carSurface(x, z) {
  const dx = x - STADIUM.cx, dz = z - STADIUM.cz, r = Math.hypot(dx, dz);
  const angle = Math.atan2(dz, dx), [rIn, rOut] = radiiAt(angle);
  if (r >= rOut) return null;
  if (r >= rOut - 0.6) return wallTopAt(angle);
  const r1 = rOut - CONCOURSE;
  if (r >= r1 - 1 && r < r1) return SEAT_TOP + (RIM_Y - SEAT_TOP) * (r - r1 + 1);
  // Lamp: off the field the stands' slope runs on down over the field's wall and the walk to the turf, one ramp with no
  // step to hop off, so a car takes the stands at speed and flies off their top
  const s0 = rIn + AISLE_IN;
  if (r < s0) {
    const m = (SEAT_TOP - WALL_TOP) / (r1 - 1 - s0);
    return Math.max(FIELD_Y, WALL_TOP + m * (r - s0));
  }
  return bowlSurface(x, z);
}

// Whether (x, z) is on that ramp: the stands and their run down to the field (where a car climbs the full slope)
function onStands(x, z) {
  const dx = x - STADIUM.cx, dz = z - STADIUM.cz, r = Math.hypot(dx, dz);
  const [rIn, rOut] = radiiAt(Math.atan2(dz, dx));
  return r > rIn - 4 && r < rOut - CONCOURSE - 1;
}

export { STADIUM, N, radiiAt, bowlSurface, carSurface, onStands, setWallTops, wallTopAt, FIELD_Y, WALL_TOP, SEAT_TOP, RIM_Y, WALL_Y, AISLE_IN, CONCOURSE };
