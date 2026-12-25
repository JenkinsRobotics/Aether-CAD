# Developer notes

Working notes for contributors, newest first where dated. The product overview is in [README.md](README.md).

## GitHub checkout handoff — 2026-10-10

Active development is now in `Aether-CAD`. The existing app snapshot was
imported from `Temp Aether` into this GitHub-linked checkout. Source history and
original starter files are preserved there; this checkout keeps its GitHub
history and origin. No upload or running-installation cutover was performed.
Studio (server, Drive and shared packages) lives in `../AetherStudio`.
Earlier migration notes below describe historical folder names.

## Local repository handoff — 2026-10-09

This is the new local development home. The folder split, package boundaries,
setup/build integration and local Git history are complete. The original monorepo
remains the running deployment and historical backup. The GitHub origin is configured; see SOURCE_HISTORY.json.
See [development setup](../AetherStudio/LOCAL_DEVELOPMENT.md) and
[verification](../AetherStudio/migration/LOCAL_STRUCTURE_COMPLETE.md).
The earlier extraction notes below describe the initial snapshot.

# aether-cad

Local migration candidate for Aether. Extracted from the current working source,
including uncommitted changes. **Production still uses the original Aether Studio
checkout.** Read [MIGRATION.md](docs/releases/MIGRATION.md) before switching development to this folder.

## Repository layout

- `Aether CAD.app` — the macOS desktop app (Swift on the system's WebKit; build it with `npm run desktop:mac`).
- `docs/` — All documentation: architecture, file formats, release guides, roadmaps, benchmarks, and AI-agent notes ([docs/README.md](docs/README.md)).
- `aether-engine/` — Core parametric geometry engine (OpenCASCADE WASM, document contracts, sketch solver, drawing projection).
- `src/` — Frontend application organized by domain (`app/`, `core/`, `ui/`, `modeling/`, `sketch/`, `assembly/`, `drawing/`, `viewport/`, `document/`, `ai/`, `automation/`).
- `desktop/` — The desktop apps: macOS (Swift, `desktop/mac`) and Windows (Tauri, `desktop/windows`) ([desktop/README.md](desktop/README.md)).
- `service/` — Python worker and headless CAD automation runtime.
- `examples/`, `public/`, `assets/`, `gallery/`, `scripts/`, `tools/`, `vendor/` — Examples, static assets, branding, verification tooling, and pinned packages.

## Build

Use Node 22.12+, npm and Git LFS. For the current development branch:

```sh
git clone --branch alpha-0.2 https://github.com/JenkinsRobotics/Aether-CAD.git
cd Aether-CAD
git lfs install --local
git lfs pull
python3 tools/fetch-vendor.py
npm --prefix aether-engine ci
npm ci
npm run build
```

### Work with only this repository

A clone of this repository is enough to build, test, run and package Aether CAD. No Aether Studio server and no
sibling repository is needed (checked 2026-11-22 from a fresh clone: install, build, `npm test` and the macOS package).

```sh
npm test                               # unit tests
npm --prefix aether-engine test        # engine tests
python3 -m pip install pyinstaller==6.16.0
python3 desktop/build-service.py       # the local CAD service the desktop app starts
npm run desktop:start                  # the Windows (Tauri) app, from dist/ (run `npm run build` after source changes)
npm run desktop:mac                    # the Mac app, Aether CAD.app; npm run desktop:package makes the Windows installer
```

The browser checks in `scripts/verify-*.mjs` need Playwright. They look for it in a sibling Studio checkout unless told
otherwise; with only this repository:

```sh
npm install --no-save --ignore-scripts @playwright/test@1.65.0
AETHER_PLAYWRIGHT_PACKAGE="$PWD/package.json" node scripts/verify-desktop.mjs
```

`verify-desktop.mjs` drives the Windows app and runs on Windows only.

`npm run dev` proxies `/api` and `/icons` to a Studio server (`AETHER_DEV_SERVER`, default `https://localhost:8780`);
without one, use `npm run desktop:start` or `npm run dev:test-window`. Scripts under `scripts/examples/collection/`
that start an isolated host are Studio integration checks and need the Studio checkout.

Shared Aether packages are versioned archives under `vendor/`, with lockfile
integrity checks. Large assets archives use Git LFS; all six current packages are
included in this branch. The fetch command verifies their pinned hashes. No
frontend imports source from the original checkout. Archives
are temporary local distribution until the package registry is configured.
The platform serves these builds using `aether-platform/projects.json`.

The existing product README is retained as `docs/releases/README.pre-split.md` where present.
Some older paths in historical documentation refer to the former monorepo.

The Aether engine (`aether-engine/`: OpenCASCADE as WebAssembly with a TypeScript modeling
layer) is the product's only engine; it runs in a worker in the browser and in-process under
Node for the agent runner and tests. Before running engine tests, run `npm ci` inside
`aether-engine/`. The FreeCAD reference it was proven against was deleted on 2026-10-20
(see `AGENTS.md`; archive in `../AetherStudio/migration/archive/freecad-reference-20261020/`).

## Installed service release check

`aether-cad-service` 0.2.0a5 packages the Node runner (`runtime/runner.mjs`) with its
OpenCASCADE kernel (`runtime/replicad_single.wasm`) and attribution, plus the Python archive
that orchestrates agent commands, programs and project containers. The host needs Node and
Python; no FreeCAD. The existing Animation workspace-protocol dependency is still explicit.

Run from this repository using the platform development environment:

```sh
node scripts/build-automation.mjs
PYTHONPATH=service:../AetherStudio AETHER_TEST_NATIVE=1 ../AetherStudio/.venv/bin/python -m pytest service/tests -q
```

The service release test builds and extracts a wheel, imports it in an isolated
Python process outside the checkout, then tests native rebuild, invalid-input
recovery and STEP export/reimport. The environment flag enables the native wheel
check; without it, that test explicitly skips. A release verification must use
both commands above. This is service packaging, not a desktop installer or full
CAD feature-parity certification.

## Platform compatibility and first-release checks

The service ships `compatibility.json` alongside its Python modules. Platform API
identity is validated before service construction. The manifest also pins the
frontend/service versions and exact shared UI/session/sketch/artwork archives.
Change these pins intentionally when updating dependencies; archives are immutable.
This service requires Aether Platform 0.2.0a4 or newer.

From the sibling platform checkout, run
`.venv/bin/python suite.py release --workers 2` for the combined Map/CAD framework
acceptance. This includes production builds, shared UI, permissions/history/agent
regressions, installed-wheel checks, Map playback, and required native CAD document
workflows and engine tests. It writes detailed evidence to `.verification/release/`.
Physical device qualification and offline desktop installation remain separate.


## Saved CAD commands and extrusion end offsets

Studio agent connections can inspect saved CAD features and exact native faces,
preview/change extrusion depth or Up-to-next end offset, suppress/restore and
reorder features. Changes use the editor's document/history/translation helpers,
then native rebuild validation and platform revision/history checks. Attached
sketch frames and generated body identities are resolved before saving.
See [agent access](service/aether_cad_service/AGENT_ACCESS.md) for permissions,
installation and limits. Build the frontend/automation bundle before a wheel.
These commands do not access unsaved editor selections or return pixel previews.

Extrude → Up to next now has a signed End offset: positive stops short, negative
extends beyond the stopping face. It persists through reopen and recomputes when
upstream geometry moves. This native mode currently requires a fully covering,
parallel planar stopping face; arbitrary curved limits remain unsupported.


Revolve now supports reversed, symmetric and independent opposite angular
extents through the native Revolution/Groove path. Angles total at most 360°;
symmetric and independent opposite angles are mutually exclusive. The editor
converts displayed angle units to persisted degrees. Agents use explicit degrees
and strict boolean flags through `cad.revolve.preview` and
`cad.revolve.setextent`. Arbitrary axes, referenced angular limits, thin/surface
revolve and Revolve Intersect remain separate unfinished capabilities.

## CAD file import

Use the document-name menu → **Import CAD…**, the Home import command, or drop
files onto the viewport. Choose the files, set the source units for meshes, then
choose **Mesh reference** or **Convert closed mesh to solid** and Import. A batch
is added to the current Part only after native evaluation succeeds. Cancel,
invalid files and intervening document changes leave the Part unchanged.
Double-click its Import feature to change units or convert a reference later.
Save as `.acpart` to retain the original source and repeatable feature history.

Supported here: STEP/STP, IGES/IGS and BREP/BRP solid geometry; STL (binary/ASCII),
OBJ, PLY and OFF meshes. STEP/IGES retain file units; BREP uses millimeters.
Mesh source units must be selected explicitly. References support display, body
selection, appearance and STL export. Solid editing and STEP export require a
valid closed-mesh conversion; curved STL surfaces remain faceted. Importing
SolidWorks `.sldprt`/`.sldasm` requires exporting STEP from SolidWorks first.
SVG/DXF enter through Sketch import. File import does not recover source feature
trees, assembly mates or texture/material assets.

Current limits: 3 MiB per source, 4 MiB per saved Part, 32 files per batch,
100,000 mesh-reference triangles and 10,000 triangles for solid conversion.
Raw interchange files in Drive must be added through Import CAD in a Part;
direct document-tab opening is rejected so a source file cannot be overwritten
with Part JSON. These source changes require an explicit release promotion to
reach the installed application.

### Selection manipulator

Select an editable exact body in a Part document to show the shared Aether UI
manipulator at its bounding-box center. Drag an arrow for axis movement, a white
pad for movement in a plane, or a curved arrow for rotation. The blue pivot can
snap to the same topology anchors used by Measure and connector placement;
Shift-click places it on a surface or the camera plane. Moving the pivot leaves
the geometry unchanged. Double-click it to return to the selection center.

Copy makes a new body on the next movement. Shift-drag gives fine adjustment;
arrow keys on an axis or rotation handle adjust its value. Escape cancels the
current drag. Each completed movement uses an ordinary validated Transform
feature, retains selected body identities, and participates in Undo/Redo and
save/reopen. The manipulator is hidden during other feature tools and read-only
viewing. Assembly constraints continue to use the assembly editing tools.

### Solid toolbar shortcuts

Solid → Modify exposes Union, Subtract and Intersect in the Boolean menu and
section menu; each opens the existing Boolean editor with the matching operation.
Offset Face is under Push/Pull, and Replace Face opens its target-face replacement
mode directly. Replace Face currently supports parallel planar targets and planes.
Align remains in Move's menu. Fillet/Chamfer, Shell and Split Body are under Modify;
Extrude, Revolve, Sweep, Loft, Pattern and Mirror are under Create. Sketch's Modify
menu contains individual-edge Offset and Project.

Wrap & Emboss is listed as unavailable. There is no wrapping/embossing modeling
operation behind it yet. The toolbar and search share the same availability state.

### Independent viewport controls

The view-cube icon opens the saved camera navigator with Home, standard views,
projection and camera preferences. Environment is a separate vertical pill with
Snapping, snapping targets, grid visibility and display/environment options.
Cube visibility and snapping preferences persist on the device independently.
The magnet affects sketch placement/drag snapping and 3D topology-anchor picking;
turning it off retains the individual geometry/grid choices. Existing model
constraints and visual grid visibility are unaffected by the snapping preference.

### Live section planes

Section view lists each cutting plane under Section planes. Add a planar face or
a default plane with the plus menu, then select a row to adjust its offset,
direction, enabled state and plane visibility. Enabled planes cut together;
Include/Exclude applies to their combined cut. Edits and arrow drags render live,
including filled cross sections with holes. The paired white arrows follow the
plane normal through the model center; the nearby offset also accepts live input.
Accept keeps the section; Cancel restores the previous planes and settings.

Shared feature previews display completed geometry during continuous dragging
while newer values compute. Invalid drafts and Cancel discard pending previews.
Feature-window header Apply/Cancel backgrounds fill their complete action cells.
