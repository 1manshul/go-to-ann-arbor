import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The repo has no package.json declaring `type: module`, so load this browser ES module from source as a data URL.
// This exercises the actual file without changing Node's interpretation of the rest of the repo's .js scripts.
const moduleSource = await readFile(new URL('./delivery-quests.js', import.meta.url), 'utf8');
const { DELIVERY_JOBS, createDeliveryQuests } = await import(
  `data:text/javascript;base64,${Buffer.from(moduleSource).toString('base64')}`
);
const mainSource = await readFile(new URL('./main.js', import.meta.url), 'utf8');
const mapSource = await readFile(new URL('./city-map.js', import.meta.url), 'utf8');
const htmlSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const cssSource = await readFile(new URL('../css/style.css', import.meta.url), 'utf8');
const markerSource = await readFile(new URL('./delivery-stop-marker.js', import.meta.url), 'utf8');

function makeStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
}

const KEY = 'test.delivery-quest';
const create = (storage = makeStorage()) => createDeliveryQuests({ storage, storageKey: KEY });
const saved = (jobId, stage) => JSON.stringify({ version: 1, jobId, stage });
const first = DELIVERY_JOBS[0];

test('exports six frozen jobs with frozen destinations and larger arrival radii', () => {
  assert.equal(DELIVERY_JOBS.length, 6);
  assert.equal(Object.isFrozen(DELIVERY_JOBS), true);
  assert.equal(new Set(DELIVERY_JOBS.map((job) => job.id)).size, 6);
  for (const job of DELIVERY_JOBS) {
    assert.equal(Object.isFrozen(job), true);
    assert.equal(Object.isFrozen(job.pickup), true);
    assert.equal(Object.isFrozen(job.dropoff), true);
    assert.ok(Math.hypot(job.pickup.x - job.dropoff.x, job.pickup.z - job.dropoff.z) >= 25);
    assert.equal(job.pickup.radius, 40);
    assert.equal(job.dropoff.radius, 40);
  }
  assert.deepEqual(DELIVERY_JOBS.slice(3).map((job) => job.id), [
    'gallup-to-campus', 'stadium-to-market', 'west-park-to-station'
  ]);
});

test('defaults omitted stop radii to 40 metres in injected job data', () => {
  const quests = createDeliveryQuests({
    storage: makeStorage(),
    storageKey: KEY,
    jobs: [{
      id: 'custom-route', title: 'Custom route',
      pickup: { name: 'Pickup', x: 0, z: 0 },
      dropoff: { name: 'Drop-off', x: 100, z: 0 }
    }]
  });
  assert.equal(quests.jobs[0].pickup.radius, 40);
  assert.equal(quests.jobs[0].dropoff.radius, 40);
});

test('starts a valid job and rejects unknown or overlapping starts without mutation', () => {
  const storage = makeStorage();
  const quests = create(storage);
  assert.equal(quests.stage, 'inactive');
  assert.deepEqual(quests.start('missing-job'), { ok: false, reason: 'unknown-job' });
  assert.deepEqual(quests.snapshot(), { stage: 'inactive', jobId: null });

  assert.deepEqual(quests.start(first.id), { ok: true, event: { type: 'started', jobId: first.id } });
  assert.equal(quests.stage, 'to-pickup');
  assert.equal(quests.activeJob, first);
  assert.deepEqual(quests.destination, { ...first.pickup, kind: 'pickup' });
  assert.equal(Object.isFrozen(quests.destination), true);
  assert.deepEqual(quests.start(DELIVERY_JOBS[1].id), { ok: false, reason: 'already-active' });
  assert.equal(JSON.parse(storage.values.get(KEY)).stage, 'to-pickup');

  const destination = quests.destination;
  assert.throws(() => { destination.x = 0; }, TypeError);
  assert.equal(quests.destination.x, first.pickup.x);
});

test('pickup uses horizontal distance, respects pause and radius boundary, and emits once', () => {
  const storage = makeStorage();
  const quests = create(storage);
  quests.start(first.id);
  const pickup = first.pickup;

  assert.equal(quests.update(null), null);
  assert.equal(quests.update({ x: NaN, z: pickup.z }), null);
  assert.equal(quests.update({ x: pickup.x, z: pickup.z }, { paused: true }), null);
  assert.equal(quests.stage, 'to-pickup');
  assert.equal(quests.update({ x: pickup.x + pickup.radius + 0.01, z: pickup.z }), null);

  const event = quests.update({ x: pickup.x + pickup.radius, y: 10000, z: pickup.z });
  assert.deepEqual(event, {
    type: 'picked-up', jobId: first.id, jobTitle: first.title,
    destination: { ...first.dropoff, kind: 'dropoff' }
  });
  assert.equal(quests.stage, 'to-dropoff');
  assert.equal(JSON.parse(storage.values.get(KEY)).stage, 'to-dropoff');
  assert.equal(quests.update({ x: pickup.x, z: pickup.z }), null);
  assert.equal(quests.update({ x: first.dropoff.x + first.dropoff.radius + 0.01, z: first.dropoff.z }), null);
});

test('delivery completes once, exposes complete, and removes persisted progress', () => {
  const storage = makeStorage();
  const quests = create(storage);
  quests.start(first.id);
  quests.update(first.pickup);

  const event = quests.update(first.dropoff);
  assert.deepEqual(event, { type: 'delivered', jobId: first.id, jobTitle: first.title });
  assert.equal(quests.stage, 'complete');
  assert.equal(quests.activeJob, first);
  assert.equal(quests.destination, null);
  assert.deepEqual(quests.snapshot(), { stage: 'complete', jobId: first.id });
  assert.equal(storage.values.has(KEY), false);
  assert.equal(quests.update(first.dropoff), null);

  assert.equal(quests.start(DELIVERY_JOBS[1].id).ok, true);
  assert.equal(quests.stage, 'to-pickup');
  assert.equal(quests.activeJob.id, DELIVERY_JOBS[1].id);
});

test('abandon clears either active stage and prevents later arrival transitions', () => {
  for (const advanceToDropoff of [false, true]) {
    const storage = makeStorage();
    const quests = create(storage);
    quests.start(first.id);
    if (advanceToDropoff) quests.update(first.pickup);
    const abandonedStageDestination = quests.destination;

    assert.deepEqual(quests.abandon(), { type: 'abandoned', jobId: first.id, jobTitle: first.title });
    assert.equal(quests.stage, 'inactive');
    assert.equal(quests.destination, null);
    assert.equal(storage.values.has(KEY), false);
    assert.equal(quests.abandon(), null);
    assert.equal(quests.update(abandonedStageDestination), null);
    assert.equal(quests.stage, 'inactive');
  }
});

test('reset clears active and completed state and persisted progress', () => {
  const storage = makeStorage();
  const quests = create(storage);
  quests.start(first.id);
  quests.reset();
  assert.deepEqual(quests.snapshot(), { stage: 'inactive', jobId: null });
  assert.equal(storage.values.has(KEY), false);

  quests.start(first.id);
  quests.update(first.pickup);
  quests.update(first.dropoff);
  quests.reset();
  assert.deepEqual(quests.snapshot(), { stage: 'inactive', jobId: null });
  assert.equal(storage.values.has(KEY), false);
});

test('restores valid active stages and independently handles multiple instances', () => {
  for (const stage of ['to-pickup', 'to-dropoff']) {
    const storage = makeStorage({ [KEY]: saved(first.id, stage) });
    const quests = create(storage);
    assert.equal(quests.stage, stage);
    assert.equal(quests.activeJob.id, first.id);
    assert.equal(quests.destination.kind, stage === 'to-pickup' ? 'pickup' : 'dropoff');
  }

  const storage = makeStorage();
  const a = create(storage);
  const b = create(storage);
  a.start(first.id);
  assert.equal(b.stage, 'inactive');
  assert.equal(b.start(DELIVERY_JOBS[1].id).ok, true);
  assert.equal(a.activeJob.id, first.id);
  assert.equal(b.activeJob.id, DELIVERY_JOBS[1].id);
});

test('invalid, malformed, completed, and unsupported saved values are removed', () => {
  const values = [
    '{not-json',
    'null',
    JSON.stringify({ version: 1, jobId: 'no-such-job', stage: 'to-pickup' }),
    saved(first.id, 'inactive'),
    saved(first.id, 'complete'),
    JSON.stringify({ version: 2, jobId: first.id, stage: 'to-pickup' }),
    JSON.stringify({ version: 1, jobId: first.id })
  ];

  for (const raw of values) {
    const storage = makeStorage({ [KEY]: raw });
    const quests = create(storage);
    assert.equal(quests.stage, 'inactive');
    assert.equal(quests.activeJob, null);
    assert.equal(storage.values.has(KEY), false);
  }
});

test('storage read, write, and remove errors do not break in-memory play', () => {
  const storage = {
    getItem() { throw new Error('read denied'); },
    setItem() { throw new Error('write denied'); },
    removeItem() { throw new Error('remove denied'); }
  };
  const quests = create(storage);

  assert.equal(quests.stage, 'inactive');
  assert.equal(quests.start(first.id).ok, true);
  assert.equal(quests.update(first.pickup).type, 'picked-up');
  assert.equal(quests.update(first.dropoff).type, 'delivered');
  assert.equal(quests.stage, 'complete');
  assert.equal(quests.start(first.id).ok, true);
  assert.equal(quests.abandon().type, 'abandoned');
});

test('main creates one quest instance and imports the Phase 1 module', () => {
  assert.match(mainSource, /import\s+\{\s*DELIVERY_JOBS,\s*createDeliveryQuests\s*\}\s+from\s+'\.\/delivery-quests\.js'/);
  assert.equal((mainSource.match(/const deliveryQuests = createDeliveryQuests\(\{ jobs:/g) || []).length, 1);
  assert.match(mainSource, /roadSideDeliveryJobs\(DELIVERY_JOBS, trafficSystem\.network\)/);
});

test('main updates player one after split state is resolved and pauses while split is drawn', () => {
  const playerUpdateAt = mainSource.indexOf('controllerManager.update(dt, elapsed');
  const splitResolvedAt = mainSource.indexOf('showSplit(split.on && two);');
  const questUpdateAt = mainSource.indexOf('deliveryQuests.update(controllerManager.getActiveEntity()?.position)');
  assert.ok(playerUpdateAt >= 0 && splitResolvedAt > playerUpdateAt && questUpdateAt > splitResolvedAt);

  const guardAt = mainSource.lastIndexOf('if (!split.drawn)', questUpdateAt);
  assert.ok(guardAt > splitResolvedAt && guardAt < questUpdateAt);
  assert.ok(!mainSource.slice(guardAt, questUpdateAt).includes('split.second.cm.getActiveEntity'));
});

test('main maps pickup and delivery events to brief notices', () => {
  assert.match(mainSource, /event\?\.type === 'picked-up'[\s\S]{0,160}showNotice\(`Parcel picked up · Next: \$\{event\.destination\.name\}`/);
  assert.match(mainSource, /event\?\.type === 'delivered'[\s\S]{0,80}showNotice\('Delivery complete'/);
});

test('delivery HUD markup provides a native picker, named controls, nav status, and live announcements', () => {
  assert.match(htmlSource, /<button id="btn-deliveries"[^>]*popovertarget="deliveries-popover"[^>]*aria-label="Deliveries"/);
  assert.match(htmlSource, /<div id="deliveries-popover"[^>]*popover[^>]*role="region" aria-label="Delivery quests"/);
  assert.match(htmlSource, /id="delivery-job-list" class="delivery-job-list"/);
  assert.match(htmlSource, /id="delivery-nav" class="delivery-nav" hidden aria-label="Delivery navigation"/);
  assert.match(htmlSource, /id="delivery-arrow"[^>]*aria-hidden="true"/);
  assert.match(htmlSource, /id="delivery-announcement"[^>]*aria-live="polite"/);
});

test('delivery menu builds safe job buttons and connects start, abandon, and choose-another actions', () => {
  assert.match(mainSource, /for \(const job of deliveryQuests\.jobs\)/);
  assert.match(mainSource, /name\.textContent = job\.title/);
  assert.match(mainSource, /details\.textContent = `\$\{job\.pickup\.name\} → \$\{job\.dropoff\.name\}`/);
  assert.match(mainSource, /button\.setAttribute\('aria-label', `\$\{job\.title\}: pickup at \$\{job\.pickup\.name\}, deliver to \$\{job\.dropoff\.name\}`\)/);
  assert.match(mainSource, /deliveryQuests\.start\(jobId\)/);
  assert.match(mainSource, /deliveryQuests\.abandon\(\)/);
  assert.match(mainSource, /dataset\.deliveryAction === 'choose-another'/);
  assert.match(mainSource, /closePopovers\(\);\s*deliveryButton\?\.focus\(\)/);
  assert.match(mainSource, /deliveryMenuList\.querySelector\('\[data-delivery-job\]'\)\?\.focus\(\)/);
  assert.match(mainSource, /announceDelivery\(`Delivery accepted:/);
  assert.match(mainSource, /announceDelivery\(`Delivery abandoned:/);
});

test('navigation HUD follows active stage, computes screen-relative direction and direct distance', () => {
  assert.match(mainSource, /deliveryNav\.hidden = !active \|\| split\.drawn/);
  assert.match(mainSource, /deliveryStageEl\.textContent = stage === 'to-pickup' \? 'Pickup' : 'Deliver'/);
  assert.match(mainSource, /deliveryTargetEl\.textContent = destination\.name/);
  assert.match(mainSource, /const distance = Math\.hypot\(dx, dz\)/);
  assert.match(mainSource, /Math\.atan2\(viewX, viewZ\)/);
  assert.match(mainSource, /Math\.atan2\(dx, dz\)/);
  assert.match(mainSource, /Math\.atan2\(Math\.sin\(targetYaw - viewYaw\), Math\.cos\(targetYaw - viewYaw\)\)/);
  assert.match(mainSource, /formatDeliveryDistance\(distance\)/);
  assert.match(mainSource, /metres \/ mile\)\.toFixed\(1\)/);
  assert.match(mainSource, /metres \* 3\.28084/);
  assert.match(mainSource, /deliveryNav\.style\.setProperty\('--delivery-arrow-angle'/);
});

test('delivery HUD refreshes after quest transitions, preserves map projection, and hides cleanly', () => {
  const questUpdateAt = mainSource.indexOf('deliveryQuests.update(controllerManager.getActiveEntity()?.position)');
  const hudUpdateAt = mainSource.indexOf('renderDeliveryHud();', questUpdateAt);
  const mapDestinationAt = mainSource.indexOf('mapSystem.setQuestDestination?.(split.drawn ? null : deliveryQuests.destination)');
  assert.ok(questUpdateAt >= 0 && hudUpdateAt > questUpdateAt && mapDestinationAt > hudUpdateAt);
  assert.match(mainSource, /if \(on && deliveryPopover\?\.matches\(':popover-open'\)\) deliveryPopover\.hidePopover\(\)/);
  assert.match(cssSource, /body\.split \.delivery-nav,[\s\S]*body\.split #deliveries-popover \{ display: none; \}/);
  assert.match(cssSource, /body\.hud-minimized \.delivery-nav \{ display: none; \}/);
  assert.match(cssSource, /body\.hud-minimized \.toolbar > :not\(#btn-toggle-hud\)/);
  assert.match(cssSource, /\.delivery-nav \{[\s\S]*pointer-events: none;/);
  assert.match(mainSource, /announceDelivery\(`Parcel picked up\. Deliver to/);
  assert.match(mainSource, /announceDelivery\(`Delivery complete:/);
});

test('world marker scales to the configured radius, uses depth testing, and clears with quest lifecycle', () => {
  assert.match(markerSource, /new THREE\.RingGeometry\(0\.985, 1, 128\)/);
  assert.match(markerSource, /depthTest: true/);
  assert.match(markerSource, /zone\.scale\.set\(destination\.radius, 1, destination\.radius\)/);
  assert.match(markerSource, /const color = destination\.kind === 'pickup' \? PICKUP_COLOR : DROPOFF_COLOR/);
  assert.match(markerSource, /group\.position\.set\(destination\.x, surfaceY \+ SURFACE_OFFSET, destination\.z\)/);
  assert.match(markerSource, /function clear\(\)[\s\S]*group\.visible = false/);
  assert.match(markerSource, /function dispose\(\)[\s\S]*child\.geometry\?\.dispose\(\)[\s\S]*child\.material\?\.dispose\(\)/);

  assert.match(mainSource, /createDeliveryStopMarker\(\)/);
  assert.match(mainSource, /deliveryStopMarker\.clear\(\)/);
  assert.match(mainSource, /deliveryStopMarker\.update\(deliveryDestination,[\s\S]{0,180}groundHeight\(deliveryDestination\.x, deliveryDestination\.z\)/);
  assert.match(mainSource, /const deliveryDestination = split\.drawn \? null : deliveryQuests\.destination/);
});

test('main resets quests with the game without mixing them into player-position saves', () => {
  const resetAt = mainSource.indexOf('function resetGame()');
  const saveStateAt = mainSource.indexOf('function savePlayerState()');
  assert.ok(resetAt >= 0 && saveStateAt >= 0 && resetAt > saveStateAt);
  const resetBody = mainSource.slice(resetAt, mainSource.indexOf('\n  }', resetAt));
  assert.match(resetBody, /deliveryQuests\.reset\(\)/);

  const saveBodyEnd = mainSource.indexOf('\n  const keptCamera', saveStateAt);
  const saveBody = mainSource.slice(saveStateAt, saveBodyEnd);
  assert.doesNotMatch(saveBody, /deliveryQuests|delivery-quest/);
});

test('map quest destination is validated and cached independently of manual waypoints', () => {
  const setterAt = mapSource.indexOf('setQuestDestination(destination)');
  const setterEnd = mapSource.indexOf('\n  setPursuer(', setterAt);
  assert.ok(setterAt >= 0 && setterEnd > setterAt);
  const setter = mapSource.slice(setterAt, setterEnd);
  assert.match(setter, /Number\.isFinite\(destination\.x\)/);
  assert.match(setter, /Number\.isFinite\(destination\.z\)/);
  assert.match(setter, /destination\.kind === 'pickup' \|\| destination\.kind === 'dropoff'/);
  assert.match(setter, /JSON\.stringify\(\[next\.kind, next\.name, next\.x, next\.z\]\)/);
  assert.match(setter, /this\.questRoute = null/);
  assert.doesNotMatch(setter, /this\.waypoint\s*=/);

  const routeAt = mapSource.indexOf('questRouteFor(r, x, z)');
  const routeEnd = mapSource.indexOf('\n  // Lamp: another player\'s radar', routeAt);
  const route = mapSource.slice(routeAt, routeEnd);
  assert.match(route, /r\.questRoute/);
  assert.match(route, /findRoute\(x, z, destination\.x, destination\.z\)/);
  assert.match(route, /Math\.hypot\(x - c\.x, z - c\.z\) < 15/);
  assert.doesNotMatch(route, /r\.route\s*=/);
});

test('map renders dashed cyan quest routing and a distinct marker on primary and full maps', () => {
  const routeAt = mapSource.indexOf('function drawQuestRoute(');
  const routeEnd = mapSource.indexOf('\n}', routeAt);
  const questRoute = mapSource.slice(routeAt, routeEnd);
  assert.match(questRoute, /ctx\.setLineDash\(\[6, 4\]\)/);
  assert.match(questRoute, /ctx\.strokeStyle = MAP\.search/);

  const miniAt = mapSource.indexOf('renderMinimap(r = this)');
  const fullAt = mapSource.indexOf('renderFullMap() {', miniAt);
  const minimap = mapSource.slice(miniAt, fullAt);
  const fullMap = mapSource.slice(fullAt, mapSource.indexOf('drawOverview(ctx, v, ent)', fullAt));
  assert.match(minimap, /r === this && this\.questDestination/);
  assert.match(minimap, /drawQuestRoute\(ctx, this\.questRouteFor\(r, px, pz\)/);
  assert.match(minimap, /drawQuestWaypoint\(ctx, qx, qy, 5/);
  assert.match(fullMap, /drawQuestRoute\(ctx, this\.questRouteFor\(this, ent\.position\.x, ent\.position\.z\)/);
  assert.match(fullMap, /drawQuestWaypoint\(ctx, toX\(this\.questDestination\.x\)/);
});

test('main supplies the quest destination before each map update and clears it in split screen', () => {
  const setterAt = mainSource.indexOf('mapSystem.setQuestDestination?.(split.drawn ? null : deliveryQuests.destination)');
  const updateAt = mainSource.indexOf('mapSystem.update();', setterAt);
  assert.ok(setterAt >= 0 && updateAt > setterAt);
});

