# Phase 3 spec: map navigation

This phase adds delivery navigation to the minimap and full-screen map. It gives `CityMapSystem` a quest destination independent from its existing manual GPS waypoint, draws a distinct route and target marker, and lets `main.js` provide the active destination. It does not add the screen-space direction arrow or persistent quest HUD; those belong to Phase 4.

## Outcome

- While a delivery is active, the minimap and full map show a quest route and distinguishable destination marker.
- The route is calculated over the existing street graph and follows the first player's current location.
- Manual routes remain intact and can be set, cleared, or auto-cleared without changing quest state.
- The quest destination changes from pickup to drop-off immediately after the quest state advances, and disappears on completion, abandonment, reset, or while split screen is drawn.
- The map uses live overlays so changing a quest does not invalidate or redraw its cached ground layers.

## Relevant existing map behavior

- `Web/js/city-map.js` owns `CityMapSystem.waypoint`, which is the manual route target set from full-map clicks/search and cleared by the existing Clear route action, teleport flow, or its 25 m arrival check.
- `findRoute()` and `drawRoute()` already provide shortest-path routing on the map's road graph and line rendering.
- The minimap renders the manual waypoint and route in `renderMinimap(r)`; full map renders them in `renderFullMap()`.
- The minimap's base streets and labels are cached separately from its live overlays. The full map similarly caches only its static ground and labels.
- Split-screen creates an additional radar through `addRadar()`. The delivery quest belongs to player one, so this radar must not display player one's quest marker.

## Public map API

Add `CityMapSystem.setQuestDestination(destination)`.

- Accept `null` to clear quest navigation.
- Accept the Phase 1 destination shape: `{ name, x, z, radius, kind }`, where `kind` is `pickup` or `dropoff`.
- Validate `x` and `z` as finite numbers and `name` as non-empty text. Invalid destinations should be treated as `null` rather than breaking map rendering.
- Copy the fields the map needs into an internal destination value. Do not retain a mutable caller object.
- Derive a stable cache key from the destination identity and coordinates, such as `kind|name|x|z`; do not use object identity because Phase 1's `destination` getter returns a fresh object.
- If the stable key is unchanged, keep the existing quest route cache. When it changes or is cleared, invalidate only quest route caches, not the manual route or cached map background.

Store the quest route cache separately from `r.route`, which already belongs to the manual waypoint. For each minimap view, use a cache record containing the destination key, the player position at route calculation, and route points. Recalculate when the destination changes or the player has moved 15 m or more, matching the existing manual-route cadence. Keep separate records for the main minimap and full map because their `r` objects and viewport lifetimes differ.

## Route and marker rendering

### Shared route calculation

- Reuse `findRoute(playerX, playerZ, destination.x, destination.z)` and existing world-to-screen transforms.
- Do not assign to `this.waypoint`, mutate it, or call manual waypoint helpers to represent the quest.
- Draw quest routing as a dashed cyan line (`MAP.search`, `#5fd0ff`) with a dark casing. Preserve the existing maize manual route unchanged.
- Draw the manual route first and the quest route after it so the delivery path remains visible where the two overlap. Keep route widths comparable to the existing manual route: 3 CSS pixels on the minimap and 4 on the full map, adjusted by the same canvas/device-pixel transforms as other overlays.

### Destination marker

- Give the quest target a cyan diamond or parcel-style marker with a dark halo, visually distinct from the manual route's maize circle and the ordinary landmark pins.
- Include a small center glyph or inner dot and a distinct outer shape; use canvas paths rather than bitmap assets.
- On the minimap, draw the marker at its world position while it falls inside the visible map bounds. When it is outside, clamp it to the edge of the normal map viewport with a small inset and orient the marker toward the true destination. This keeps a far-away active target represented even when the full route spans beyond the radar's range.
- On the full map, draw the marker at its true coordinate. If the player pans away from the active target, leave it outside the viewport rather than pinning it to an edge; the map stays a geographic view.
- Draw quest overlays above roads and landmarks so the marker stays legible. Keep the player's own position arrow above the overlays.

### Both route types at once

Manual and quest routes may coexist. The quest target is never substituted for `waypoint`, and the manual target is never substituted for the quest destination. The existing Clear route button and gamepad “clear route” action affect only `waypoint`. The existing manual 25 m arrival rule also applies only to `waypoint`; quest arrival is owned by `createDeliveryQuests.update()` in the game loop.

If both targets are nearly coincident, still render both route strokes (manual below, quest above) and both markers with their different colors and shapes. Do not silently hide or merge the manual waypoint.

## Main-loop integration

Update the map's quest destination in `Web/js/main.js` near the existing map-system state updates, before `mapSystem.update()`:

- When `split.drawn` is false, call `mapSystem.setQuestDestination(deliveryQuests.destination)`.
- When `split.drawn` is true, call `mapSystem.setQuestDestination(null)` so the player-one delivery does not appear in two-player map views.
- Call the setter before the conditional `mapSystem.update()` so the next rendered minimap/full map observes the current stage.
- When pickup advances the state in the earlier frame section, the next map update receives the drop-off. On completion or reset, the next setter call clears the overlay.
- Do not clear `deliveryQuests` when map navigation clears or when `setQuestDestination(null)` is called; map display is a projection of quest state, not its owner.

This phase must not add the direction arrow, HUD stage text, or screen-space distance display. It only feeds map overlays.

## Map cache and lifecycle details

- Quest routes and markers are live canvas overlays, not part of `miniCache` or `fullStatic`.
- Changing the quest destination must not clear `miniCache`, `fullStatic`, `fullStaticKey`, road labels, or map search state.
- Clear quest route caches when the destination key changes, the destination is removed, or the map is released during hot reload.
- `renderMinimap(r)` should draw the quest overlay only for the primary map (`r === this`), not for radars registered by split screen.
- If a radar has no drawable size, continue following its existing early-return behavior; do not calculate routes for hidden canvases.
- Ensure route cache references are per-view and cannot overwrite `r.route`.

## Phase 3 acceptance checks

- With no active quest, the minimap and full map render exactly as before and no quest route/marker is drawn.
- With a quest destination, both maps draw the distinct cyan route and target marker; the route starts near player one and terminates at the current destination.
- A destination outside the minimap range still appears at the appropriate radar edge; it appears at its true position on the full map.
- Advancing from pickup to drop-off changes the target and route on the next map update without a stale pickup marker.
- Completing, abandoning, resetting, or hiding quest navigation during split screen removes the quest overlay on the next map update.
- Clearing or auto-arriving at the manual waypoint affects only the manual route; it neither clears nor advances the delivery.
- Setting or clearing the quest destination leaves a manual waypoint intact.
- When both route types overlap, both distinct markers are visible and the cyan quest route remains identifiable above the maize manual route.
- The split-screen second radar never displays the first player's quest route or destination.
- Destination changes do not trigger static map cache rebuilds; moving more than the route recalc threshold refreshes the quest route.
- The existing full map panning, zooming, route clearing, landmark rendering, and map search remain unaffected.

## Out of scope

- The screen-space direction arrow, distance label, or visible quest status panel.
- Job selection, abandonment UI, or pickup/delivery notices (already in Phase 2 where applicable, otherwise Phase 4 HUD work).
- Any change to the road graph, routing costs, route accessibility, or manual waypoint behavior.
- Displaying the quest in player two's radar or assigning delivery ownership to player two.
