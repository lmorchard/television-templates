/**
 * STL viewer — orbitable model with standard views and a measurement panel.
 *
 * Everything here is deliberately generic. The per-artifact configuration comes
 * from the JSON store (see README.md); nothing about the model is hardcoded.
 */
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const statusEl = document.getElementById('status');
const dimsEl = document.getElementById('dims');
const statEl = document.getElementById('stat');
const titleEl = document.getElementById('title');
const notesEl = document.getElementById('notes');
const rowsEl = document.getElementById('meas-rows');
const stage = document.getElementById('stage');
const floatPanel = document.getElementById('float-panel');
const floatToggle = document.getElementById('float-toggle');

function say(msg, cls = '') {
  statusEl.textContent = msg;
  statusEl.className = 'status' + (cls ? ' ' + cls : '');
}

// ---------------------------------------------------------------
// Floating panel collapse
// ---------------------------------------------------------------
// Remembered across reloads in this artifact's store, not localStorage —
// artifacts run under a CSP sandbox where Web Storage throws SecurityError.
let collapsePref = null;

function setCollapsed(collapsed) {
  floatPanel.dataset.collapsed = collapsed ? 'true' : 'false';
  floatToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
}

floatToggle.addEventListener('click', () => {
  const next = floatPanel.dataset.collapsed !== 'true';
  setCollapsed(next);
  if (collapsePref && typeof collapsePref === 'function') collapsePref(next);
});

// Start collapsed on very short panels, where the card would cover the model.
setCollapsed(window.innerHeight < 420);

// ---------------------------------------------------------------
// Defaults — overridden by the artifact's store
// ---------------------------------------------------------------
const cfg = {
  modelPath: 'model.stl',
  modelUrl: null,
  layers: [],
  title: 'Model',
  units: 'mm',
  dimensionDecimals: 1,
  measurementFields: [],
  notes: null,
};

// ---------------------------------------------------------------
// Scene
// ---------------------------------------------------------------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x131313);

const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 8000);
camera.up.set(0, 0, 1);        // STL out of CAD is usually Z-up

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.localClippingEnabled = true;
stage.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.09;
controls.zoomSpeed = 1.1;
controls.zoomToCursor = true;
controls.screenSpacePanning = true;

// Warm key, cool fill, so chamfers read.
scene.add(new THREE.HemisphereLight(0x445566, 0x1a1512, 1.1));
const key = new THREE.DirectionalLight(0xfff0d8, 2.0);
key.position.set(60, -80, 110); scene.add(key);
const fill = new THREE.DirectionalLight(0x88aaff, 0.7);
fill.position.set(-90, 70, 40); scene.add(fill);
const rim = new THREE.DirectionalLight(0xffffff, 0.5);
rim.position.set(0, 0, -120); scene.add(rim);

// Bed grid, Z-up: GridHelper is built in the XZ plane, so rotate into XY.
const grid = new THREE.GridHelper(240, 24, 0x3a352d, 0x232019);
grid.rotation.x = Math.PI / 2;
scene.add(grid);

// ---------------------------------------------------------------
// Model + framing
// ---------------------------------------------------------------
const VIEW_DIR = new THREE.Vector3(0.62, -0.72, 0.55).normalize();
const STANDARD = {
  iso:   new THREE.Vector3(0.62, -0.72, 0.55),
  top:   new THREE.Vector3(0, 0, 1),
  front: new THREE.Vector3(0, -1, 0),
  back:  new THREE.Vector3(0, 1, 0),
  right: new THREE.Vector3(1, 0, 0),
  left:  new THREE.Vector3(-1, 0, 0),
};
let viewDir = VIEW_DIR.clone();

let modelBox = new THREE.Box3();
let fitDist = 100;
let fitDiag = 1;
let lastFit = null;

const Z_UP = new THREE.Vector3(0, 0, 1);

/**
 * Distance at which the box's projected extent equals `fill`, viewed along
 * `dirVec` with the camera aimed at the model centre (origin).
 */
function requiredDistAlong(dirVec, fill, corners, tanV, tanH) {
  const dir = dirVec.clone().normalize();
  const fwd = dir.clone().negate();

  let right = new THREE.Vector3().crossVectors(fwd, Z_UP);
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();

  // conservative first guess
  let dist = 0;
  for (const p of corners) {
    const along = p.dot(dir);
    const needH = Math.abs(p.dot(right)) / tanH;
    const needV = Math.abs(p.dot(up)) / tanV;
    dist = Math.max(dist, along + Math.max(needH, needV));
  }

  // refine against the real projected extent
  for (let i = 0; i < 10; i++) {
    const camPos = dir.clone().multiplyScalar(dist);
    let ext = 0;
    let ok = true;
    for (const p of corners) {
      const rel = p.clone().sub(camPos);
      const depth = rel.dot(fwd);
      if (depth <= 1e-6) { ok = false; break; }
      ext = Math.max(ext,
        Math.abs(rel.dot(right)) / (depth * tanH),
        Math.abs(rel.dot(up)) / (depth * tanV));
    }
    if (!ok) { dist *= 1.2; continue; }
    if (Math.abs(ext - fill) < 0.004) break;
    dist *= Math.pow(ext / fill, 0.85);
  }
  return dist;
}

/** Projected NDC extent of the whole model box. */
function projectBoxExtents() {
  if (modelBox.isEmpty()) return null;
  const b = modelBox;
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  for (const x of [b.min.x, b.max.x])
    for (const y of [b.min.y, b.max.y])
      for (const z of [b.min.z, b.max.z]) {
        const p = new THREE.Vector3(x, y, z);
        if (p.clone().sub(camera.position).dot(fwd) <= 1e-6) return null;
        const n = p.project(camera);
        uMin = Math.min(uMin, n.x); uMax = Math.max(uMax, n.x);
        vMin = Math.min(vMin, n.y); vMax = Math.max(vMax, n.y);
      }
  return { uMin, uMax, vMin, vMax };
}

/**
 * Fit so the whole box stays in frame at EVERY orbit angle.
 *
 * Fitting tightly for one pose leaves no headroom: the camera ends up almost
 * touching the bounding sphere, and orbiting toward an edge-on angle grows the
 * projected extent by ~1.5x so the object spills out of frame. That is what
 * "rotation blanks out" looks like from the outside.
 *
 * So take the maximum required distance over a sphere of sample directions. The
 * initial view sits slightly further back, and no rotation can push the model
 * off screen.
 */
function fitCameraToBox(fill = 0.88) {
  if (modelBox.isEmpty()) return;

  const size = modelBox.getSize(new THREE.Vector3());
  const half = size.clone().multiplyScalar(0.5);

  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const tanH = tanV * camera.aspect;

  const corners = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1])
        corners.push(new THREE.Vector3(sx * half.x, sy * half.y, sz * half.z));

  let dist = requiredDistAlong(viewDir, fill, corners, tanV, tanH);

  const SAMPLES = 42;
  for (let i = 0; i < SAMPLES; i++) {
    // golden-angle spiral over the sphere
    const t = (i + 0.5) / SAMPLES;
    const phi = Math.acos(1 - 2 * t);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const d = new THREE.Vector3(
      Math.sin(phi) * Math.cos(theta),
      Math.sin(phi) * Math.sin(theta),
      Math.cos(phi),
    );
    dist = Math.max(dist, requiredDistAlong(d, fill, corners, tanV, tanH));
  }

  // Orbit centre is the model centre, exactly. The camera looks at `target` and
  // OrbitControls orbits `target`, so the 3D centre projects to screen centre by
  // definition — which makes "rotate about the model centre" literally true and
  // keeps the object in frame through a full orbit.
  camera.position.copy(viewDir).normalize().multiplyScalar(dist);
  fitDist = dist;
  fitDiag = size.length();
  camera.near = Math.max(0.5, dist - fitDiag * 0.7);
  camera.far = dist + fitDiag * 1.8;
  camera.updateProjectionMatrix();

  controls.target.set(0, 0, 0);
  controls.update();

  const c = projectBoxExtents();
  lastFit = {
    achieved: c ? +Math.max((c.uMax - c.uMin) / 2, (c.vMax - c.vMin) / 2).toFixed(3) : null,
    dist: +dist.toFixed(1),
  };
  if (statEl) {
    statEl.textContent =
      `fill ${lastFit.achieved} · dist ${lastFit.dist} · aspect ${camera.aspect.toFixed(2)}`;
  }
}

function frame(obj, size, isReload = false) {
  modelBox.setFromObject(obj);
  const ctr = modelBox.getCenter(new THREE.Vector3());
  obj.position.sub(ctr);           // put the model centre at the origin
  if (!obj.parent) scene.add(obj);
  modelBox.setFromObject(obj);     // re-measure AFTER centring
  grid.position.z = modelBox.min.z;

  if (!isReload) {
    fitCameraToBox();
  } else {
    updateCutPlane();
  }
  const d = cfg.dimensionDecimals ?? 1;
  dimsEl.textContent =
    `${size.x.toFixed(d)} × ${size.y.toFixed(d)} × ${size.z.toFixed(d)} ${cfg.units}`;
}

// ---------------------------------------------------------------
// Standard views
// ---------------------------------------------------------------
document.querySelectorAll('#views button').forEach(btn => {
  btn.addEventListener('click', () => {
    const v = STANDARD[btn.dataset.view];
    if (!v) return;
    viewDir.copy(v).normalize();
    // straight-down views have a degenerate up vector for the basis
    if (Math.abs(viewDir.z) > 0.999) viewDir.set(0.001, -0.001, 1).normalize();
    fitCameraToBox();
  });
});

document.getElementById('reset').addEventListener('click', () => {
  viewDir.copy(VIEW_DIR);
  fitCameraToBox();
});

// ---------------------------------------------------------------
// Measurement fields
// ---------------------------------------------------------------
function renderMeasurementRows() {
  rowsEl.textContent = '';
  if (!cfg.measurementFields || !cfg.measurementFields.length) {
    document.getElementById('meas-section').hidden = true;
    return;
  }
  document.getElementById('meas-section').hidden = false;
  for (const m of cfg.measurementFields) {
    const row = document.createElement('div');
    row.className = 'row';

    const label = document.createElement('label');
    label.setAttribute('for', 'm_' + m.key);
    label.textContent = m.label;

    const input = document.createElement('input');
    input.id = 'm_' + m.key;
    input.type = 'number';
    input.step = m.step ?? 0.1;
    input.min = '0';

    const unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = cfg.units;

    row.append(label, input, unit);
    rowsEl.append(row);
  }
}

// ---------------------------------------------------------------
// Regenerate request
// ---------------------------------------------------------------
// The artifact cannot run Python, so this does not rebuild anything. It writes
// a request into the store and snapshots the values at the moment of asking,
// so:
//   - the agent has an unambiguous signal, with the exact inputs attached
//   - the panel can say honestly whether what is on screen matches those inputs
//   - pressing it twice does not silently queue two builds
//
// Shape:
//   requests/buildRequest = { id, at, values: {key: value}, status, message }
//
// status: 'pending'  -- asked, not yet built
//         'built'    -- agent built it; `at`/`values` describe what you see
//         'failed'   -- agent tried and failed; `message` says why
const regenBtn = document.getElementById('regen');
const regenState = document.getElementById('regen-state');
let buildRequest = null;
let currentValues = {};
let storeHandles = null;

function readCurrentValues() {
  const out = {};
  for (const m of cfg.measurementFields || []) {
    const el = document.getElementById('m_' + m.key);
    if (!el) continue;
    const v = parseFloat(el.value);
    if (!Number.isNaN(v)) out[m.key] = v;
  }
  return out;
}

function sameValues(a, b) {
  const ka = Object.keys(a || {}).sort();
  const kb = Object.keys(b || {}).sort();
  if (ka.length !== kb.length) return false;
  return ka.every((k, i) => k === kb[i] && Math.abs(a[k] - b[k]) < 1e-9);
}

function renderRegenState() {
  if (!cfg.measurementFields || !cfg.measurementFields.length) {
    document.getElementById('regen-block').hidden = true;
    return;
  }
  document.getElementById('regen-block').hidden = false;

  const status = buildRequest ? buildRequest.status : null;
  const pending = status === 'pending';
  const drifted = pending ? false : !sameValues(currentValues, buildRequest?.values);

  if (pending) {
    regenBtn.disabled = true;
    regenState.className = 'regen-state pending';
    regenState.textContent = 'Regeneration requested — the model below is still the previous build.';
    return;
  }

  regenBtn.disabled = false;

  if (status === 'failed') {
    regenState.className = 'regen-state';
    regenState.textContent = 'Last rebuild failed: ' + (buildRequest.message || 'unknown reason');
    return;
  }

  if (!buildRequest) {
    regenState.className = 'regen-state';
    regenState.textContent = 'No build recorded yet.';
    return;
  }

  if (drifted) {
    regenState.className = 'regen-state pending';
    regenState.textContent = 'Values changed since the last build — on screen is the older model.';
    return;
  }

  regenState.className = 'regen-state ok';
  regenState.textContent = 'On screen matches the current values.';
}

regenBtn.addEventListener('click', async () => {
  if (!storeHandles) {
    say('no store — cannot record a request', 'err');
    return;
  }
  const values = readCurrentValues();
  const req = {
    id: 'b' + Date.now().toString(36),
    at: new Date().toISOString(),
    values,
    status: 'pending',
  };
  regenBtn.disabled = true;
  try {
    await storeHandles.set(storeHandles.ref(storeHandles.db, 'buildRequest'), req);
    say('regeneration requested', 'ok');
  } catch (e) {
    regenBtn.disabled = false;
    say('request failed: ' + e.message, 'err');
  }
});

// Keep the drift indicator honest as you type, without writing anything.
document.addEventListener('input', () => {
  currentValues = readCurrentValues();
  renderRegenState();
});

// ---------------------------------------------------------------
// Layout, depth range, zoom limits, render loop
// ---------------------------------------------------------------
function resize() {
  const w = stage.clientWidth || 1;
  const h = stage.clientHeight || 1;
  // updateStyle MUST be true. With `false`, three sets only the drawing buffer
  // and leaves the CSS size alone, so on a retina display (devicePixelRatio 2)
  // the canvas lays out at twice the stage size and you see the top-left
  // quarter of a correctly fitted image. That reads as "zoomed in, cut off",
  // and every projection measurement still reports a perfect fit.
  renderer.setSize(w, h, true);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (!modelBox.isEmpty()) fitCameraToBox();
}

/**
 * Keep the near plane outside the geometry and the far plane beyond it, so
 * zooming toward the cursor never slices the model open and zooming out never
 * clips it into the void.
 */
function keepFrustumAlive() {
  if (modelBox.isEmpty()) return;
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);

  let minD = Infinity, maxD = -Infinity;
  const b = modelBox;
  for (const x of [b.min.x, b.max.x])
    for (const y of [b.min.y, b.max.y])
      for (const z of [b.min.z, b.max.z]) {
        const d = new THREE.Vector3(x, y, z).sub(camera.position).dot(fwd);
        minD = Math.min(minD, d); maxD = Math.max(maxD, d);
      }

  const near = Math.max(0.5, minD * 0.5);
  const far = Math.max(maxD * 1.6, near * 10);
  if (Math.abs(near - camera.near) > 1e-3 || Math.abs(far - camera.far) > 1e-3) {
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  }
}

/** Keep zoom within sensible bounds relative to the fitted distance. */
function keepDistanceLimits() {
  if (!fitDist) return;
  controls.minDistance = fitDist * 0.15;
  controls.maxDistance = fitDist * 4;
}

renderer.setAnimationLoop(() => {
  controls.update();
  keepFrustumAlive();
  keepDistanceLimits();
  renderer.render(scene, camera);
});

window.addEventListener('resize', resize);

// ---------------------------------------------------------------
// Section Cut, Layers & Exploded View State
// ---------------------------------------------------------------
const layersGroup = new THREE.Group();
scene.add(layersGroup);
let loadedMeshes = [];
let singleMesh = null;

// Section cut state
let cutActive = false;
let cutAxis = 'Z';
let cutPercent = 100;
const clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 100000);

const cutToggle = document.getElementById('cut-toggle');
const cutWrap = document.getElementById('cut-slider-wrap');
const cutAxisEl = document.getElementById('cut-axis');
const cutSlider = document.getElementById('cut-slider');
const cutVal = document.getElementById('cut-val');

function updateCutPlane() {
  if (!cutActive || modelBox.isEmpty()) {
    clipPlane.set(new THREE.Vector3(0, 0, -1), 100000);
    return;
  }
  const min = modelBox.min;
  const max = modelBox.max;
  const t = cutPercent / 100;

  if (cutAxis === 'Z') {
    const val = min.z + t * (max.z - min.z);
    clipPlane.set(new THREE.Vector3(0, 0, -1), val);
  } else if (cutAxis === 'Y') {
    const val = min.y + t * (max.y - min.y);
    clipPlane.set(new THREE.Vector3(0, -1, 0), val);
  } else if (cutAxis === 'X') {
    const val = min.x + t * (max.x - min.x);
    clipPlane.set(new THREE.Vector3(-1, 0, 0), val);
  }
}

if (cutToggle) {
  cutToggle.addEventListener('click', () => {
    cutActive = !cutActive;
    cutToggle.setAttribute('aria-pressed', cutActive ? 'true' : 'false');
    if (cutWrap) cutWrap.hidden = !cutActive;
    updateCutPlane();
  });
}
if (cutAxisEl) {
  cutAxisEl.addEventListener('change', () => {
    cutAxis = cutAxisEl.value;
    updateCutPlane();
  });
}
if (cutSlider) {
  cutSlider.addEventListener('input', () => {
    cutPercent = parseFloat(cutSlider.value);
    if (cutVal) cutVal.textContent = Math.round(cutPercent) + '%';
    updateCutPlane();
  });
}

// Exploded view
let explodePercent = 0;
const explodeRow = document.getElementById('explode-row');
const explodeSlider = document.getElementById('explode-slider');
const explodeVal = document.getElementById('explode-val');

function updateExplode() {
  const factor = (explodePercent / 100) * (fitDiag * 0.45);
  for (const item of loadedMeshes) {
    const vec = item.layer?.explode || [0, 0, 1];
    item.mesh.position.set(
      item.basePos.x + vec[0] * factor,
      item.basePos.y + vec[1] * factor,
      item.basePos.z + vec[2] * factor
    );
  }
}

if (explodeSlider) {
  explodeSlider.addEventListener('input', () => {
    explodePercent = parseFloat(explodeSlider.value);
    if (explodeVal) explodeVal.textContent = Math.round(explodePercent) + '%';
    updateExplode();
  });
}

// Layers list UI
const layersSection = document.getElementById('layers-section');
const layersList = document.getElementById('layers-list');

function renderLayersUI() {
  if (!cfg.layers || !cfg.layers.length) {
    if (layersSection) layersSection.hidden = true;
    return;
  }
  if (layersSection) layersSection.hidden = false;
  if (explodeRow) explodeRow.hidden = cfg.layers.length < 2;
  if (!layersList) return;
  layersList.innerHTML = '';

  for (const layer of cfg.layers) {
    const row = document.createElement('div');
    row.className = 'layer-row';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'layer-vis';
    cb.checked = layer.visible !== false;

    const chip = document.createElement('span');
    chip.className = 'layer-chip';
    const hexColor = typeof layer.color === 'number'
      ? '#' + layer.color.toString(16).padStart(6, '0')
      : (typeof layer.color === 'string' ? layer.color : '#d28a42');
    chip.style.backgroundColor = hexColor;

    const label = document.createElement('span');
    label.className = 'layer-name';
    label.textContent = layer.name || layer.key;

    const opSlider = document.createElement('input');
    opSlider.type = 'range';
    opSlider.min = '0';
    opSlider.max = '100';
    opSlider.value = Math.round((layer.opacity != null ? layer.opacity : 1.0) * 100);
    opSlider.className = 'layer-op-slider';
    opSlider.title = 'Opacity';

    cb.addEventListener('change', () => {
      const item = loadedMeshes.find(m => m.key === layer.key);
      if (item) item.mesh.visible = cb.checked;
    });

    opSlider.addEventListener('input', () => {
      const item = loadedMeshes.find(m => m.key === layer.key);
      if (item && item.mesh.material) {
        const val = parseInt(opSlider.value, 10) / 100;
        item.mesh.material.opacity = val;
        item.mesh.material.transparent = val < 1.0;
        item.mesh.material.needsUpdate = true;
      }
    });

    row.appendChild(cb);
    row.appendChild(chip);
    row.appendChild(label);
    row.appendChild(opSlider);
    layersList.appendChild(row);
  }
}

// ---------------------------------------------------------------
// Load configuration, then the model
// ---------------------------------------------------------------
async function readConfig() {
  try {
    const { getStore, ref, onValue } = await import('/sdk/v1/resources.js');
    const db = getStore();
    await new Promise((resolve) => {
      onValue(ref(db, '/'), (snap) => {
        const v = snap.val() || {};
        if (typeof v.modelPath === 'string') cfg.modelPath = v.modelPath;
        if (typeof v.modelUrl === 'string') cfg.modelUrl = v.modelUrl;
        if (Array.isArray(v.layers)) cfg.layers = v.layers;
        if (typeof v.title === 'string') cfg.title = v.title;
        if (typeof v.units === 'string') cfg.units = v.units;
        if (typeof v.dimensionDecimals === 'number') cfg.dimensionDecimals = v.dimensionDecimals;
        if (Array.isArray(v.measurementFields)) cfg.measurementFields = v.measurementFields;
        if (typeof v.notes === 'string') cfg.notes = v.notes;
        resolve();
      }, { onlyOnce: true });
      // Don't hang forever if the store never answers.
      setTimeout(resolve, 3000);
    });
    // Return the store so the caller can bind inputs and persist UI state.
    // Returning nothing here silently disabled every measurement binding.
    return db;
  } catch (e) {
    // No store (e.g. outside Television): fall back to the defaults so the
    // page still renders the bundled model.
    console.warn('store unavailable, using defaults:', e.message);
    return null;
  }
}

function loadModel(isReload = false) {
  titleEl.textContent = cfg.title;

  if (cfg.notes) {
    notesEl.textContent = cfg.notes;
    notesEl.hidden = false;
  }

  const cacheBust = isReload ? `?t=${Date.now()}` : '';

  if (cfg.layers && cfg.layers.length > 0) {
    while (layersGroup.children.length > 0) {
      layersGroup.remove(layersGroup.children[0]);
    }
    loadedMeshes = [];
    if (singleMesh) {
      scene.remove(singleMesh);
      singleMesh = null;
    }

    say('loading layers…');
    const loader = new STLLoader();
    const promises = cfg.layers.map(layer => {
      const layerUrl = ('./' + layer.path.replace(/^\.?\//, '')) + cacheBust;
      return new Promise((resolve, reject) => {
        loader.load(layerUrl, (geo) => {
          geo.computeVertexNormals();
          const col = typeof layer.color === 'number'
            ? layer.color
            : (layer.color ? parseInt(String(layer.color).replace('#', ''), 16) : 0xd28a42);
          const isTrans = !!layer.transparent || (layer.opacity != null && layer.opacity < 1.0);
          const mat = new THREE.MeshStandardMaterial({
            color: Number.isNaN(col) ? 0xd28a42 : col,
            metalness: 0.08,
            roughness: 0.62,
            transparent: isTrans,
            opacity: layer.opacity != null ? layer.opacity : 1.0,
            clippingPlanes: [clipPlane],
            clipShadows: true,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.visible = layer.visible !== false;
          layersGroup.add(mesh);
          loadedMeshes.push({
            key: layer.key,
            layer,
            mesh,
            basePos: mesh.position.clone()
          });
          resolve();
        }, undefined, (err) => reject(new Error(`Layer ${layer.name || layer.key}: ${err.message}`)));
      });
    });

    Promise.all(promises).then(() => {
      modelBox.setFromObject(layersGroup);
      const size = modelBox.getSize(new THREE.Vector3());
      frame(layersGroup, size, isReload);
      for (const item of loadedMeshes) {
        item.basePos.copy(item.mesh.position);
      }
      updateCutPlane();
      say('all layers loaded', 'ok');
    }).catch(err => {
      say(`could not load layers — ${err.message}`, 'err');
    });

  } else {
    const rawUrl = cfg.modelUrl || './' + cfg.modelPath.replace(/^\.?\//, '');
    const url = rawUrl + cacheBust;

    new STLLoader().load(url,
      (geo) => {
        geo.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({
          color: 0xd28a42, metalness: 0.08, roughness: 0.62,
          clippingPlanes: [clipPlane],
          clipShadows: true,
        });
        if (singleMesh) scene.remove(singleMesh);
        singleMesh = new THREE.Mesh(geo, mat);
        modelBox.setFromObject(singleMesh);
        const size = modelBox.getSize(new THREE.Vector3());
        frame(singleMesh, size, isReload);
        updateCutPlane();
        say('model loaded', 'ok');
      },
      undefined,
      (err) => say(`could not load ${url} — ${err.message}`, 'err'),
    );
  }
}

// ---------------------------------------------------------------
// Boot
// ---------------------------------------------------------------
(async function boot() {
  renderMeasurementRows();
  renderLayersUI();
  resize();
  const db = await readConfig();
  renderMeasurementRows();
  renderLayersUI();
  loadModel();
  currentValues = readCurrentValues();
  renderRegenState();

  // Bind measurement inputs to the store, if we have one.
  if (!db) return;
  try {
    const { ref, onValue, set } = await import('/sdk/v1/resources.js');

    // Persist the floating panel's collapsed state with the rest of the config.
    collapsePref = (collapsed) => {
      set(ref(db, 'panelCollapsed'), collapsed).catch(() => {});
    };

    onValue(ref(db, '/'), (snap) => {
      const v = snap.val() || {};
      if (typeof v.panelCollapsed === 'boolean') {
        setCollapsed(v.panelCollapsed);
      }
    }, { onlyOnce: true });

    onValue(ref(db, 'measurements'), (snap) => {
      const v = snap.val() || {};
      for (const m of cfg.measurementFields) {
        const el = document.getElementById('m_' + m.key);
        if (el && v[m.key] != null && document.activeElement !== el) el.value = v[m.key];
      }
      currentValues = readCurrentValues();
      renderRegenState();
    });
    for (const m of cfg.measurementFields) {
      const el = document.getElementById('m_' + m.key);
      if (!el) continue;
      el.addEventListener('change', async () => {
        const val = parseFloat(el.value);
        if (Number.isNaN(val)) return;
        try {
          await set(ref(db, `measurements/${m.key}`), val);
          say(`${m.key} = ${val} saved`, 'ok');
        } catch (e) {
          say('write failed: ' + e.message, 'err');
        }
      });
    }

    // Watch the build request so the panel reflects what the agent did with it,
    // and hot-reload the mesh when status transitions to 'built'.
    storeHandles = { db, ref, onValue, set };
    let lastBuiltId = null;
    onValue(ref(db, 'buildRequest'), (snap) => {
      buildRequest = snap.val() || null;
      renderRegenState();
      if (buildRequest && buildRequest.status === 'built' && lastBuiltId !== buildRequest.id) {
        lastBuiltId = buildRequest.id;
        say('rebuild detected — reloading mesh', 'ok');
        loadModel(true);
      }
    });
  } catch (e) {
    say('store unavailable — preview only', 'err');
  }
})();

// Debug surface, handy when driving the page from a browser automation tool.
window.__dbg = {
  get pos() { return camera.position.toArray().map(n => +n.toFixed(2)); },
  get target() { return controls.target.toArray().map(n => +n.toFixed(2)); },
  get dist() { return +camera.position.distanceTo(controls.target).toFixed(2); },
  get box() {
    if (modelBox.isEmpty()) return null;
    return { min: modelBox.min.toArray().map(n => +n.toFixed(2)),
             max: modelBox.max.toArray().map(n => +n.toFixed(2)),
             size: modelBox.getSize(new THREE.Vector3()).toArray().map(n => +n.toFixed(2)) };
  },
  get insideModel() {
    return modelBox.isEmpty() ? null : modelBox.containsPoint(camera.position);
  },
  get lastFit() { return lastFit; },
  get frustum() { return { near: +camera.near.toFixed(2), far: +camera.far.toFixed(2) }; },
  canvas() {
    const c = renderer.domElement, s = stage;
    return { css: { w: c.clientWidth, h: c.clientHeight },
             stage: { w: s.clientWidth, h: s.clientHeight },
             buffer: { w: c.width, h: c.height },
             dpr: devicePixelRatio };
  },
  coverage() {
    const c = projectBoxExtents();
    if (!c) return { x: [NaN, NaN], y: [NaN, NaN], inside: false };
    return {
      x: [+c.uMin.toFixed(3), +c.uMax.toFixed(3)],
      y: [+c.vMin.toFixed(3), +c.vMax.toFixed(3)],
      inside: c.uMin >= -1 && c.uMax <= 1 && c.vMin >= -1 && c.vMax <= 1,
    };
  },
};
