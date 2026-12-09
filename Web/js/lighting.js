import * as THREE from 'three/webgpu';
import {
  Fn,
  float,
  vec3,
  vec4,
  uniform,
  mix,
  fog,
  pmremTexture,
  positionWorld,
  cameraPosition,
  length,
  normalize,
  max,
  exp,
  abs,
  select,
  min
} from 'three/tsl';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';

const UNDER_TINT = new THREE.Color(0.32, 0.55, 0.46);
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightNode } from 'three/addons/lights/SunLightNode.js';
import { installShadowCadence } from './shadow-cadence.js';
import { cityUniforms } from './tsl-materials.js';
import { groundHeight } from './terrain.js';
import { hot } from '../lamp-game.js';
import { TIER } from './device-tier.js';
import { weatherPreset } from './weather.js';
import { setClockPreset } from './game-clock.js';

// Lamp: the lighting systems made, kept through a change of this file (lamp-game.js, "Changes while it's played"), so
// a new TIME_PRESETS is put on the sky at once (the end of this file).
const live = hot(import.meta);
const systems = (live.data.systems ??= new Set());

// Atmospheric sky, environment lighting, sunlight and time-of-day presets.

// Directions in the city's frame: x east, z south. Over Ann Arbor the sun and moon cross the southern sky, so the fixed
// looks are lit from there: midday nearly due south, golden hour and twilight low in the west-south-west, the night's
// moonlight high in the south-west
const TIME_PRESETS = {
  golden: {
    id: 'golden',
    sunDir: new THREE.Vector3(-0.75, 0.58, 0.31).normalize(),
    sunColor: 0xffca92,
    sunIntensity: 5.8,
    hemiSky: 0x9abbe6,
    hemiGround: 0xc88a62, // Warm terracotta / limestone upward canyon bounce
    hemiIntensity: 1.75,
    skyTop: 0x2c568c,
    skyHorizon: 0xebd1b5,
    fogColor: 0xdcc5ae,
    fogDensity: 0.00024,
    interiorGlow: 0.48,
    roadWetness: 0.28,
    envIntensity: 0.54,
    canyonBounce: 0.52,
    turbidity: 8.0,
    rayleigh: 2.8,
    mieCoefficient: 0.008,
    mieDirectionalG: 0.88,
    cloudCoverage: 0.36,
    cloudDensity: 0.38,
    skyExposure: 0.148,
    nightFactor: 0.0
  },
  midday: {
    id: 'midday',
    sunDir: new THREE.Vector3(-0.10, 0.82, 0.56).normalize(),
    sunColor: 0xfff5e8,
    // the sun carries the day and the sky's fill is the baked sky's (envIntensity) more than the hemisphere's: with both
    // at full the shade sat only ~1.5 stops under the sun and the whole street read flat and washed out
    sunIntensity: 6.3,
    // (Lamp: the shade under the street trees lit more and less blue: midday's tree shadow on the asphalt read near
    // navy, three stops under the sun, where the town's shaded streets are a mid grey a stop and a half under it)
    hemiSky: 0xdcdedf,
    hemiGround: 0xb89678, // Warm sunlit masonry & pavement bounce
    hemiIntensity: 2.0,
    skyTop: 0x3468a8,
    skyHorizon: 0xd6e3ee,
    fogColor: 0xcfdbe6,
    fogDensity: 0.00026,
    interiorGlow: 0.24,
    roadWetness: 0.08,
    envIntensity: 0.45,
    canyonBounce: 0.58,
    turbidity: 4.6, // a Michigan summer's light haze: the sky pales toward the horizon without going white
    rayleigh: 2.0,
    mieCoefficient: 0.0055,
    mieDirectionalG: 0.86,
    cloudCoverage: 0.32,
    cloudDensity: 0.35,
    skyExposure: 0.142,
    nightFactor: 0.0
  },
  twilight: {
    id: 'twilight',
    // the sun just down: what lights the streets is the west's cool afterglow, low and faint, not a sunset on the
    // facades under a dark sky
    sunDir: new THREE.Vector3(-0.92, 0.08, 0.34).normalize(),
    sunColor: 0xa9b6e6,
    sunIntensity: 0.5,
    // the sky's own sun higher than the light's, so the sky keeps its blue overhead and its glow low in the west
    // (with the sun's true 5 degrees the sky model goes nearly black)
    skySunDir: new THREE.Vector3(-0.87, 0.36, 0.32).normalize(),
    hemiSky: 0x5a7cc4,
    hemiGround: 0x5e4c50,
    hemiIntensity: 1.15, // the sky's blue light is what's left on the streets
    skyTop: 0x102248,
    skyHorizon: 0xb86b6c,
    fogColor: 0x353c58,
    fogDensity: 0.00032,
    interiorGlow: 1.25,
    roadWetness: 0.1, // dry unless it has rained (weather.js wets the roads under "Now")
    envIntensity: 0.3,
    canyonBounce: 0.32,
    turbidity: 9.5,
    rayleigh: 3.4,
    mieCoefficient: 0.010,
    mieDirectionalG: 0.90,
    cloudCoverage: 0.40,
    cloudDensity: 0.42,
    skyExposure: 0.1,
    nightFactor: 0.5
  },
  midnight: {
    id: 'midnight',
    sunDir: new THREE.Vector3(-0.42, 0.68, 0.60).normalize(), // moon.js DIR follows this
    sunColor: 0x8cb0e8,
    sunIntensity: 2.1, // Lamp: a brighter moon (night was too dark)
    hemiSky: 0x3a5486,
    hemiGround: 0x4a3e46,
    hemiIntensity: 1.9, // Lamp: brighter fill (the game was too dark)
    skyTop: 0x060c1a,
    skyHorizon: 0x243858,
    fogColor: 0x0c1424,
    fogDensity: 0.00036,
    interiorGlow: 1.55,
    roadWetness: 0.62,
    envIntensity: 0.45,
    canyonBounce: 0.18,
    turbidity: 4.0,
    rayleigh: 1.5,
    mieCoefficient: 0.004,
    mieDirectionalG: 0.80,
    cloudCoverage: 0.22,
    cloudDensity: 0.25,
    skyExposure: 0.022,
    nightFactor: 0.86
  }
};

// ---------------------------------------------------------------------------------------------------------------------
// The real sun over Ann Arbor, worked out here (no network): where it is now, and when it rises and sets today
// ---------------------------------------------------------------------------------------------------------------------
const LAT = 42.2808, LON = -83.7430;
const RAD = Math.PI / 180;

// Altitude and azimuth (degrees; azimuth clockwise from north) of the sun at a moment (ms since 1970)
function sunPosition(ms) {
  const d = ms / 864e5 + 2440587.5 - 2451545.0; // days since J2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const lambda = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
  const eps = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * d) * 15;
  const h = ((gmst + LON) * RAD - ra);
  const phi = LAT * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(h));
  const az = Math.atan2(-Math.cos(dec) * Math.sin(h), Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.cos(h) * Math.sin(phi));
  return { alt: alt / RAD, az: ((az / RAD) + 360) % 360 };
}

// Today's sunrise and sunset in Ann Arbor (ms), found where the sun's top edge crosses the horizon
function sunTimes(ms) {
  const local = new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/Detroit' });
  // local midnight, near enough: start at 4:00 UTC (midnight EDT / 23:00 EST) and search 26 hours
  const [m, day, y] = local.split('/').map(Number);
  const start = Date.UTC(y, m - 1, day, 4);
  const out = {};
  let prev = sunPosition(start).alt + 0.833;
  for (let t = start + 6e4 * 5; t < start + 26 * 36e5; t += 6e4 * 5) {
    const a = sunPosition(t).alt + 0.833;
    if (prev < 0 && a >= 0 && !out.rise) out.rise = t - 6e4 * 5 * (a / (a - prev));
    if (prev >= 0 && a < 0 && out.rise && !out.set) out.set = t - 6e4 * 5 * (a / (a - prev));
    prev = a;
  }
  return out;
}

// The look for the sun at `alt` degrees: the presets blended by how high it is, lit from where it really is
const STOPS = [[-10, 'midnight'], [-2, 'twilight'], [6, 'golden'], [25, 'midday']];
const mixColor = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
function presetForSun({ alt, az }) {
  let lo = STOPS[0], hi = STOPS[0];
  for (let i = 0; i < STOPS.length; i++) {
    if (alt >= STOPS[i][0]) { lo = STOPS[i]; hi = STOPS[Math.min(i + 1, STOPS.length - 1)]; }
  }
  const t = hi === lo ? 0 : Math.min(1, Math.max(0, (alt - lo[0]) / (hi[0] - lo[0])));
  const a = TIME_PRESETS[lo[1]], b = TIME_PRESETS[hi[1]];
  // (and the color grade blended between the two looks, as the rest is: post-processing.js applyPreset)
  const p = { id: 'now', look: t < 0.5 ? a.id : b.id, lookBlend: [a.id, b.id, t] };
  for (const k of Object.keys(a)) {
    if (k === 'id' || k === 'sunDir' || k === 'skySunDir') continue;
    p[k] = /Color|^hemi(Sky|Ground)$|^sky(Top|Horizon)$/.test(k) ? mixColor(a[k], b[k], t) : a[k] + (b[k] - a[k]) * t;
  }
  // the sun from its real bearing, kept a little above the horizon so it still lights the streets; under the
  // horizon the light turns into the moon's (the night preset's), high in the south-west
  const lit = Math.max(alt, 9) * RAD, bearing = az * RAD;
  const sun = new THREE.Vector3(Math.sin(bearing) * Math.cos(lit), Math.sin(lit), -Math.cos(bearing) * Math.cos(lit));
  const night = Math.min(1, Math.max(0, (-alt - 2) / 8));
  p.sunDir = sun.lerp(TIME_PRESETS.midnight.sunDir, night).normalize();
  // the sky is lit from the same raised sun as the streets: the sky model with its sun at the true height, a degree or
  // two up before sunset, went nearly black overhead and darkened the whole city through its reflections. Its disc
  // is gone once the real sun is down (applyPreset), so it doesn't hang in the sky after sunset
  p.skySunDir = p.sunDir.clone();
  p.sunDown = alt < -1;
  return p;
}

// How far the baked sky `b` is from the sky preset `p` asks for: 1 is just enough to bake again
const _sunDir = new THREE.Vector3();
const STEP = Math.log(1.35);
const ratio = (x, y) => Math.abs(Math.log(Math.max(x, 1e-3) / Math.max(y, 1e-3))) / STEP;
function skyMoved(b, p) {
  if (!b || b.id !== p.id) return Infinity;
  const day = 1 - Math.max(b.nightFactor, p.nightFactor);
  const turned = b.skySunDir.angleTo(_sunDir.copy(p.skySunDir || p.sunDir).normalize()) / (5 * RAD);
  return Math.max(
    turned * day * day,
    Math.abs(p.nightFactor - b.nightFactor) / 0.12,
    Math.abs(p.cloudCoverage - b.cloudCoverage) / 0.1,
    Math.abs(p.cloudDensity - b.cloudDensity) / 0.1,
    ratio(p.skyExposure, b.skyExposure),
    ratio(p.turbidity, b.turbidity),
    ratio(p.rayleigh, b.rayleigh),
    ratio(p.mieCoefficient, b.mieCoefficient),
    ratio(p.mieDirectionalG, b.mieDirectionalG)
  );
}

// A change of time of day, `t` (eased) of the way from the preset shown `a` to `b`: colors and amounts mixed, the sky's
// exposure on a log scale (0.02 at night to over 1 by day), the sun moved along the sky. Where the light swings a long
// way (the sun to the moon) it fades out and back in rather than sweeping every shadow round the streets
const COLOR_KEY = /Color|^hemi(Sky|Ground)$|^sky(Top|Horizon)$/;
function slerpDir(a, b, t) {
  const angle = a.angleTo(b), s = Math.sin(angle);
  if (s < 1e-4) return (t < 0.5 ? a : b).clone();
  return a.clone().multiplyScalar(Math.sin((1 - t) * angle) / s).addScaledVector(b, Math.sin(t * angle) / s);
}
function blendPresets(a, b, t) {
  const out = { ...(t < 0.5 ? a : b), id: b.id, look: b.look, lookBlend: b.lookBlend };
  for (const k of Object.keys(b)) {
    const x = a[k], y = b[k];
    if (typeof y !== 'number' || typeof x !== 'number') continue;
    out[k] = COLOR_KEY.test(k) ? mixColor(x, y, t) : k === 'skyExposure' ? x * Math.pow(y / x, t) : x + (y - x) * t;
  }
  const da = a.sunDir.clone().normalize(), db = b.sunDir.clone().normalize();
  if (da.angleTo(db) > 50 * RAD) {
    out.sunDir = t < 0.5 ? da : db;
    out.sunIntensity = (t < 0.5 ? a : b).sunIntensity * Math.abs(1 - 2 * t);
  } else out.sunDir = slerpDir(da, db, t);
  out.skySunDir = slerpDir((a.skySunDir || a.sunDir).clone().normalize(), (b.skySunDir || b.sunDir).clone().normalize(), t);
  return out;
}

class LightingSystem {
  // Lamp: the kept part it belongs to was built again (main.js). While the part is kept, so is this.
  release() { systems.delete(this); }

  constructor(scene, renderer = null) {
    systems.add(this);
    this.scene = scene;
    this.activePresetId = 'golden';

    // Register SunLight with either supported Three.js light-node API.
    if (SunLight.registerNode) {
      SunLight.registerNode(SunLightNode);
    } else if (renderer && renderer.library) {
      renderer.library.addLight(SunLightNode, SunLight);
    }

    this.scene.fog = new THREE.FogExp2(0xdcc5ae, 0.00024);
    // Leave scene.background = null because SkyMesh renders the 360° sky dome, and setting
    // a THREE.Color on scene.background sets forceClear=true in WebGPURenderer's Background.update,
    // which would otherwise clear Cascade 0 when rendering Cascade 1 in SunShadowNode!
    this.scene.background = null;

    // Physical Preetham SkyMesh + Beer-Powder Clouds (from three/addons/objects/SkyMesh.js). Its unit box must contain
    // the camera wherever it flies over the 1:1 countryside (the town alone is about 7 km across; it renders at the far plane
    // whatever its size)
    this.sky = new SkyMesh();
    this.sky.scale.setScalar(200000);
    this.sky.turbidity.value = 8.0;
    this.sky.rayleigh.value = 2.8;
    this.sky.mieCoefficient.value = 0.008;
    this.sky.mieDirectionalG.value = 0.88;
    this.sky.cloudScale.value = 0.00018;
    this.sky.cloudSpeed.value = 0.000015;
    this.sky.cloudCoverage.value = 0.36;
    this.sky.cloudDensity.value = 0.38;
    this.sky.cloudElevation.value = 0.52;

    // Calibrate SkyMesh raw radiance (EE=1000 * 0.04) into standard exposure=1.0 HDR range
    this.uSkyExposure = uniform(0.148);
    this.uNightFactor = uniform(0.0);
    this.uNightSkyColor = uniform(new THREE.Color(0x0b1528));
    const rawSkyNode = this.sky.material.colorNode;
    this.sky.material.colorNode = Fn(() => {
      const raw = rawSkyNode;
      const dayCol = raw.rgb.mul(this.uSkyExposure);
      const finalSky = mix(dayCol, this.uNightSkyColor, this.uNightFactor);
      return vec4(finalSky, float(1.0));
    })();

    // In reversedDepthBuffer mode ([1..0]), camera.far is z = 0.0 (whereas SkyMesh defaults to z = w)
    if (renderer && renderer.reversedDepthBuffer) {
      const rawSkyVertexNode = this.sky.material.vertexNode;
      this.sky.material.vertexNode = Fn(() => {
        const pos = rawSkyVertexNode.toVar();
        pos.z.assign(0.0);
        return pos;
      })();
    }

    // drawn after the rest of the opaque city (it sits at the far plane and writes no depth): the depth test then skips
    // its scattering and clouds wherever buildings, trees and ground already cover the sky
    this.sky.renderOrder = 1000;
    this.scene.add(this.sky);

    // Reuse the environment scene and PMREM generator when the lighting preset changes.
    this.pmremGenerator = renderer ? new THREE.PMREMGenerator(renderer) : null;
    this.envScene = new THREE.Scene();
    this.envRenderTarget = null;

    // Two-cascade sunlight points from its position toward the origin; no target object is needed.
    this.sunLight = new SunLight(0xffca92, 5.8);
    this.sunLight.position.copy(TIME_PRESETS.golden.sunDir);
    this.sunLight.castShadow = true;
    // its far cascade drawn every other frame (shadow-cadence.js)
    installShadowCadence();
    // Two cascades share an atlas: use 1536px tiles for fast shadow passes without pegging the GPU.
    const tile = TIER.shadowTile || 1536;
    this.sunLight.shadow.mapSize.set(tile, tile);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 200;
    // Suppress shadow acne along the surface normal in world units
    // so short casters like cars, curbs, tree trunks, and pedestrians keep crisp contact shadows
    this.sunLight.shadow.normalBias = 0.05;
    this.scene.add(this.sunLight);

    // Subtle Hemisphere Sky + Warm Terracotta/Limestone Ground Bounce Fill
    // (Kept intentionally lower than sunLight so urban canyon shadows remain deep and crisp)
    this.hemiLight = new THREE.HemisphereLight(0x9abbe6, 0xc88a62, 1.05);
    this.hemiLight.position.set(0, 300, 0);
    this.scene.add(this.hemiLight);

    this.applyPreset('golden');

    // Sky-matched aerial perspective (replaces the flat FogExp2 colour): distant surfaces fade into the baked sky
    // radiance just above the horizon in their view direction (sun glow included), through an exponential haze layer
    // so helicopter / observatory views stay clearer than the horizon.
    this.uFogDensity = uniform(TIME_PRESETS.golden.fogDensity);
    this.uFogHeight = uniform(900.0);
    // under the river (set each frame by main.js): 0 above the water, 1 with the camera under it
    this.uUnder = uniform(0.0);
    this.uUnderColor = uniform(new THREE.Color(0x1d3a33));
    if (this.envRenderTarget) this.scene.fogNode = this.createAerialFogNode();
  }

  createAerialFogNode() {
    const toFrag = positionWorld.sub(cameraPosition);
    const dist = length(toFrag);
    const dir = toFrag.div(max(dist, 0.001));
    const horizonDir = normalize(vec3(dir.x, max(dir.y, 0.015), dir.z));
    const skyColor = pmremTexture(this.envRenderTarget.texture, horizonDir, float(0.0)).rgb;
    // Mean haze density exp(-y / H) along the ray between the fragment and the camera
    const H = this.uFogHeight;
    const ya = max(positionWorld.y, 0.0);
    const yb = max(cameraPosition.y, 0.0);
    const dy = yb.sub(ya);
    const ea = exp(ya.div(H).negate());
    const eb = exp(yb.div(H).negate());
    const meanDensity = select(abs(dy).greaterThan(1.0), ea.sub(eb).mul(H).div(dy), ea);
    const tau = this.uFogDensity.mul(dist).mul(meanDensity);
    // under the water the Huron's murk closes in within a few metres, greener near, darker deep
    const murk = min(float(1.0), float(0.85).mul(float(1.0).sub(exp(dist.mul(-0.018)))));
    const air = float(1.0).sub(exp(tau.mul(tau).negate()));
    return fog(mix(skyColor, this.uUnderColor, this.uUnder), mix(air, murk, this.uUnder));
  }

  bakeEnvironmentMap() {
    if (!this.pmremGenerator) return;
    // Bake physical SkyMesh (without solar disc) into scene.environment for realistic canyon IBL.
    // Reuses a single RenderTarget so texture identity never changes.
    this.sky.showSunDisc.value = 0;
    this.envScene.add(this.sky);
    this.envRenderTarget = this.pmremGenerator.fromScene(this.envScene, 0, 0.1, 100, {
      renderTarget: this.envRenderTarget
    });
    this.scene.environment = this.envRenderTarget.texture;
    this.sky.showSunDisc.value = this.sunDisc ?? 1;
    this.scene.add(this.sky);
  }

  // `seconds`: a change of time of day the player made, blended from what is shown over that long (update())
  applyPreset(presetId, force = false, seconds = 0) {
    // (Burton Tower's clock and bells keep the time shown: game-clock.js)
    setClockPreset(presetId === 'now' ? 'now' : TIME_PRESETS[presetId] ? presetId : 'golden');
    // Lamp: "Now" is Ann Arbor's real sky, with its weather (weather.js) on it
    const p = presetId === 'now' ? weatherPreset(presetForSun(sunPosition(Date.now())), this.weather)
      : TIME_PRESETS[presetId] || TIME_PRESETS.golden;
    if (!force && this.activePresetId === p.id && this.envRenderTarget !== null) {
      return;
    }
    this.activePresetId = p.id;
    // the color grade and the night sounds follow the preset nearest to it
    this.lookId = p.look || p.id;
    this.lookBlend = p.lookBlend || null;
    if (seconds > 0 && this.shown && this.envRenderTarget) {
      this.transition = { from: this.shown, to: p, start: performance.now(), seconds, baked: -Infinity };
      return;
    }
    this.transition = null;
    this.put(p);
  }

  // Put preset `p` on the city. `bake`: true or false to bake the sky's reflections or not, left out to bake only once
  // the sky has moved enough to see
  put(p, bake) {
    this.shown = p;
    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.sunLight.position.copy(p.sunDir);
    this.sunLight.updateMatrixWorld();

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    this.scene.fog.color.setHex(p.fogColor);
    this.scene.fog.density = p.fogDensity;
    if (this.uFogDensity) this.uFogDensity.value = p.fogDensity;
    // the river's murk lit as the sky is: the haze's colour through green-brown water
    if (this.uUnderColor) this.uUnderColor.value.setHex(p.fogColor).multiply(UNDER_TINT);

    // Update physical Preetham SkyMesh uniforms
    this.sky.turbidity.value = p.turbidity;
    this.sky.rayleigh.value = p.rayleigh;
    this.sky.mieCoefficient.value = p.mieCoefficient;
    this.sky.mieDirectionalG.value = p.mieDirectionalG;
    this.sky.cloudCoverage.value = p.cloudCoverage;
    this.sky.cloudDensity.value = p.cloudDensity;
    // the sky's sun where the sun really is under "Now" (the light keeps its floor above the horizon: presetForSun)
    this.sky.sunPosition.value.copy(p.skySunDir || p.sunDir);
    this.uSkyExposure.value = p.skyExposure;
    this.uNightFactor.value = p.nightFactor;
    // once night has come in, the sky's own sun disc would shine through the night color as a bright, always full
    // moon where the moonlight comes from: the only moon then is moon.js's, in its real phase (none at new moon).
    // Under "Now" the disc goes as the real sun sets
    this.sunDisc = p.nightFactor > 0.3 || p.sunDown ? 0 : 1;
    this.sky.showSunDisc.value = this.sunDisc;

    cityUniforms.uSunColor.value.setHex(p.sunColor);
    cityUniforms.uSkyTopColor.value.setHex(p.skyTop);
    cityUniforms.uSkyHorizonColor.value.setHex(p.skyHorizon);
    cityUniforms.uSkySunDir.value.copy(p.sunDir);
    cityUniforms.uInteriorGlow.value = p.interiorGlow;
    cityUniforms.uRoadWetness.value = p.roadWetness;
    cityUniforms.uCanyonBounce.value = p.canyonBounce;

    this.scene.environmentIntensity = p.envIntensity;
    // Lamp: the sky's reflections are baked again only when the sky has changed enough to see: "Now" is put on again
    // every minute, and a bake is a stall (on the Xbox, part of a 180-290 ms one). One measure of how far the sky has
    // moved since the last bake, against a single tolerance, so the fields stepping at their own moments around sunset
    // don't each set off a bake: the sun's bearing (5 degrees, about 20 minutes; it counts less as night takes over the
    // sky, since the night color covers it), how far night has come in, and the relative change of the sky's
    // brightness, clouds and air. About three bakes an hour by day and at most six in the hour of sunset
    if (bake ?? (this.envRenderTarget === null || skyMoved(this.baked, p) >= 1)) {
      this.baked = { ...p, sunDir: p.sunDir.clone().normalize(), skySunDir: (p.skySunDir || p.sunDir).clone().normalize() };
      this.bakeEnvironmentMap();
    }
  }

  update(focusPos) {
    if (this.transition) {
      // eased in and out. A bake of the sky's reflections takes a few ms of the GPU's time: during a change it's baked
      // 15 times a second, and on arrival
      const tr = this.transition, now = performance.now();
      const t = Math.min(1, (now - tr.start) / (tr.seconds * 1000));
      const bake = t >= 1 || now - tr.baked >= 1000 / 15;
      if (bake) tr.baked = now;
      if (t >= 1) this.transition = null;
      this.put(t >= 1 ? tr.to : blendPresets(tr.from, tr.to, t * t * (3 - 2 * t)), bake);
    }
    // SunLightShadow automatically fits & texel-snaps its 2 cascades to the view camera frustum
    // every frame inside SunShadowNode.renderShadow(), splitting [near, far] halfway between a uniform and a
    // logarithmic split (the near cascade ends at ~far / 4). Keep far at 200 m at street level so the near cascade
    // stays sharp with 1536px tiles, and expand it with altitude (helicopter / observatory) so shadows reach down to street level.
    // Lamp: altitude above the ground under the camera (terrain.js)
    const altitude = focusPos && Number.isFinite(focusPos.y) ? Math.max(0, focusPos.y - groundHeight(focusPos.x, focusPos.z)) : 0;
    const near = TIER.shadowFar || 200; // (an Xbox: 140 m, device-tier.js)
    this.sunLight.shadow.camera.far = Math.max(near, Math.min(560, near - 20 + altitude * 1.5));
  }
}

// Lamp: a change to the time presets or how they're put on the city goes into the running city, at the time of day the
// player is in; one to what the constructor built (the sun, the sky, the fog's shader) opens the page again.
live.accept((next, { changed }) => {
  if (changed.some((name) => /\.(createAerialFogNode)$/.test(name))) return false;
  for (const system of systems) { system.baked = null; system.applyPreset(system.activePresetId, true); }
});

export { LightingSystem, sunPosition, sunTimes };
