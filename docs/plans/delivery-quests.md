# Delivery quests

## Goal

Let a player take a delivery job at one Ann Arbor location, pick up a parcel, and drive it to a second location. Keep the next destination easy to find with a minimap marker and a directional cue, while fitting the existing exploration game rather than interrupting it.

## Player flow

1. The player starts a delivery quest from a simple quest entry point in the HUD.
2. The game names and marks a pickup location. The minimap shows its marker, and a screen-space arrow points generally toward it when it is off screen.
3. When the player enters the pickup radius, the game automatically picks up the parcel and advances the quest.
4. The game names and marks the drop-off location, updating both navigation cues.
5. When the player enters the drop-off radius, the game automatically delivers the parcel, completes the job, and shows a short completion notice.
6. The player can abandon an active job at any time, or start another job after completion.

## Initial scope

- One active delivery at a time, with a small authored set of pickup/drop-off pairs chosen from recognizable, drivable Ann Arbor locations.
- Start with car mode as the intended delivery mode. Define how other modes behave before implementation; a reasonable first version can allow the player to reach the destination in any mode while keeping the job framed as a drive.
- Use the existing street network and GPS route for the destination, plus a distinct quest marker on the minimap and full map.
- Add a screen-space direction arrow that points toward the active destination and fades or changes when the destination is on screen/nearby.
- Show the destination name and current stage (pickup or drop-off). Use brief notices for automatic pickup, delivery, and abandonment feedback; preserve the existing HUD style.
- Provide an abandon action while a job is active. Abandoning clears the active destination and quest route, and returns to the inactive state.
- Keep the quest active across a mode change and while the full map is open.
- No timer, money economy, traffic penalties, parcel physics, branching dialogue, or multi-stop routes in the first version.

## Proposed technical approach

### Quest state

Add a focused delivery-quest module that owns the job list and a small state machine:

`inactive → to-pickup → to-dropoff → complete`

Each job has an id, pickup and drop-off world coordinates, display names, and optional short flavor text. Keep arrival radius and marker style configurable. The quest module should expose its active destination and stage, and accept player position updates or an explicit frame update.

### Map integration

`Web/js/city-map.js` already draws a GPS waypoint and route on the minimap and full map, and `CityMapSystem.update()` already checks arrival at the waypoint. Integrate the quest destination without taking ownership away from the player's manually selected waypoint. Prefer a separate quest marker/destination input to the map renderer; draw it distinctly and ensure a manual map route can coexist or has a clearly defined priority. Reuse the street graph route calculation where practical.

### HUD and interaction

`Web/index.html` contains the existing HUD and minimap. Add a compact quest status element and an arrow element there, with styles in the existing stylesheet. `Web/js/main.js` owns the frame loop, `showNotice()`, player/entity access, and input wiring; use those existing seams for quest updates and stage messages. Provide an abandon action that is usable with keyboard, controller, and touch where supported.

### Persistence and reset

Decide whether the active job survives a reload before implementing storage. If persisted, store only a stable job id and stage, validate it against the current job list at startup, and clear it on game reset. The existing player save cadence is in `Web/js/main.js`; avoid coupling quest progress to unrelated player-position state.

## Recommended product decisions

To make the first implementation small and predictable, use these defaults unless playtesting suggests otherwise:

- **Start point:** a compact “Deliveries” HUD control opens a short list of available jobs. This avoids placing an NPC or a new 3D object in the city before the core loop is proven.
- **Arrival:** automatically pick up or deliver when the player enters the active destination radius. Do not require a separate confirmation action.
- **Abandon:** show an “Abandon delivery” action in the active quest HUD. Activating it immediately clears the quest destination and route.
- **Modes:** allow the player to complete the job in any mode. A delivery quest should not strand someone who switches to walking or cycling, although its copy can recommend driving.
- **Save behavior:** persist the active job id and stage in local storage; restore valid progress on reload and clear it when the game is reset. Completed jobs need not persist as a career or economy in this first version.
- **Split screen:** keep quests single-player-only for the first version. Hide the delivery HUD and pause quest progress while split screen is active, then restore it when split screen ends.
- **After completion:** clear the active destination and route, show a completion notice, and leave the player free to start another job from the delivery list.

## Destination authoring guidelines

- Use recognizable named places already represented by `LANDMARKS` in `Web/js/city-config.js` (for example Kerrytown, the Farmers Market, the Michigan Union, the Amtrak station, and Gallup Park) so names stay consistent with the map.
- Treat landmark coordinates as a starting point, not automatically a safe stopping location. Check that each pickup/drop-off point is reachable by road, outside building footprints and water, and close enough to its displayed landmark to make the name intuitive.
- Start with three or four fixed jobs and avoid random generation until destination quality is validated. Keep pickup and drop-off distinct and avoid repeatedly choosing the same pair.
- Keep the authored data separate from state logic so destinations can be adjusted without changing the state machine.

## Navigation and state details

- The active quest destination is derived from the stage: pickup while `to-pickup`, drop-off while `to-dropoff`; no destination exists in `inactive` or `complete`.
- Arrival is based on horizontal world distance (`x`, `z`) to a configurable radius. On entry, transition exactly once to the next stage or completion. Do not use 3D distance, since flying above a point should not accidentally count as an arrival unless that mode is explicitly allowed by design.
- The arrow uses the destination vector in world space, transformed by the active camera heading into screen space. Keep it at a fixed HUD position, rotate it toward the destination, and show distance and destination name in adjacent text. Hide or soften the arrow when the destination is close or visibly centered.
- Quest navigation should be independent of `CityMapSystem.waypoint`, which is also set by manual map routes and teleport flow. The map should draw both when useful, with different colors/styles and a clear priority rule; clearing the manual route must not clear the quest destination.
- Evaluate the quest once per main frame from the active player's entity. Make stage transitions idempotent so a frame hitch or remaining inside the radius cannot trigger repeated pickup/delivery events.
- On restore, validate the saved job id and stage. Ignore malformed or obsolete entries and start inactive rather than leaving a broken marker on screen.

## Manual verification walkthrough

1. Start a job; confirm the pickup name, map marker, and arrow agree.
2. Drive toward and away from the pickup; confirm arrow orientation and distance update and the marker remains visible on both maps.
3. Enter the pickup radius; confirm the parcel is picked up automatically exactly once and the destination changes to the drop-off.
4. Confirm destination and map cues switch to the drop-off, and that a manual map route can be set/cleared independently.
5. Enter the drop-off radius; confirm delivery completes exactly once, clears quest navigation, and shows completion feedback.
6. Abandon a job at each active stage; confirm it clears navigation and cannot trigger later pickup or delivery.
7. Reload mid-job and confirm the same stage restores; reset the game and confirm the job clears.
8. Repeat arrival on foot and on a bicycle; verify split-screen hides/pauses quest progress as specified.
9. Check that the HUD controls remain usable on a narrow screen and that hiding the HUD hides quest cues without losing progress.

## Acceptance criteria

- A player can start a job and see its pickup destination by name.
- The active destination appears on both maps and the direction arrow points toward it when off screen.
- Entering the pickup radius automatically advances to the drop-off exactly once.
- The destination marker, arrow, route, and status update together when the stage changes.
- Entering the drop-off radius automatically completes the job exactly once, clears quest navigation, and shows completion feedback.
- Abandoning an active quest clears its navigation and prevents subsequent arrival triggers from advancing it.
- Manually setting or clearing a map route does not silently corrupt quest progress.
- Quest state and cues remain coherent across player mode changes, full-map open/close, and split-screen behavior (define whether quests are single-player-only or owned by player one).
- The quest UI remains legible at narrow/mobile viewport sizes and respects the HUD hide control.

## Decisions to settle before implementation

- Confirm the recommended defaults above, especially the delivery-list entry point.
- Decide whether split-screen should pause the single-player delivery or merely hide its cues until the first player's view is restored.

## Likely implementation files

- `Web/js/delivery-quests.js` (new): job definitions and quest state.
- `Web/js/city-map.js`: quest destination marker and route rendering.
- `Web/js/main.js`: construction, frame updates, interaction, notices, and save/reset behavior.
- `Web/index.html` and `Web/css/style.css`: status, arrow, prompt, and start control.

## Implementation phases

### Phase 1: Quest data and state

- Add `Web/js/delivery-quests.js` with three or four authored delivery jobs and the `inactive → to-pickup → to-dropoff → complete` state flow.
- Implement start, automatic arrival transitions, abandon, reset, and save/restore validation.
- Keep location data separate from state logic and choose practical curbside points near named landmarks.

### Phase 2: Main-loop integration

- Construct the quest system in `Web/js/main.js` and update it from the active player's horizontal position.
- Handle one-shot stage changes with brief pickup, delivery, and abandonment notices.
- Connect game reset and local storage; enforce the chosen single-player/split-screen behavior.

### Phase 3: Map navigation

- Add a separate quest destination input to `CityMapSystem` in `Web/js/city-map.js`.
- Draw a quest marker on the minimap and full map and a street route where practical.
- Keep the quest route independent from manual map waypoints and teleport behavior.

### Phase 4: Quest HUD

- Add a delivery list/start control, active stage and destination, distance, off-screen direction arrow, and abandon action in `Web/index.html` and `Web/css/style.css`.
- Match arrow rotation to camera heading and keep HUD hide, mobile layout, and controller/touch usability in mind.
- Remove confirmation prompts for pickup and delivery; proximity alone advances those stages.

### Phase 5: Integration review

- Walk through the manual verification steps above, covering automatic pickup/delivery, abandonment, reload/reset, manual routes, mode changes, split-screen, and narrow viewports.
- Adjust destination coordinates and arrival radius based on how the locations feel in play.

### Phase 6: Larger zones and road markers

- Increase the delivery arrival radius, verify every authored stop against drivable road access, and add three more jobs.
- Add a reusable ground marker that shows the active destination and configured arrival-zone extent.
- Preserve the existing HUD/map state flow and verify marker visibility, lifecycle, and expanded job selection.
- Follow the detailed scope and acceptance checks in [delivery-quests-phase-6.md](delivery-quests-phase-6.md).

