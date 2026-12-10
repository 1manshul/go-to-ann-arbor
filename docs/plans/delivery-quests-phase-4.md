# Phase 4 spec: delivery quest HUD

This phase makes delivery quests startable and understandable from the HUD. It adds a delivery picker, persistent active-job status, a direction arrow with distance, and an abandon action. Pickup and drop-off remain automatic on entering their configured radius. Phase 1 state, Phase 2 game-loop integration, and Phase 3 map overlays remain the sources of truth; the HUD must not duplicate their state or arrival logic.

## Outcome

- A player can open a Deliveries menu and accept one of the authored jobs.
- The HUD shows the current leg and destination name while a job is active.
- A screen-space arrow points toward the destination relative to the active camera, with a readable distance.
- The HUD updates from pickup to drop-off and to completion when the state module advances.
- A player can immediately abandon an active job; this clears the route/marker through the existing state projection.
- The UI is usable by mouse, keyboard, controller navigation where the game supports it, and touch.
- The quest UI hides during split screen and clean view without affecting saved quest progress.

## Scope and target files

- `Web/index.html`: toolbar launcher, deliveries popover, and navigation/status markup.
- `Web/css/style.css`: nav pill, arrow, responsive placement, active/complete styling, and hidden-state rules.
- `Web/js/main.js`: job-list rendering and event handlers, status/arrow updates, split/HUD visibility handling, and event notices.
- Reuse `deliveryQuests.jobs`, `start()`, `abandon()`, `stage`, `activeJob`, and `destination` from `Web/js/delivery-quests.js`.
- Reuse the current `CityMapSystem` destination projection. Do not render map markers or calculate quest arrival in HUD code.

## HUD components

### Deliveries launcher and job picker

Add a `Deliveries` tool button to the existing top-right `#hud-toolbar`, near Teleport/Map. Use a small parcel/package SVG symbol in the existing inline symbol set and make the button a native-popover invoker, following the existing `btn-teleport` / `teleport-popover` pattern.

Add `#deliveries-popover` as a native `[popover]` using the existing `.popover`, `.pop-title`, `.pop-item`, and `.pop-sub` styles. Anchor it to `#hud-toolbar` so existing `beforetoggle` code positions it for desktop and keyboard/touch layouts. It should support native Escape and light-dismiss behavior.

When no job is active:

- Show the available jobs from `deliveryQuests.jobs` in their authored order.
- Each button shows the job title and a short pickup → drop-off summary using its destination names.
- Selecting a job calls `deliveryQuests.start(jobId)`. On success, close the picker and show a short acceptance notice naming the pickup. An invalid/already-active result leaves the menu and state unchanged.
- Populate labels through DOM nodes and `textContent`, not interpolated HTML.

When a job is active:

- Show its title, current stage, and destination in the picker.
- Disable or omit other job choices; the module permits only one active delivery.
- Show an `Abandon delivery` button. Activating it immediately calls `deliveryQuests.abandon()`, shows `Delivery abandoned`, clears active HUD state, and returns the menu to the available-jobs view. No extra confirmation step.

When state is `complete`:

- Show a completed state with the job title and an action to choose another delivery. No destination or arrow is shown.
- Starting another job calls `start()` directly; its allowed `complete → to-pickup` transition clears the prior completion state.

The launcher remains available when no job is active or a job is complete. During an active job it may show a subtle active dot/state, but must not expand the toolbar or flash on every frame.

### Active navigation pill

Add a small, non-modal navigation element (suggested id `#delivery-nav`) containing:

- Stage text: `Pickup` or `Deliver`.
- Current target name from `deliveryQuests.destination.name`.
- A direction-arrow element whose rotation is updated in screen space.
- A horizontal straight-line distance to the target, formatted in feet for short distances and miles for longer distances. It is an approximate direct distance, not a promise of road distance.

Show it only when the quest is in `to-pickup` or `to-dropoff`, and only when normal single-player HUD is visible. Hide it in `inactive`, `complete`, split screen, and `hud-minimized` states. It should not intercept camera drag or movement input (`pointer-events: none`).

Place the pill at the top center below the toolbar/title safe area, where it stays clear of the bottom controls and map. At compact widths, place it below the wrapped toolbar and keep its text on one or two lines at most. Respect safe-area insets and `html.mac-window` title-bar spacing. Keep the center of the 3D view mostly clear and avoid covering the top-left location signs.

## Arrow and distance calculation

Update the nav pill once per render frame from the current active destination and the first player's active entity:

1. Use player and destination `x`, `z` only. Compute direct distance with `Math.hypot(dx, dz)`; format only when the displayed unit/value changes enough to avoid needless DOM writes.
2. Derive the horizontal view direction from `cameraSystem.currentPos` to `cameraSystem.currentLookAt`, matching the minimap's camera heading convention. If that vector is nearly vertical/degenerate, fall back to the active entity's heading.
3. Compute the target bearing in the game's world frame, then subtract camera yaw to get the CSS rotation. The arrow's unrotated glyph points up-screen; rotate it clockwise for targets to screen-right and counter-clockwise for targets to screen-left.
4. Apply rotation with a CSS custom property or `transform: rotate(...)`; do not rebuild the DOM or add a Three.js object.
5. When the destination is close or nearly straight ahead, preserve direction readability while reducing the arrow's size/contrast slightly. The existing automatic proximity transition remains the only arrival trigger.

Camera orbiting changes the arrow direction relative to the screen but does not change the target or route. Changing travel mode, teleporting, map open/close, and changing time of day must not reset the quest.

## State and event wiring in `main.js`

- Render the job menu from `deliveryQuests.jobs` once after the DOM is available; update its active/complete view only after quest state changes, not by recreating its buttons every frame.
- Add a single `renderDeliveryHud()` (or equivalently named) updater that reads current state and updates visibility, title/stage/target, arrow transform, and distance.
- Call the updater after the Phase 2 quest position update so pickup/delivery stage changes are reflected in the same frame. If update ordering makes that impractical, ensure the transition appears no later than the following rendered frame.
- On start, handle the returned `started` event with a brief notice such as `Delivery accepted · <pickup name>`.
- Preserve Phase 2 notices for `picked-up` and `delivered`; do not emit notices from the per-frame HUD updater.
- On abandon, handle the returned `abandoned` event once with a brief notice.
- Let Phase 3's `mapSystem.setQuestDestination(deliveryQuests.destination)` continue projecting the active destination. Starting, stage changes, abandoning, and completion must not set or clear `mapSystem.waypoint`.
- If the picker is open when a split view begins, close it. Hide the launcher and nav pill while `split.drawn` is true; do not abandon or pause saved state beyond Phase 2's existing progress pause.
- When clean view is enabled, let the existing HUD toggle behavior hide the launcher and nav pill. Re-enabling HUD restores their current state from the module; it must not restart a job.

## Accessibility and input behavior

- Use real `<button>` elements for the launcher, job choices, abandon action, and choose-another action. Keep them reachable by Tab and activatable by Enter/Space.
- Give the launcher a persistent accessible name (`Deliveries`) and expose active state without relying on color alone.
- Give the menu an accessible label and each job button a name that includes its title and pickup/drop-off locations.
- Mark the rotating arrow decorative (`aria-hidden="true"`); expose stage and target through a concise status label. Do not put the continuously changing distance in an assertive live region.
- Announce discrete start, pickup, delivery, and abandon feedback through existing notices. Avoid a live-region update every frame.
- Existing popover behavior supplies Escape and light dismiss. Do not bind an extra gameplay key to start, abandon, or confirm deliveries.
- Keep touch targets at least 44 × 44 px, consistent with the current `body.touch-enabled .tool-btn` and `.pop-item` sizing. Since the toolbar button remains visible in touch mode, no extra control is required in the bottom compact bar.
- Keep focus on the launcher or a sensible next menu item after closing/selection; avoid trapping focus in the popover.

## Visual behavior and responsiveness

- Use the same dark glass panel language as `.panel` and `.popover`, with the quest's cyan accent matching the map route (`#5fd0ff`).
- Ensure the arrow retains a dark outline or shadow so it stays visible over bright sky/buildings.
- At widths below 520 px, the toolbar can wrap; position the nav pill below its rows and constrain width to the viewport with safe-area margins.
- At widths below 360 px, allow job summaries to wrap and scroll the popover vertically; do not force the toolbar beyond its existing wrap behavior.
- At touch sizes and short landscape heights, keep abandon and selection reachable without overlapping the touch movement/action controls. If the nav pill cannot fit, collapse secondary distance text before hiding the target name or arrow.
- In `body.split`, hide the Deliveries launcher, its popover, and the active nav pill. Do not change the quest state.
- In `body.hud-minimized`, hide the active nav pill and menu launcher under the existing toolbar rule, preserving only the HUD toggle button.
- Respect `prefers-reduced-motion`; arrow rotation can update directly and should not use a spring animation that trails the actual direction.

## Phase 4 acceptance checks

- A player opens Deliveries and sees each authored job's title, pickup, and drop-off. Selecting one starts it and closes the picker.
- An active job shows pickup stage, pickup name, arrow, and approximate distance; the direction is correct while rotating/orbiting the camera.
- The picker also shows active job state and an abandon action. Abandon immediately clears state, map overlay, arrow, and status, and displays one notice.
- Entering pickup range automatically changes status, arrow target, and map target to the drop-off and preserves the existing pickup notice.
- Entering drop-off range clears the arrow and map route, shows completion state, and preserves the existing completion notice.
- Completed state allows choosing a new job. Starting again does not require reset.
- During split screen, delivery UI and menu are hidden and no job can be started or abandoned through hidden controls; closing split screen restores the current single-player state.
- Clean view hides delivery HUD elements and restoring the HUD shows the same quest stage.
- Popover works by mouse, keyboard Tab/Enter/Space/Escape, and touch; touch targets meet the existing 44 px minimum.
- Layout works with the toolbar wrapped at narrow/mobile widths, safe-area insets, short landscape screens, and the Mac title bar.
- The HUD is not noisy for screen readers: stage changes are announced once, but per-frame distance/arrow updates are not.
- No pickup or delivery confirmation prompt/key is introduced; entering the configured radius remains the sole stage transition trigger.

## Out of scope

- New gamepad shortcuts or key bindings for starting/abandoning.
- HUD ownership or behavior for player two.
- Changes to map route rendering, quest state/persistence, destination coordinates, arrival radius, rewards, or timers.
- Physical parcel pickup/delivery animations or 3D objects.
