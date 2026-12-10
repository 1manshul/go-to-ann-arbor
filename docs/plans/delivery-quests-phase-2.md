# Phase 2 spec: main-loop integration

This phase connects the Phase 1 quest-state module to the running game. It restores saved deliveries, advances them from the first player's position, shows notices for automatic transitions, and clears quest state on game reset. It does not add a job picker, abandon control, destination arrow, map marker, or GPS line; those belong to the HUD and map phases.

## Outcome

- The game creates one delivery quest instance when `main.js` initializes.
- A previously active delivery restores from the state module and continues from the first player's current position.
- After the first player's entity updates, its horizontal world position is sent to the quest module once per frame.
- Pickup and delivery events produce one brief notice each; the module's state remains the source of truth.
- Quest progress pauses while split screen is drawn, and resumes when the second view closes.
- Resetting the game clears the active quest and its persisted progress.

## Scope and constraints

- Import `createDeliveryQuests` from `Web/js/delivery-quests.js` in `Web/js/main.js`; do not duplicate quest data or state transitions there.
- Use the existing `controllerManager.getActiveEntity()` and its `.position` after `controllerManager.update()` has run. This supports the currently selected travel mode without special casing cars, cyclists, walkers, kayaks, or helicopters.
- Let the quest module own local-storage serialization. Do not add quest data to `savePlayerState()` or Lamp's `save('player', ...)` record.
- Do not modify the HUD or map renderer in this phase. The quest instance remains a local main.js value for later phases to consume.
- Keep split-screen ownership with player one. Do not feed player two's position to the quest system.

## Initialization

1. Add the `createDeliveryQuests` import alongside the other game systems.
2. Construct a single instance after the primary `controllerManager` is available and before the frame loop begins. It may be constructed before `showNotice()` because notice handling is only invoked later during frame updates; avoid doing any notice/DOM work during construction.
3. Let construction restore valid state using the module's default local-storage key. Do not add a separate main.js restoration path or a duplicate version field.
4. A restored `to-pickup` or `to-dropoff` job becomes eligible for updates immediately after initialization. A new game with no valid quest save stays inactive.

## Per-frame update and event handling

The first player's controls are updated at `controllerManager.update(dt, elapsed, ...)` in the main loop. The split state is then finalized through `showSplit(split.on && two)`, which sets `split.drawn` for the current frame. Integrate the quest update after both operations have run, before unrelated world simulation as convenient.

Per frame:

1. If `split.drawn` is true, skip quest advancement. Do not abandon or clear the quest; it remains persisted and resumes when split screen closes.
2. Otherwise, read `controllerManager.getActiveEntity()?.position` and call `deliveryQuests.update(position)` once. Pass the position object or a small `{ x, z }` value; the module ignores height.
3. Handle the returned event, if any:
   - `picked-up`: show a brief notice such as `Parcel picked up · <drop-off name>`.
   - `delivered`: show a brief `Delivery complete` notice.
   - `null`: do nothing.
4. Do not invoke `update()` a second time later in the frame. The module already provides one-shot transitions.

Use the existing `showNotice()` helper and keep the copy short enough for the current center-screen notice. Stage and destination text that stays visible belongs to the later HUD phase, not repeated frame notices.

### Position and teleport behavior

Arrival is based on horizontal distance as specified in Phase 1. A teleport that places the first player inside the active radius counts as entering the destination range on the next quest update. This keeps arrival behavior based on world position and avoids special teleport hooks. The first version has no reward or timer system that would make this shortcut consequential.

### Split-screen behavior

The running game can have a second controller connected without split screen being drawn. Pause quest updates only when `split.drawn` is true, matching the agreed behavior (“single-player-only” while two views are shown). If split is requested but no second controller is present, the quest continues normally. When split closes, the quest resumes using player one's position; if that position is already inside the radius, it advances on the next frame.

## Reset integration

Call `deliveryQuests.reset()` inside `resetGame()` as part of clearing player/game progress. The call must happen on every reset, regardless of whether a job is active, so completed transient state and any stale storage are cleared too. Do not reset quest state when the player uses a normal teleport, changes travel mode, opens/closes the map, changes camera, or hides the HUD.

The later HUD phase will provide start/abandon controls. Those controls should call the state module's public methods; this phase must not add provisional keyboard bindings or UI affordances.

## Error handling and lifecycle

- Storage failures are already handled by the quest module; do not catch or duplicate them in `main.js`.
- Guard a missing active entity or position before calling `update()`; a missing player position must not interrupt the main frame.
- Keep notice code tolerant of `null` events. Do not infer state from notice text or keep a parallel `activeQuest` variable.
- The quest instance is created once per `initApp()` run. Do not recreate it every frame or each time split screen toggles.
- If the game hot-reloads `main.js`, follow the existing initialization/lifecycle pattern and avoid adding global event listeners for quest state in this phase.

## Phase 2 acceptance checks

- With no valid stored job, the game initializes normally and quest state remains inactive.
- A valid saved pickup/drop-off stage is restored by the module and is available for main-loop advancement.
- A restored pickup-stage job advances once after player one reaches its pickup radius; the drop-off destination is persisted by the module and one pickup notice appears.
- Reaching the drop-off radius completes once, clears the module's persisted active state, and shows one completion notice.
- Staying in either radius across subsequent frames does not repeat notices.
- Walking, driving, cycling, paddling, or flying can advance the quest based on the active entity's x/z position.
- A connected second controller alone does not pause progress. Drawing split screen pauses progress; closing split screen resumes it without losing the saved stage.
- Teleporting into an active radius advances it on the next frame; teleporting elsewhere does not alter quest stage.
- Reset clears active quest state and its storage entry. Routine mode changes, teleports, map open/close, and HUD visibility changes preserve it.
- The main loop continues to run if an entity position is unavailable for a frame.
- No quest data is written into the player-position save object, and no HUD/map code is added in this phase.

## Out of scope

- Job list or quest acceptance UI.
- Abandon button or its notice (the module already implements `abandon()`; the HUD will call it in Phase 4).
- Minimap/full-map markers, street route rendering, and off-screen direction arrow.
- Persistent quest status UI or completion history.
- Automated tests for UI/frame integration; the Phase 1 module tests remain the coverage for state logic.
