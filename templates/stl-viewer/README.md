# STL viewer

An orbitable 3D model with standard views and a measurement panel.

Each artifact created from this template gets its own copy of these page files
and its own JSON store. Copied artifacts are independent of the installed
template: editing one copy leaves the others alone, and editing the installed
template only affects artifacts created afterwards.

## Configuration

Everything about the model lives in the artifact's JSON store. Read it with:

```sh
tv resource json get --artifact "$ARTIFACT_ID" /
```

| Field | Type | Meaning |
|---|---|---|
| `modelPath` | string | STL path relative to this artifact's folder. Default `model.stl`. |
| `modelUrl` | string | Explicit URL. Takes precedence over `modelPath`. |
| `layers` | array | Multi-mesh layer list. Each `{key, name, path, color?, opacity?, transparent?, visible?, explode?}`. |
| `title` | string | Shown in the viewer's corner. |
| `units` | string | Unit label for dimensions and measurement fields. Default `mm`. |
| `dimensionDecimals` | number | Decimal places for the bounding-box size. Default `1`. |
| `measurementFields` | array | *Defines* the editable numeric fields. Each `{key, label, step?}`. |
| `measurements` | object | *Stores* their values, keyed by each field's `key`. Written by the viewer. |
| `notes` | string | Optional remark under the measurement panel. |
| `panelCollapsed` | boolean | Whether the floating panel starts collapsed. Written when you toggle it. |

`measurementFields` and `measurements` are deliberately separate. An earlier
version used `measurements` for both, and they collided: the array of field
definitions and the object of stored values cannot live at one path. Definitions
go in the array; values go in the object.

### Supplying the model

The STL has to sit next to the page files, because the artifact is served from
its own folder and can only fetch same-origin resources:

```sh
cp /path/to/part.stl "$ARTIFACT_DIR/model.stl"
```

Find the artifact folder with `tv get-artifact --id "$ARTIFACT_ID"` (the `path`
field), then set `modelPath` if you used a different filename. A `modelUrl` is
also accepted for a model served from somewhere reachable, but a relative
`modelPath` is the reliable choice.

### Setting up measurements

Define the fields, then write the values:

```sh
tv resource json set --artifact "$ARTIFACT_ID" /measurementFields \
  '[{"key":"usb_z","label":"USB centre","step":0.1},
    {"key":"carrier_t","label":"Carrier","step":0.1}]'

tv resource json update --artifact "$ARTIFACT_ID" /measurements \
  '{"usb_z":8.6,"carrier_t":1.58}'
```

Use `update` (not `set`) for values: `set` replaces the whole node, so a single
`set /measurements/usb_z` fails once the node is an object rather than an array,
and a bare `set /measurements` would drop the other keys.

Values appear live in every open view of the artifact. Typing in the panel
writes back to the same paths.

## Regenerating the model

The artifact cannot run Python, so its **Regenerate** button does not rebuild
anything. It records a request and shows honestly where things stand.

Pressing it writes `buildRequest` into the artifact's store:

```json
{
  "id": "bmwzwmdm9",
  "at": "2026-11-28T04:22:32.817Z",
  "values": { "usb_z": 8.6, "carrier_t": 1.58 },
  "status": "pending"
}
```

`values` is a snapshot of the panel at the moment of asking, so the agent knows
exactly which numbers were meant even if they change again afterwards.

The agent's side of the contract:

1. Read `/buildRequest`. If `status` is not `pending`, there is nothing to do.
2. Build with those `values`.
3. Mark the request `built` — or `failed` with a `message` — via
   `tv resource json update --artifact <id> /buildRequest '{"status":"built"}'`.

```sh
tv resource json get --artifact <id> /buildRequest
tv resource json update --artifact <id> /buildRequest '{"status":"built"}'
```

The panel reads `status` and `values` back and reports one of:

| Panel says | Meaning |
|---|---|
| No build recorded yet. | `buildRequest` absent |
| Regeneration requested — … still the previous build. | `status: pending`; button locked |
| On screen matches the current values. | `status: built` and values unchanged since |
| Values changed since the last build — … older model. | values now differ from the snapshot |
| Last rebuild failed: … | `status: failed`, with `message` |

That last-but-one state is the useful one day to day: edit a number and the
panel tells you the model on screen no longer reflects it, before you press
anything.

## Layout

Built for a narrow side panel, not a wide desktop window:

- **Controls live in a slim header bar**, not a sidebar. A 236px sidebar starved
  the canvas at side-panel widths and left the model looking "too zoomed in".
  Header + stage means ~95% of the artifact's height goes to the 3D view.
- **Standard views are icon buttons.** Six word labels wrapped the toolbar onto
  three rows at narrow widths; a 24×22px glyph each holds one row, and all six
  fit down to 300px wide. Each cube's `class="hl"` path marks the face you look
  along, so they are distinguishable at a glance instead of being six identical
  boxes. They carry `title` and `aria-label` for tooltips and screen readers.
- **Measurements float at lower right**, translucent with a backdrop blur, and
  collapse to a 28px title bar. Over the model rather than beside it, so the
  canvas keeps its full width.
- **The collapse state persists** in the artifact's store (`panelCollapsed`), not
  localStorage — artifacts run under a CSP sandbox where Web Storage throws
  `SecurityError`. On panels shorter than 420px it starts collapsed.

## What the viewer does

- **Rotation orbits the model centre, always.** Left-drag rotates, right-drag
  pans, wheel zooms toward the cursor.

  Rotating about the point under the cursor was implemented and deliberately
  removed. Pivoting on an off-centre point traces an arc of that radius, so on
  an object that fills the frame the model swings out of view — clicking 90%
  across put the object's extent nearly three screen-widths outside the frame.
  That is arithmetic, not implementation; the pivot offset sets how far it
  swings and no camera library changes it. Cursor-pivot is worth having in a
  large scene where you zoom into a detail, not when the subject is the whole
  frame.

- **The fit is orbit-safe.** The initial distance is the maximum required
  distance over 42 sampled directions, not the distance that fits one pose. A
  tight single-pose fit leaves the camera almost touching the bounding sphere,
  and orbiting toward edge-on then grows the projected extent by about 1.5x and
  spills the model out of frame. That failure reads as "the view blanks out".
  The cost is a slightly wider starting view.

- **The near and far planes track the geometry every frame.** Zooming toward the
  cursor otherwise pushes geometry through the near plane and slices the model
  open; deriving the planes once at fit time leaves the model vanishing when you
  zoom out.

- **`renderer.setSize(w, h, true)`** — the third argument must stay `true`. With
  `false`, three sets only the drawing buffer and leaves CSS size alone, so on a
  retina display (devicePixelRatio 2) the canvas lays out at twice the stage
  size and you see the top-left quarter of a correctly fitted image. It reads
  as "zoomed in, cut off", and every projection measurement still reports a
  perfect fit, which makes it expensive to diagnose.

- **The panel sits beside the canvas, not over it.** Overlaid, it covered a third
  of a narrow canvas and hid part of the model.

## Debug surface

`window.__dbg` exposes `pos`, `target`, `dist`, `box`, `insideModel`, `lastFit`,
`frustum`, `canvas()`, and `coverage()` (projected NDC extent plus an `inside`
flag). Useful for driving the page from a browser automation tool and asserting
the model is actually in frame rather than eyeballing a screenshot.

## Dependencies

three.js r160 and its `STLLoader` and `OrbitControls`, loaded from jsDelivr via
the import map in `index.html`. Nothing is vendored, so the artifact needs
network access to render.

## Non-goals

- Not a slicer: no layer preview, no support or overhang analysis.
- No editing of geometry. The model is read-only.
- One model per artifact. For a second model, create a second artifact.
