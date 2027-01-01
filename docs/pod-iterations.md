# Pod architecture

This plan moved from Soil `feat/pod-rooms`. The shell, the rooms, and the furniture are one plan in `apps/web/src/pod-plan.ts`. The notes below describe that Soil app. Aftermath Look and Walk still draw the CAD pod and tower. They do not extrude this plan yet. In the Soil app, the ground is flat inside the walls and eases out to the hillside across the apron, and Look extrudes the outer width, depth, and height. The frame is `geo.ts` ENU: +x east, +y up, +z north. The door faces north.

The pod is 6.4 m east-west and 8.2 m north-south, one storey, interior height 3.05 m. Work is the north room. Rest is the south room. The aisle is the line x = 0 through both doors.

## Pass 1 — one plan

Walk used to build the walls itself, and Look used another box. Both read `buildPodPlan()`. The north door is wide enough for a body 0.32 m in radius and 1.75 m tall. The map footprint uses depth for latitude and width for longitude.

## Pass 2 — two rooms

One hall was too tight to furnish. A partition and a second door split the work room from the rest room. The doors share the aisle.

## Pass 3 — furniture

A table and two stools stand on the west side of the work room. A bed sits along the south-east of the rest room, and a shelf on the west wall. `planIssues()` rejects a piece in a door or on the aisle.

## Pass 4 — pad, window, eye

The terrain inside the apron is set to one height, so the floor is a single surface. The east wall of the work room is a sill, a head, and a pane. Each room has its own lamp. The camera offset is derived from the body height, so the feet meet the pad and the eye is 1.65 m up.

## Pass 5 — the other window, a bench, the ceiling

The rest room has a west window, north of the shelf and south of the partition. The panes do not collide; the sill and the head do. A bench sits east of the aisle, opposite the table. A rug under the table does not collide. A beam in each room hangs above head height and does not collide. The roof overhangs the walls, a little farther over the north door.

## Pass 6 — the skirt

The pad used to end as a step in the terrain grid. `padHeight` keeps the floor flat inside the walls, then smooths out to the hillside across the apron. The door threshold stays at the floor height. Past the apron the mesh is the raw sample again.

## Farm view

Look and Walk open on the ground north of the door. A path runs to the door between beds. Two more beds sit south of the house. Trees and a water tank stand off the path. Nothing grows, and nothing is claimed. Look’s camera faces south along that path, close enough to read the beds. Walk stands at the north end of the path.

## Left for a later pass

- `placement.yaw` is still ignored. The door always faces +z. Turning the pod needs one rotation on the mesh parent, and a test. A second hand-written yaw would leave the doorway off the collider.
- Look shows the farm as simple masses. Windows and furniture are still only in Walk.
- One mesh per box is enough at this count. Merge by material if the phone starts to stutter.
- No imported models. Boxes keep the drawing and the collision as one record.
- A second storey waits until a claim actually has floors.
- Move the plan to `packages/sim` when a second renderer needs it. Until then it stays next to Walk so the two views cannot drift.
