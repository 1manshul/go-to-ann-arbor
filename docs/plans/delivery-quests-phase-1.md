# Phase 1 spec: delivery quest data and state

This phase creates the delivery job data and a small state module. It does not connect the quest to the game loop, HUD, or maps; those are later phases. The module should be usable from a browser console or a small caller without depending on Three.js, DOM elements, controllers, or map rendering.

## Phase 1 outcome

The module can start one authored job, report its active destination, automatically advance from pickup to drop-off when a player enters the configured radius, complete the job on arrival, abandon/reset a job, and restore valid in-progress state from local storage. Each transition happens once and returns an event for a future caller to present in the HUD.

## File and exports

Create `Web/js/delivery-quests.js` as a plain ES module.

Export:

- `DELIVERY_JOBS`: a frozen array of authored job definitions.
- `createDeliveryQuests(options = {})`: creates an independent quest-state instance.

The module must not access the DOM, import rendering/gameplay systems, or register global event handlers. Keep storage access guarded so the state module remains usable when browser storage is unavailable.

## Job data

Start with three jobs. Each definition has this shape:

```js
{
  id: 'kerrytown-to-union', // stable, lowercase identifier; do not reuse for a different job
  title: 'Kerrytown run',
  pickup: {
    name: 'Kerrytown Market',
    x: 175.2,
    z: -555.8,
    radius: 24
  },
  dropoff: {
    name: 'Michigan Union',
    x: 562.2,
    z: 498.2,
    radius: 24
  }
}
```

These coordinates illustrate the shape using existing named-place coordinates; do not use a landmark centroid as a final stopping point without checking it. Before finalizing the three entries, choose curbside or otherwise accessible points near map landmarks, give them accurate display names, and check that each pickup/drop-off pair is distinct and reasonably reachable by car. Keep all positions in the game's existing world frame (`x` east, `z` south, metres). Use a per-destination radius, defaulting to 24 m when omitted. If these checks cannot be done during Phase 1, mark the coordinates as provisional in code comments and avoid presenting them as verified curbside points.

Validate job definitions at module creation/import time:

- `id` and display names are non-empty strings; ids are unique.
- `x`, `z`, and `radius` are finite numbers; radius is positive.
- Pickup and drop-off are not the same point (at least 25 m apart).
- Invalid definitions should fail loudly during development instead of silently creating an unfinishable job.

Freeze job and destination objects so runtime state cannot mutate authored data.

## Runtime state model

Stages:

- `inactive`: no job is selected.
- `to-pickup`: active job, parcel not collected.
- `to-dropoff`: parcel collected, travelling to delivery point.
- `complete`: job has just been delivered; this is a transient event state and has no destination.

`complete` should remain observable until the caller starts or abandons another job, but should not be written to storage. Starting a new job from `complete` is valid. Starting a job while either active stage is in progress should fail without replacing the existing job; the later HUD can offer a separate abandon action followed by a new selection.

The instance exposes read-only snapshots, not its mutable internal state:

```js
const quests = createDeliveryQuests({ storage, storageKey });
quests.jobs                 // authored job list
quests.stage                // current stage string
quests.activeJob            // current job definition, or null
quests.destination          // { name, x, z, radius, kind }, or null
quests.snapshot()           // serializable { stage, jobId }
```

`destination.kind` is `'pickup'` or `'dropoff'`. Return a fresh shallow object for `destination`; callers must not be able to change job definitions through it. `activeJob` should be frozen authored data.

## Public methods

### `start(jobId)`

- Accept only an existing job id.
- Succeed only in `inactive` or `complete`.
- On success, set the active job and stage to `to-pickup`, persist it, and return `{ ok: true, event: { type: 'started', jobId } }`.
- On an unknown id or when a job is already active, leave state unchanged and return `{ ok: false, reason: 'unknown-job' | 'already-active' }`.

### `update(position, { paused = false } = {})`

- Accept a player position with finite `x` and `z` values. Invalid or missing positions do nothing and return `null`.
- If paused, or there is no active destination, do nothing and return `null`.
- Compute horizontal distance only: `Math.hypot(position.x - destination.x, position.z - destination.z)`.
- When distance is less than or equal to the active destination radius:
  - `to-pickup` becomes `to-dropoff`, persists the new stage, and returns `{ type: 'picked-up', jobId, jobTitle, destination: dropoff }`.
  - `to-dropoff` becomes `complete`, clears persisted progress, and returns `{ type: 'delivered', jobId, jobTitle }`.
- Return at most one event per call. Stage mutation ensures an entity remaining inside the radius cannot emit the same event repeatedly.
- Do not impose a vehicle mode or speed restriction in this module. All-mode completion is the agreed product behavior; callers decide when to pause state updates, such as during split screen.

### `abandon()`

- Valid during `to-pickup` or `to-dropoff`.
- Clear active job and stage to `inactive`, remove persisted progress, and return `{ type: 'abandoned', jobId, jobTitle }`.
- If there is no active job, return `null` and leave state unchanged.

### `reset()`

- Clear any active or completed state to `inactive` and remove persisted progress.
- Return no event; the game reset path can decide whether to show a message.

## Persistence

Persist only an active job id and stage. Use a namespaced key such as `go-to-ann-arbor.delivery-quest.v1`; do not store destination coordinates or duplicate authored content.

Expected value:

```json
{"version":1,"jobId":"kerrytown-to-union","stage":"to-dropoff"}
```

On create:

- Safely read and parse the saved value.
- Restore only if version is supported, the job id exists, and stage is `to-pickup` or `to-dropoff`.
- Treat `inactive`, `complete`, malformed JSON, missing fields, unknown jobs, unsupported versions, and storage exceptions as inactive. Remove invalid/stale values where possible.
- Do not throw if storage is absent, denies access, or quota/security errors occur. Gameplay continues without persistence.

Inject storage via `options.storage` for isolated manual checks; default to `globalThis.localStorage` inside a guarded access. Allow `options.storageKey` for test isolation but default to the namespaced key above. Store after `start()` and the pickup transition; remove on delivery, abandon, and reset. No periodic save is needed because updates are deterministic and only transitions change saved data.

## State transition table

| Current stage | Operation / condition | Next stage | Event | Persistence |
| --- | --- | --- | --- | --- |
| inactive | `start(valid id)` | to-pickup | started | write id + stage |
| inactive | `start(invalid id)` | inactive | none; return error | unchanged |
| to-pickup | `update` outside radius | to-pickup | none | unchanged |
| to-pickup | `update` in radius | to-dropoff | picked-up | write id + stage |
| to-dropoff | `update` outside radius | to-dropoff | none | unchanged |
| to-dropoff | `update` in radius | complete | delivered | remove |
| either active stage | `abandon()` | inactive | abandoned | remove |
| complete | `start(valid id)` | to-pickup | started | write id + stage |
| complete or any stage | `reset()` | inactive | none | remove |

## Phase 1 acceptance checks

- Three valid jobs are available with stable ids and accessible, distinct destinations; any unverified coordinates are explicitly marked provisional.
- A new instance begins inactive; starting a valid id exposes the pickup destination and persists `to-pickup`.
- Unknown ids and attempts to start a second active job do not mutate state.
- A position just outside the pickup radius does nothing; a position at or inside it emits one pickup event and exposes the drop-off destination.
- Remaining inside either destination radius does not repeat events; entering the drop-off radius emits one delivery event and leaves no destination.
- Abandon works from both active stages, clears persistence and destination, and cannot later advance from a position near the former destination.
- Reset clears active and completed state plus the storage key.
- A new instance restores valid saved `to-pickup` and `to-dropoff` states; malformed, stale, complete, and unsupported data safely falls back to inactive.
- Storage read/write/remove exceptions do not prevent the in-memory quest flow.
- Independent instances do not share in-memory state, except through their explicitly shared storage key.

## Out of scope for Phase 1

- Wiring the module into `Web/js/main.js` or the frame loop.
- Minimap/full map marker or route rendering.
- HUD job selection, destination arrow, notices, or abandon button.
- Split-screen ownership/pause wiring, input bindings, UI styling, or 3D parcel props.
- Timers, rewards, scoring, generated jobs, or saved completion history.
