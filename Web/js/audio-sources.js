import { signalPhase, walkSignal } from './city-config.js';
import { groundHeight } from './terrain.js';

// Lamp: how high something is above the ground under it (terrain.js)
const aboveGround = (p) => p.y - groundHeight(p.x, p.z);

const MOTOR_RANGE = 180;
const SIREN_RANGE = 220;
const PEOPLE_RANGE = 45;
const SIGNAL_RANGE = 35;
const unit = (value) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
// The voice each kind of car speaks with (the kinds as traffic.js's CAR_KINDS names them): the electric ones a motor's
// whine over their tires, never an engine's revs and gear changes; SUVs, pickups and vans the bigger engine
const ELECTRIC = new Set(['evsedan', 'evhatch', 'evsuv', 'evpickup', 'wedgetruck']);
const BIG = new Set(['suv', 'wagon', 'pickup', 'van']);
// and the fast cars their own engines (audio-synthesis.js): a lopey cross-plane V8, a high-revving exotic, a turbo four
const FAST = { muscle: 'v8', gt: 'v8', supercar: 'exotic', sports: 'exotic', coupe: 'turbo4',
  // (and the trail buggy its rorty turbo four behind the seats, special-vehicles.js)
  buggy: 'turbo4' };
const carVoice = (kind, engine) => ELECTRIC.has(kind) ? 'electric' : FAST[kind] || engine;
// (the roadster a free-revving four of its own, not the sedan's)
const ownCarVoice = (kind) => ELECTRIC.has(kind) ? 'electric' : FAST[kind] || (kind === 'roadster' ? 'na4' : BIG.has(kind) ? 'suv' : 'sedan');
const seedAt = (index) => ((Math.imul(index + 1, 2654435761) >>> 0) / 4294967296);
// Patrol cars mostly cruise quietly: traffic.js sets `isPolice` only while a cruiser is on a call, so the siren
// sounds exactly when it runs lights

function driveLoad(keys, speed, cyclist) {
  // Match the controller's forward priority, and distinguish propulsion from braking.
  if (cyclist && speed > 0 && unit(+keys.up) > 0) return 0;
  const throttle = unit(+keys.forward) || -unit(+keys.backward) * (cyclist && speed <= 0 ? 0.6 : 1);
  if ((cyclist && throttle <= 0) || speed * throttle < 0) return 0;
  return Math.abs(throttle);
}

function helicopterVerticalSpeed(entity) {
  const speed = Number.isFinite(entity.verticalSpeed) ? entity.verticalSpeed : 0;
  // The controller clamps altitude without clearing its stored vertical velocity.
  return (aboveGround(entity.position) <= 0.25 && speed < 0) || (entity.position.y >= 1500 && speed > 0) ? 0 : speed;
}

function helicopterLoad(entity, keys, verticalSpeed) {
  const forward = unit(+keys.forward) || -unit(+keys.backward);
  const collective = unit(+keys.up) || -unit(+keys.down);
  const grounded = aboveGround(entity.position) <= 0.35 && verticalSpeed <= 0.03;
  return unit((grounded ? 0.12 : 0.45)
    + 0.28 * Math.max(collective, 0) - 0.16 * Math.max(-collective, 0)
    + 0.15 * unit(verticalSpeed / 16) - 0.08 * unit(-verticalSpeed / 16)
    + 0.1 * Math.abs(forward) + 0.12 * unit(Math.abs(entity.speed) / 89.4));
}

function roadLoad(speed, acceleration, maxAcceleration) {
  // Constant speed still needs power against rolling resistance and air drag.
  return unit(acceleration / maxAcceleration + unit(speed / 2) * (0.12 + 0.28 * unit(speed / 30) ** 2));
}

function writeMotor(item, id, kind, x, y, z, speed, load, heading, player, seed, blocked, gain, range, verticalSpeed = 0) {
  item.id = id;
  item.kind = kind;
  item.x = x;
  item.y = y;
  item.z = z;
  item.speed = Number.isFinite(speed) ? Math.abs(speed) : 0;
  item.load = unit(load);
  item.verticalSpeed = Number.isFinite(verticalSpeed) ? verticalSpeed : 0;
  item.heading = heading;
  item.player = player;
  item.seed = seed;
  item.blocked = blocked;
  item.warning = false;
  item.gain = gain;
  item.range = range;
}

// Bounded insertion keeps only nearby candidates. Records and the public array are reused across collections.
class NearestSources {
  constructor(limit) {
    this.pool = Array.from({ length: limit }, () => ({}));
    this.items = [];
    this.scores = new Float64Array(limit);
  }

  take(score) {
    let i = this.items.length;
    let item;
    if (i < this.pool.length) item = this.pool[i];
    else {
      if (score >= this.scores[i - 1]) return null;
      item = this.items[--i];
    }
    while (i > 0 && score < this.scores[i - 1]) {
      this.items[i] = this.items[i - 1];
      this.scores[i] = this.scores[i - 1];
      i--;
    }
    this.items[i] = item;
    this.scores[i] = score;
    return item;
  }
}

// Read at audio's control rate (10 Hz), after simulation updates. Snapshots remain valid until the next collect().
// IDs are the simulation objects, independent of pooled record order, so voices survive ranking changes/recycling.
class CityAudioSources {
  constructor({ controllerManager, trafficSystem, highwayTraffic, streetDetails }) {
    this.controllers = controllerManager;
    this.players = Object.values(controllerManager.entities);
    this.cars = trafficSystem.cars;
    // Lamp: the police helicopter over the player while they're wanted (police-heli.js)
    this.policeHeli = trafficSystem.policeHeli;
    this.buses = trafficSystem.buses;
    this.peds = trafficSystem.peds;
    this.highwayCars = highwayTraffic.cars;
    this.signalSites = streetDetails.audioSignals;
    this.motors = new NearestSources(10);
    this.sirens = new NearestSources(2);
    this.people = new NearestSources(6);
    this.signals = new NearestSources(2);
    this.snapshot = {
      motors: this.motors.items, sirens: this.sirens.items,
      people: this.people.items, signals: this.signals.items, traffic: 0, motion: 0
    };
  }

  distanceSq(x, y, z) {
    const dx = x - this.listener.x;
    const dy = y - this.listener.y;
    const dz = z - this.listener.z;
    return dx * dx + dy * dy + dz * dz;
  }

  motor(id, kind, x, y, z, speed, load, heading, police, player, seed, blocked, gain = 1, range = kind === 'helicopter' ? 500 : 160, verticalSpeed = 0) {
    const d2 = this.distanceSq(x, y, z);
    if (!Number.isFinite(d2)) return;
    if (police && d2 <= SIREN_RANGE * SIREN_RANGE) {
      const siren = this.sirens.take(d2);
      if (siren) writeMotor(siren, id, 'siren', x, y, z, speed, load, heading, player, seed, blocked, 1, 200);
    }
    const reach = kind === 'helicopter' ? range : MOTOR_RANGE;
    if (d2 > reach * reach) return;
    const item = this.motors.take(player ? -1 : d2);
    if (!item) return;
    writeMotor(item, id, kind, x, y, z, speed, load, heading, player, seed, blocked, gain, range, verticalSpeed);
    // heard from inside it: the player's own, from the first-person view (cameras.js viewInside)
    item.cabin = Boolean(player && this.controllers.viewInside);
    return item;
  }

  person(id, x, y, z, speed, grounded, rig, player = false, priority = player) {
    const d2 = this.distanceSq(x, y, z);
    if (!Number.isFinite(d2) || d2 > PEOPLE_RANGE * PEOPLE_RANGE) return;
    const item = this.people.take(priority ? -1 : d2);
    if (!item) return;
    item.id = id;
    item.x = x;
    item.y = y;
    item.z = z;
    item.speed = Number.isFinite(speed) ? Math.abs(speed) : 0;
    item.grounded = grounded;
    item.seed = rig.seed;
    item.phase = rig.phase;
    item.player = player;
    item.conversation = player ? null : id.conversation || null;
    item.shout = player ? -1 : id.shout ?? -1;
    const left = rig.feet[0], right = rig.feet[1];
    item.leftX = left.px; item.leftY = left.py; item.leftZ = left.pz;
    item.rightX = right.px; item.rightY = right.py; item.rightZ = right.pz;
  }

  streetVehicles(vehicles, elapsed, seedOffset) {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!v.edge) continue;
      const d2 = this.distanceSq(v.x, (v._gy ?? 0) + 0.7, v.z); // (on its own ground, as its voice is placed below)
      const seed = seedAt(seedOffset + i), siren = !!v.isPolice;
      const range = siren ? SIREN_RANGE : MOTOR_RANGE;
      if (!Number.isFinite(d2) || d2 > range * range) continue;
      if (d2 <= MOTOR_RANGE * MOTOR_RANGE) {
        this.snapshot.traffic += (1 - d2 / (MOTOR_RANGE * MOTOR_RANGE)) * (0.2 + 0.8 * unit(v.speed / 12));
      }
      const green = !v.edge.to.signal || signalPhase(elapsed + (v.edge.to.offset || 0), v.edge.axisIndex === 0, !!v.edge.to.leftPhase) === 'green';
      const blocked = v.wait > 2 && v.speed < 0.5 && v.gap < 8 && v.leaderSpeed < 0.5 && green && !v.conn && !v.yielding;
      const item = this.motor(v, v.bus ? 'bus' : carVoice(v.bodyType, v.engine), v.x, (v._gy ?? 0) + 0.7, v.z,
        v.speed, roadLoad(v.speed, v.acc, v.driver.a), v.yaw + v.yawOffset, siren, false, seed, blocked);
      // (a driver dodging the player, see traffic.js react)
      if (item) item.warning = !!v.warning;
    }
  }

  collect(listenerPosition, elapsed) {
    this.listener = listenerPosition;
    this.motors.items.length = this.sirens.items.length = this.people.items.length = this.signals.items.length = 0;
    this.snapshot.traffic = 0;
    const active = this.controllers.getActiveEntity();
    const keys = this.controllers.keys;
    this.snapshot.motion = active.type === 'person' ? active.rig.speed
      : Math.hypot(active.speed, active.type === 'helicopter' ? helicopterVerticalSpeed(active) : 0);

    for (let i = 0; i < this.players.length; i++) {
      const entity = this.players[i];
      if (entity.mesh.visible === false || aboveGround(entity.position) < -0.05) continue;
      const { x, y, z } = entity.position;
      const player = entity === active;
      if (entity.type === 'person') {
        const ground = this.controllers.getGroundHeight(x, z, 'person');
        const grounded = y <= ground + 0.03 && Math.abs(entity.verticalVel) < 0.1;
        this.person(entity, x, y, z, entity.rig.speed, grounded, entity.rig, true, player);
      } else {
        // Inactive bicycles stop updating and are silent, even if their stored speed is left over from riding.
        const motorboat = entity.type === 'kayak' && entity.boat === 'motorboat';
        if ((entity.type === 'kayak' && !(motorboat && player)) || (!player && (entity.type === 'cyclist' || entity.type === 'car'))) continue;
        // a truck or excavator from the road work (or the airport's airstairs truck) has a heavy diesel, and so has a
        // train's locomotive, its revs by the throttle's notch, not its speed (a diesel-electric's engine turns a generator)
        // the player's own car by the kind they're in
        // (the sport bike an inline four of its own, not the twin of the other motorbikes)
        const sportbike = entity === this.controllers.entities.car && this.controllers.carLook?.kind === 'sportbike';
        const kind = entity.type === 'car' ? (entity.bike ? (entity.quiet ? 'cyclist' : sportbike ? 'inline4' : 'moto') : entity.machine || entity.rig === 'semi' || entity.train ? 'truck'
          : ownCarVoice(entity === this.controllers.entities.car ? this.controllers.carLook?.kind : null)) : motorboat ? 'moto' : entity.type;
        const helicopter = kind === 'helicopter';
        const verticalSpeed = player && helicopter ? helicopterVerticalSpeed(entity) : 0;
        const load = player ? helicopter ? helicopterLoad(entity, keys, verticalSpeed) : driveLoad(keys, entity.speed, kind === 'cyclist') : 0;
        const gain = player ? 1 : helicopter ? 0.22 : 0.5;
        const range = helicopter ? (player ? 500 : 200) : 160;
        // a motorbike is a voice of its own (the sound of a car the player had doesn't carry over)
        this.motor(entity.bike ? entity.chassisPivot ?? entity : entity, kind, x, y + (helicopter ? 2.66 : 0.7), z, player ? motorboat ? entity.speed * 0.4 : entity.train ? 1.5 + 7 * load : Math.max(entity.speed, entity.spinSpeed || 0) : 0, load, entity.heading,
          false, player, seedAt(i), false, gain, range, verticalSpeed);
        // the player's cruiser or ambulance with its siren on (main.js toggleSiren): first of the sirens, never dropped
        // for traffic's; softer than a passing cruiser's from the follow view, softer still from inside
        if (player && entity.type === 'car' && entity.siren && entity.sirenKind !== 'beacon') {
          const siren = this.sirens.take(-1);
          if (siren) {
            writeMotor(siren, entity, 'siren', x, y + 1.2, z, entity.speed, 0, entity.heading, true, seedAt(i), false,
              this.controllers.viewInside ? 0.32 : 0.5, 200);
            siren.cabin = Boolean(this.controllers.viewInside);
          }
        }
      }
    }

    const ph = this.policeHeli;
    if (ph?.active) this.motor(ph, 'helicopter', ph.position.x, ph.position.y + 2.66, ph.position.z, ph.speed, 0.6, ph.heading,
      false, false, seedAt(997), false, 0.8, 700);
    this.streetVehicles(this.cars, elapsed, 100);
    this.streetVehicles(this.buses, elapsed, 1000);
    for (let i = 0; i < this.highwayCars.length; i++) {
      const car = this.highwayCars[i];
      // Lane ends sink into the road; a car sunk there isn't heard (by the ground under it: the town's ground runs
      // from below to far above the old street level at 0)
      if (!car.placed || car.y < groundHeight(car.x, car.z) - 0.5) continue;
      const d2 = this.distanceSq(car.x, car.y + 0.7, car.z);
      if (!Number.isFinite(d2) || d2 > MOTOR_RANGE * MOTOR_RANGE) continue;
      this.snapshot.traffic += (1 - d2 / (MOTOR_RANGE * MOTOR_RANGE)) * (0.2 + 0.8 * unit(car.v / 12));
      this.motor(car, carVoice(car.kind, car.engine), car.x, car.y + 0.7, car.z,
        car.v, roadLoad(car.v, car.acc, 1.6), car.yaw, false, false, seedAt(2000 + i), car.v < 0.5);
    }
    this.snapshot.traffic = unit(this.snapshot.traffic / 16);

    for (let i = 0; i < this.peds.length; i++) {
      const ped = this.peds[i];
      if (!ped.placed) continue;
      const t = (ped.x - ped.ax) * ped.ux + (ped.z - ped.az) * ped.uz;
      const y = groundHeight(ped.x, ped.z) + (ped.node && t > 2 && t < ped.len - 2 ? 0.012 : 0.22);
      this.person(ped, ped.x, y, ped.z, ped.v, true, ped.rig);
    }
    for (let i = 0; i < this.signalSites.length; i++) {
      const site = this.signalSites[i];
      const d2 = this.distanceSq(site.x, site.y, site.z);
      if (!Number.isFinite(d2) || d2 > SIGNAL_RANGE * SIGNAL_RANGE) continue;
      const item = this.signals.take(d2);
      if (!item) continue;
      item.id = site;
      item.x = site.x;
      item.y = site.y;
      item.z = site.z;
      item.walk = walkSignal(elapsed, site.isAvenue);
      item.seed = seedAt(10000 + i);
    }
    return this.snapshot;
  }
}

export { CityAudioSources };
