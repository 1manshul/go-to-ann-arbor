// Delivery jobs are intentionally data-only: this module owns quest state and persistence, while main.js, the HUD,
// and the map decide how to present it.

const STORAGE_KEY = 'go-to-ann-arbor.delivery-quest.v1';
const STORAGE_VERSION = 1;
const ACTIVE_STAGES = new Set(['to-pickup', 'to-dropoff']);
const JOB_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Stops are placed at or close to existing road-side views and access points. Their 40 m zones let the player arrive
// from the adjacent road; inspect the road rings in play and adjust individual centers if a stop feels misplaced.
const authoredJobs = [
  {
    id: 'kerrytown-to-union',
    title: 'Kerrytown run',
    pickup: { name: 'Kerrytown Market', x: 208, z: -586, radius: 40 },
    dropoff: { name: 'Michigan Union', x: 597, z: 494, radius: 40 }
  },
  {
    id: 'farmers-market-to-main-street',
    title: 'Market to Main Street',
    pickup: { name: 'Ann Arbor Farmers Market', x: 206, z: -500, radius: 40 },
    dropoff: { name: 'Main Street', x: -19.2, z: 112, radius: 40 }
  },
  {
    id: 'amtrak-to-umma',
    title: 'Station to the Museum',
    pickup: { name: 'Ann Arbor Amtrak Station', x: 418, z: -870, radius: 40 },
    dropoff: { name: 'University of Michigan Museum of Art', x: 690, z: 450, radius: 40 }
  },
  {
    id: 'gallup-to-campus',
    title: 'Gallup to Campus',
    pickup: { name: 'Gallup Park access', x: 3962, z: 316, radius: 40 },
    dropoff: { name: 'Michigan Union', x: 597, z: 494, radius: 40 }
  },
  {
    id: 'stadium-to-market',
    title: 'Stadium to Market',
    pickup: { name: 'Michigan Stadium west access', x: -175, z: 1450, radius: 40 },
    dropoff: { name: 'Ann Arbor Farmers Market', x: 206, z: -500, radius: 40 }
  },
  {
    id: 'west-park-to-station',
    title: 'West Park to Station',
    pickup: { name: 'West Park on West Huron Street', x: -700, z: -590, radius: 40 },
    dropoff: { name: 'Ann Arbor Amtrak Station', x: 418, z: -870, radius: 40 }
  }
];

function validateAndFreezeJobs(jobs) {
  const ids = new Set();
  const checked = jobs.map((job) => {
    if (!job || typeof job !== 'object') throw new TypeError('Delivery job must be an object');
    if (typeof job.id !== 'string' || !JOB_ID.test(job.id)) throw new TypeError(`Invalid delivery job id: ${job.id}`);
    if (ids.has(job.id)) throw new TypeError(`Duplicate delivery job id: ${job.id}`);
    ids.add(job.id);
    if (typeof job.title !== 'string' || !job.title.trim()) throw new TypeError(`Delivery job ${job.id} needs a title`);

    const copy = { id: job.id, title: job.title.trim() };
    for (const kind of ['pickup', 'dropoff']) {
      const stop = job[kind];
      if (!stop || typeof stop !== 'object' || typeof stop.name !== 'string' || !stop.name.trim()) {
        throw new TypeError(`Delivery job ${job.id} needs a ${kind} name`);
      }
      const radius = stop.radius === undefined ? 40 : stop.radius;
      if (!Number.isFinite(stop.x) || !Number.isFinite(stop.z) || !Number.isFinite(radius) || radius <= 0) {
        throw new TypeError(`Delivery job ${job.id} has invalid ${kind} coordinates or radius`);
      }
      copy[kind] = Object.freeze({ name: stop.name.trim(), x: stop.x, z: stop.z, radius });
    }
    if (Math.hypot(copy.pickup.x - copy.dropoff.x, copy.pickup.z - copy.dropoff.z) < 25) {
      throw new TypeError(`Delivery job ${job.id} pickup and drop-off must be at least 25 m apart`);
    }
    return Object.freeze(copy);
  });
  return Object.freeze(checked);
}

export const DELIVERY_JOBS = validateAndFreezeJobs(authoredJobs);

function getDefaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function destinationFor(job, stage) {
  if (!job || !ACTIVE_STAGES.has(stage)) return null;
  const kind = stage === 'to-pickup' ? 'pickup' : 'dropoff';
  return Object.freeze({ ...job[kind], kind });
}

export function createDeliveryQuests(options = {}) {
  const storage = Object.hasOwn(options, 'storage') ? options.storage : getDefaultStorage();
  const storageKey = typeof options.storageKey === 'string' && options.storageKey
    ? options.storageKey
    : STORAGE_KEY;
  const jobs = Object.hasOwn(options, 'jobs') ? validateAndFreezeJobs(options.jobs) : DELIVERY_JOBS;
  const jobsById = new Map(jobs.map((job) => [job.id, job]));

  let stage = 'inactive';
  let activeJob = null;

  const removeSaved = () => {
    try { storage?.removeItem(storageKey); } catch { /* Persistence is optional. */ }
  };
  const save = () => {
    if (!activeJob || !ACTIVE_STAGES.has(stage)) return;
    try {
      storage?.setItem(storageKey, JSON.stringify({ version: STORAGE_VERSION, jobId: activeJob.id, stage }));
    } catch { /* Persistence is optional; keep the in-memory quest playable. */ }
  };

  // Access to localStorage itself can throw in privacy-restricted browser contexts.
  let saved = null;
  let hasSavedValue = false;
  try {
    const raw = storage?.getItem(storageKey);
    if (raw != null) {
      hasSavedValue = true;
      saved = JSON.parse(raw);
    }
  } catch { /* Treat inaccessible or malformed saved state as absent. */ }
  if (saved && saved.version === STORAGE_VERSION && ACTIVE_STAGES.has(saved.stage) && jobsById.has(saved.jobId)) {
    activeJob = jobsById.get(saved.jobId);
    stage = saved.stage;
  } else if (hasSavedValue) {
    removeSaved();
  }

  const instance = {
    jobs,
    get stage() { return stage; },
    get activeJob() { return activeJob; },
    get destination() { return destinationFor(activeJob, stage); },
    snapshot() { return { stage, jobId: activeJob?.id ?? null }; },

    start(jobId) {
      const job = jobsById.get(jobId);
      if (!job) return { ok: false, reason: 'unknown-job' };
      if (stage !== 'inactive' && stage !== 'complete') return { ok: false, reason: 'already-active' };
      activeJob = job;
      stage = 'to-pickup';
      save();
      return { ok: true, event: { type: 'started', jobId: job.id } };
    },

    update(position, { paused = false } = {}) {
      if (paused || !position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) return null;
      const destination = destinationFor(activeJob, stage);
      if (!destination || Math.hypot(position.x - destination.x, position.z - destination.z) > destination.radius) return null;

      if (stage === 'to-pickup') {
        stage = 'to-dropoff';
        save();
        return {
          type: 'picked-up', jobId: activeJob.id, jobTitle: activeJob.title,
          destination: destinationFor(activeJob, stage)
        };
      }

      if (stage === 'to-dropoff') {
        const completedJob = activeJob;
        stage = 'complete';
        removeSaved();
        return { type: 'delivered', jobId: completedJob.id, jobTitle: completedJob.title };
      }
      return null;
    },

    abandon() {
      if (!activeJob || !ACTIVE_STAGES.has(stage)) return null;
      const abandonedJob = activeJob;
      activeJob = null;
      stage = 'inactive';
      removeSaved();
      return { type: 'abandoned', jobId: abandonedJob.id, jobTitle: abandonedJob.title };
    },

    reset() {
      activeJob = null;
      stage = 'inactive';
      removeSaved();
    }
  };

  return instance;
}
