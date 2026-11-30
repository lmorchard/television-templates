# Television Artifact Templates

A collection of reusable artifact templates for [Television](https://television.run) (v1.6.0+).

Each template in this repository provides pre-built interactive UI, Three.js / WebGL visualization, and bi-directional JSON store contracts designed for both human review and autonomous agent workflows.

---

## Included Templates

### 1. `stl-viewer` (v1.1.0)
An interactive 3D CAD inspection and calibration workbench:
- **Interactive Orbit:** Standard orthographic & isometric viewing angles, camera centering, responsive grid.
- **Dynamic Section Cuts:** GPU-accelerated local clipping planes along Z, Y, or X axes with a depth scrubber. Allows inspecting interior voids, pause planes, and ceiling thickness before slicing.
- **Multi-Mesh Assembly Layers:** Display multiple STLs simultaneously (e.g. outer enclosure + captive magnets or fasteners). Includes individual layer visibility toggles and opacity/transparency sliders for X-ray inspection.
- **Exploded View:** Smooth offset slider separating multi-part assemblies along custom explosion vectors.
- **Bi-directional Measurements Panel:** Real-time synchronized numeric fields bound to Television's JSON store (`/measurements`).
- **Closed-Loop Regeneration:** Honest `buildRequest` contract. When the operator hits **Regenerate**, the viewer logs a build request; when an agent or builder updates `/buildRequest/status` to `"built"`, the viewer hot-reloads the geometry without a page refresh.

### 2. `story-loom` (v1.0.0)
A spatial, Nabokov-style visual loom and Tinderbox-inspired card board for authoring and assembling braided, multi-strand narratives:
- **Quick Spark Hopper:** Top-of-page text bar to immediately dump dialogue scraps or sensory observations into any strand or the Carrier Bag.
- **Parallel Braid Lanes:** Configurable horizontal lanes for tracking parallel character threads and story arcs.
- **The Carrier Bag:** Holding area for unplaced ideas, thematic invariants, and dialogue notes waiting for a timeline home.
- **Slide-Over Detail Drawer:** Full editor for titles, POV, phases (`prequel`, `phase-1`, `phase-2`, `phase-3`, `unplaced`), status (`spark`, `rough-draft`, `finished`, `planned`), and draft text.
- **Compiled Markdown Export:** One-click export compiling the entire braided manuscript in order of Phase and Strand.

---

## Installation

Clone this repository and run the install script:

```bash
git clone https://github.com/lmorchard/television-templates.git
cd television-templates
./install.sh
```

Or set `TV_HOME` explicitly:
```bash
TV_HOME="/path/to/television" ./install.sh
```

Verify with:
```bash
tv templates list
tv templates show stl-viewer
```

---

## Creating an Artifact from a Template

Television 1.6+ supports single-transaction artifact creation and store seeding:

```bash
tv create-artifact \
  --channel "<channel-id>" \
  --template stl-viewer \
  --title "Turtle Magnet Base — v2.0" \
  --data '{
    "title": "Turtle Magnet Base — v2.0",
    "layers": [
      {"key": "shell", "name": "Outer Enclosure", "path": "model.stl", "color": 13797954, "opacity": 0.45, "transparent": true},
      {"key": "magnets", "name": "19x Magnets", "path": "magnets.stl", "color": 4499711, "opacity": 1.0}
    ],
    "measurementFields": [
      {"key": "pause_height", "label": "Pause (mm)", "step": 0.1},
      {"key": "skin_thickness", "label": "Skin (mm)", "step": 0.05}
    ],
    "measurements": {
      "pause_height": 2.8,
      "skin_thickness": 0.6
    }
  }' \
  --no-focus
```

---

## Architecture & Authoring Contract

Television templates follow a strict contract:
- `manifest.json`: Defines name, description, SemVer version, display geometry, and Draft 2020-12 `dataSchema`.
- `index.html`: Entry point served in an opaque-origin sandboxed iframe (`SANDBOX_POLICY`).
- `data.json`: Optional starting store value.
- Store SDK: Uses `/sdk/v1/resources.js` for reactive real-time database binding.
- Chroot Isolation: Artifacts only fetch local files physically residing inside their own artifact folder.
