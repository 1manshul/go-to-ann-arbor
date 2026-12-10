# Phase 6 spec: larger delivery zones, road markers, and more jobs

Phase 6 improves delivery arrival zones and makes their locations easier to recognize in the 3D world. It increases the pickup/drop-off radius, shows a ground-level glowing circle at the active stop, and expands the authored job list. Phase 5 remains the integration review for the existing quest feature; this is a new implementation phase based on the follow-up playability changes.

## Outcome

- Pickup and drop-off zones are more forgiving than the current 24 m radius.
- The active stop is visibly marked on the drivable road, and the marker communicates the configured arrival radius.
- The player can choose from six authored deliveries instead of three.
- The HUD, minimap, full map, and quest state continue to refer to the same active destination.
- Markers disappear immediately when the destination changes, the quest is abandoned or completed, or the quest is reset.

## Scope and target files

- `Web/js/delivery-quests.js`: set and validate the larger per-stop radius; add three authored jobs and verify all job stops.
- `Web/js/delivery-stop-marker.js` (new): own the Three.js ground marker geometry/material and expose an update/clear/dispose interface.
- `Web/js/main.js`: create and update the marker from `deliveryQuests.destination`, placing it at the road surface and handling cleanup and visibility.
- `Web/js/delivery-quests.test.mjs`: cover radius defaults/values, expanded job data, and marker integration expectations.
- `docs/plans/delivery-quests.md`: record Phase 6 in the implementation roadmap.

Do not change quest stages, storage format, map route behavior, HUD controls, or arrival event semantics beyond the larger radius.

## Arrival radius

- Set the default radius to **40 m** for every pickup and drop-off. This is larger than the current 24 m default and remains overridable per stop for special locations if play review justifies an exception.
- Store the radius on the authored stop and keep it in `destination`, so the module's existing horizontal distance check and the world marker use one value.
- Retain the current inclusive boundary behavior: arrival occurs when horizontal `x/z` distance is less than or equal to the destination radius.
- Keep pickup and drop-off stop centers at least 25 m apart, and reject non-finite or non-positive radii as the current validation does.
- Do not add a speed, vehicle-mode, or confirmation requirement.

## Road stop points and job data

- Keep six jobs total: review the current three and add these three routes, using nearby road-side stop names where the landmark itself is not drivable:

  | Proposed job | Pickup area | Drop-off area |
  | --- | --- | --- |
  | Gallup to Campus | Gallup Park access road | Michigan Union area |
  | Stadium to Market | Michigan Stadium road-side access | Ann Arbor Farmers Market area |
  | West Park to Station | West Park road-side access | Ann Arbor Amtrak Station area |

  These are route proposals, not verified stop coordinates. Move a stop to a safe, reachable curb or public access road if the named point is not drivable.
- Choose exact stop centers on a drivable road or pull-off near each named landmark. Do not use a building centroid, park interior, sidewalk, water, or inaccessible road segment as a stop center.
- Review every existing point as well as every new point. Replace any provisional center that is not on a reachable road, conflicts with a building/obstacle, or makes automatic arrival unreliable. Preserve a stable job id when retaining an existing job; do not reuse an id for a different delivery.
- Store a per-stop radius explicitly in authored job data, even when it equals the 40 m default, so the visible zone and state transition remain inspectable together.
- Keep locations in the existing world coordinate frame (`x` east, `z` south, metres). Treat the authored coordinate as a landmark anchor and resolve it to the nearest drivable lane center (within 180 m) when building the runtime job list; log any stop that has no nearby lane and retain its authored point for inspection. Use in-game inspection to confirm the chosen point and surface height; comments must identify any remaining provisional stop.
- Ensure the larger zones do not make a job complete immediately on start or make its pickup and drop-off effectively overlap. At minimum, the two stop centers remain 25 m apart; review the full routes in play.

## Ground marker behavior

- Add one reusable marker for the current `deliveryQuests.destination`, not a marker for every job or for the inactive leg.
- Center the marker at the destination's exact `x/z` trigger center and place it just above the drivable road surface to avoid z-fighting. Follow the road/ground height at the stop; do not place a horizontal ring at a fixed world elevation.
- Render a thin, readable outer ring whose radius corresponds to the configured gameplay radius, with a softer inner glow and a stronger center cue. The full ring should make the extent of the arrival zone understandable from a raised camera view; the center cue should remain visible from the driving camera.
- Use a high-contrast delivery color (cyan/blue or yellow) that remains distinct from ordinary road paint and from the minimap marker. Keep opacity low enough that road markings and traffic remain visible through the zone.
- The marker is a world-space visual cue only. It must not change the collision world, block traffic/player movement, cast a broad shadow, or become a new arrival test.
- Prevent visual bleed through buildings or overhead surfaces by retaining sensible depth behavior. Check bridges, multi-level roads, and nighttime/bright-weather visibility; if the chosen transparent material cannot behave acceptably there, adjust marker placement/material rather than drawing it through geometry.
- Keep rendering cost bounded: reuse geometry/material and update one marker as the destination changes. Avoid allocating a new ring mesh or material every frame. Dispose of marker resources with the owning scene/lifecycle where appropriate.

## Lifecycle and integration

- On quest start or pickup, move the marker to the newly active destination in the same rendered frame as the HUD/map update.
- On delivery completion, abandonment, game reset, or when there is no active destination, hide/remove the marker and clear stale references.
- During split screen, follow the existing single-player quest policy: hide the marker while two views are drawn and restore it at the current active destination when normal view returns. Do not clear saved quest state.
- A hidden HUD/clean view does not clear the world marker while an active quest exists; the marker is in-world guidance, while the HUD visibility preference controls screen-space elements.
- Teleports, travel-mode changes, camera changes, map open/close, and time-of-day changes do not reset quest or marker state.
- Keep Phase 3's minimap/full-map quest route and Phase 4's arrow sourced from the same destination. Do not alter or overwrite a player's manual waypoint.

## Tests and manual verification

Automated coverage should confirm:

- Every authored stop has a finite, positive radius of 40 m unless an explicitly documented exception is approved.
- Entering the configured radius boundary triggers exactly one stage transition; a position just outside does not.
- The authored job count is six, ids remain unique, and all jobs satisfy the module's structural validations.
- Main-loop marker wiring uses the active destination and clears/hides it for null destination, split view, completion, abandon, and reset.
- Marker state does not modify manual map waypoint state or quest persistence.

Manually inspect the game at each stop and verify:

1. The ring is centered on the road-side meeting point, follows the road surface, and is visible from both driving and raised camera views.
2. Its outer extent corresponds to the configured 40 m trigger radius; entering it advances pickup/delivery and leaving it does not.
3. The ring remains legible at day and night without hiding traffic, road paint, or map context, and does not show through buildings or bridge decks.
4. All six jobs start, navigate to pickup, advance automatically to drop-off, and complete. Check that every stop is reachable in a normal drive.
5. Abandon, reset, reload, split-screen toggling, clean view, and completion leave no stale marker.
6. The job picker remains usable at narrow/mobile sizes with the expanded list.

## Acceptance criteria

- All stops use the larger 40 m radius unless a documented per-stop exception is needed for a specific location.
- Six valid jobs appear in the delivery picker in authored order, with distinct stable ids and recognizable stop names.
- Each active destination has one ground-level glowing circle centered on the exact trigger point, with the ring showing the zone's configured radius.
- The runtime trigger point is the nearest drivable lane center to its authored landmark anchor whenever one exists within 180 m.
- The circle follows the road surface and is visible without obscuring or incorrectly overlaying the surrounding scene.
- Automatic pickup/delivery, map route, HUD arrow, abandon, persistence, reset, and split-screen behavior still work.
- No extra confirmation interaction, collision object, reward system, or timer is introduced.

## Out of scope

- Rewards, timers, job difficulty tiers, random jobs, or completion history.
- Multiple simultaneous deliveries or markers for inactive jobs.
- Changes to manual GPS waypoints, road routing, split-screen ownership, or HUD layout beyond fitting the longer list.
- Parcel props, traffic changes, or changes to the underlying road geometry.
