import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The repo has no package.json declaring `type: module`, so load this browser ES module from source as a data URL.
// This exercises the actual file without changing Node's interpretation of the rest of the repo's .js scripts.
const moduleSource = await readFile(new URL('./delivery-quests.js', import.meta.url), 'utf8');
const { DELIVERY_JOBS, createDeliveryQuests } = await import(
  `data:text/javascript;base64,${Buffer.from(moduleSource).toString('base64')}`
);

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

test('exports three frozen jobs with frozen, distinct destinations', () => {
  assert.equal(DELIVERY_JOBS.length, 3);
  assert.equal(Object.isFrozen(DELIVERY_JOBS), true);
  for (const job of DELIVERY_JOBS) {
    assert.equal(Object.isFrozen(job), true);
    assert.equal(Object.isFrozen(job.pickup), true);
    assert.equal(Object.isFrozen(job.dropoff), true);
    assert.ok(Math.hypot(job.pickup.x - job.dropoff.x, job.pickup.z - job.dropoff.z) >= 25);
    assert.equal(job.pickup.radius, 24);
    assert.equal(job.dropoff.radius, 24);
  }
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

