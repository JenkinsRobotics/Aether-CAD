import { renderToStaticMarkup } from "react-dom/server";
import { cadRibbonWorkspaces } from "./cad-tool-catalog";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CADAssemblyPresentationProjection } from "../core/cad-assembly-presentation";
import { cadAssemblyWorkspace } from "../core/stores/cad-assembly-workspace-store";
import { cadDrawingWorkspace } from "../core/stores/cad-drawing-workspace-store";
import { cadPresentation } from "../core/stores/cad-presentation-store";
import { AetherCADShell, buildCADCommandPaletteCommands, readOpenPanels } from "./AetherCADShell";
import { cadCommands } from "../core/cad-command-registry";
import { cadAppearance } from "../core/stores/cad-appearance-store";
import { cadSelection } from "../core/stores/cad-selection-store";

const canonicalAssemblyData: CADAssemblyPresentationProjection = {
  revision: "revision-12",
  treeNodes: [{ id: "assembly-1", label: "Drive Assembly", children: [{ id: "instance-1", label: "Bracket:1" }] }],
  connectorItems: [{ id: "connector-1", label: "Mount connector", description: "Bracket · Top face" }],
  mateEndpointOptions: [
    { id: '["instance-1","connector-1"]', label: "Bracket:1 · Mount connector", description: "Bracket · Top face", instanceID: "instance-1", connectorDefinitionID: "connector-1" },
    { id: '["instance-2","connector-2"]', label: "Arm:1 · Pivot connector", description: "Arm · Bore axis", instanceID: "instance-2", connectorDefinitionID: "connector-2" },
  ],
  selectedMateDOF: null,
  relationDOFOptions: [],
  mateItems: [{ id: "mate-1", label: "Pivot", description: "Bracket:1 ↔ Arm:1", badge: "revolute · satisfied" }],
  relationItems: [],
  problemItems: [],
  inspectorSections: [{ id: "assembly", label: "Assembly", badge: "solved", properties: [{ id: "revision", label: "Revision", value: "revision-12" }] }],
  bomRows: [{ row_id: "row-1", parent_row_id: null, part_definition_id: "part-1", quantity: 2, part_number: "BR-100", name: "Bracket", description: null, material_name: "Aluminum", unit_mass_kg: 0.1, extended_mass_kg: 0.2, source_label: "Bracket", custom_properties: [] }],
  commandAvailability: [],
  summary: { instanceCount: 1, connectorCount: 1, mateCount: 1, remainingFreeDOFCount: 0, solveStatus: "solved", bomMode: "hierarchical" },
};

describe("AetherCADShell", () => {
  beforeEach(() => {
    cadAppearance.dispatch({ type: "reset" });
    cadSelection.dispatch({ type: "clear" });
    cadSelection.dispatch({ type: "set-filter", filter: "auto" });
    cadAssemblyWorkspace.setUnavailable();
    cadDrawingWorkspace.setUnavailable();
    cadAssemblyWorkspace.dispatch({ type: "select-tab", tab: "constraints" });
    cadPresentation.patch({
      activePanel: "items",
      workspaceMode: "modeling",
      workspaceLayout: "docked",
      toolbarMode: "traditional",
      panelPlacements: { browser: "docked", inspector: "docked", bottom: "docked" },
      itemFilterFocusSerial: 0,
      startScreen: "workspace",
      startDialog: null,
      documentName: "Untitled Part",
      partOpen: false,
      bottomPanelActiveID: "history",
      bottomPanelCollapsed: false,
      activeTool: "none",
      awaitingSketchPlane: false,
      hover: null,
      loading: null,
      matePreview: null,
    });
  });

  it("keeps every live CAD command in the React-owned shell", () => {
    const html = renderToStaticMarkup(<AetherCADShell />);
    for (const id of [
      "document-picker",
      "step-picker",
      "parts-list",
      "history-list",
      "viewport",
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
    for (const command of ["sketch", "connector", "fastened", "fit-view"]) {
      expect(html).toContain(`data-command="${command}"`);
    }
    const ribbonActions = cadRibbonWorkspaces.flatMap((workspace) => workspace.groups.flatMap((group) => group.tools.flatMap((tool) => [tool, ...(tool.variants ?? [])].map((choice) => choice.action))));
    expect(ribbonActions).toContain("insert-step");
    // Document lifecycle moved to the document controls; the modeling ribbon
    // must not grow a second set of New/Open/Save actions.
    for (const command of ["new-part", "open-part", "save-part"])
      expect(ribbonActions).not.toContain(command);
    expect(html).toContain('aria-label="Document controls"');
    expect(html).not.toContain("CAD command bridge");
    // Settings and optional header actions live in the customizable user bar.
    expect(html).not.toContain('aria-label="Commands"');
    expect(html).toContain('aria-label="Settings"');
  });

  it("renders the standard shell with version controls on the left and feature history in the bottom editors", () => {
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).toContain("chrome-suite toolbar-traditional");
    expect(html).toContain('data-variant="docked"');
    expect(html).not.toContain("aui-studio-toolbar");
    expect(html).toContain('aria-label="CAD workspace"');
    expect(html).toContain('aria-label="Features and parts"');
    expect(html).toContain('aria-label="Version control"');
    expect(html).toContain('aria-label="History"');
    expect(html).toContain('aria-label="Appearance System"');
    expect(html).toContain('aria-label="CAD workspace"');
    expect(html).toContain('aria-label="Comments"');
    expect(html).toContain('aria-label="Document notes"');
    expect(html).toContain('aria-label="Tasks"');
    expect(html).toContain('aria-label="Center icon tray"');
    expect(html).toContain('aria-label="Feature history"');
    expect(html).toContain('aria-label="Rebuild workbench"');
    cadPresentation.patch({ bottomPanelCollapsed: true });
    expect(renderToStaticMarkup(<AetherCADShell />)).not.toContain('aria-label="Rebuild workbench"');
  });

  it("retains the classic chrome and bottom history as a saved alternative", () => {
    vi.stubGlobal("localStorage", {getItem: () => "classic"});
    try {
      const html = renderToStaticMarkup(<AetherCADShell />);
      expect(html).toContain("chrome-classic toolbar-traditional");
      expect(html).toContain('aria-label="CAD workspace"');
      expect(html).toContain('data-variant="docked"');
      expect(html).not.toContain("aui-studio-toolbar");
      expect(html).toContain('aria-label="Version control"');
      expect(html).toContain('aria-label="Comments"');
      expect(html).toContain('aria-label="Features and parts"');
      cadPresentation.patch({workspaceLayout: "expanded", toolbarMode: "floating"});
      const floating = renderToStaticMarkup(<AetherCADShell />);
      expect(floating).toContain("chrome-classic toolbar-floating");
      // The layout sets the tool bar's look: docked flush on top, floating glass card.
      expect(floating).toContain('data-variant="floating"');
    } finally { vi.unstubAllGlobals(); }
  });

  it("normalizes legacy floating panels into the shared combined sidebar; a saved hidden bottom placement no longer hides history", () => {
    cadPresentation.patch({
      panelPlacements: { browser: "floating", inspector: "hidden", bottom: "hidden" },
    });
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).not.toContain("aui-float-panel");
    expect(html).toContain("aui-tabbed-sidebar");
    expect(html).toContain("aui-shell");
    expect(html).toContain('aria-label="Rebuild workbench"');
    expect(html).not.toContain('aria-label="Model placement"');
    expect(html).toContain("Features and parts");
    // Object tabs stack their panels' sections: no sub-tab strip inside a tab.
    expect(html).not.toContain('aria-label="Properties tabs"');
    expect(html).toContain('class="cad-sidebar-panel"');
    expect(html).toContain('aria-label="History"');
    expect(html).toContain('aria-label="Workspace modes"');
  });

  it("renames a v1 session's open panels to the standard shell's tabs", () => {
    const saved: Record<string, string> = { "aether-cad.open-panels.v1": JSON.stringify({ browser: { placement: "docked" }, inspect: { placement: "docked" }, inspector: { placement: "hidden" }, mates: { placement: "hidden" }, view: { placement: "hidden" }, versions: { placement: "docked" } }) };
    vi.stubGlobal("sessionStorage", { getItem: (key: string) => saved[key] ?? null });
    try {
      expect(readOpenPanels()).toEqual({ tree: { placement: "docked" }, inspector: { placement: "docked" }, properties: { placement: "hidden" }, transform: { placement: "hidden" }, effects: { placement: "hidden" }, versions: { placement: "docked" } });
      saved["aether-cad.open-panels.v2"] = JSON.stringify({ effects: { placement: "docked" } });
      expect(readOpenPanels()).toEqual({ effects: { placement: "docked" } });
    } finally { vi.unstubAllGlobals(); }
  });

  it("projects the typed command registry into the shared palette without inventing handlers", () => {
    const disconnected = buildCADCommandPaletteCommands(cadCommands.snapshot());
    expect(disconnected.length).toBeGreaterThan(100);
    expect(new Set(disconnected.map(command => command.id)).size).toBe(disconnected.length);
    expect(disconnected.find(command => command.id === 'feature-extrude')?.category).toBe('Solid');
    expect(disconnected.find(command => command.id === 'sketch-fit-spline')?.category).toBe('Curve');
    expect(disconnected.map((command) => command.id)).toContain("fit-view");
    expect(disconnected.map((command) => command.id)).toEqual(expect.arrayContaining([
      "view-front", "view-back", "view-left", "view-right", "view-top", "view-bottom",
      "background-graphite", "background-midnight", "background-cad-light", "background-blueprint",
      "finish-matte", "finish-satin", "finish-gloss",
      "ground-none", "ground-grid", "ground-floor", "ground-both",
      "toggle-feature-edges", "reset-appearance",
      "assembly-insert-component",
      "assembly-add-connector",
      "assembly-create-mate",
      "assembly-set-mate-dof-value", "assembly-edit-mate-dof-limits",
      "assembly-create-relation",
      "assembly-toggle-mate-suppressed", "assembly-remove-mate",
      "assembly-toggle-grounded", "assembly-toggle-suppressed", "assembly-remove-instance",
    ]));
    expect(disconnected.find(command => command.id === 'feature-extrude')?.disabled).toBe(true);
    expect(disconnected.find(command => command.id === 'insert-canvas')?.disabled).toBe(false);
    // Unbuilt tools are not listed at all (no placeholders, 2026-11-26).
    expect(disconnected.find(command => command.id === 'unavailable:solid-twist')).toBeUndefined();

    const unregister = cadCommands.register("fit-view", () => {});
    const connected = buildCADCommandPaletteCommands(cadCommands.snapshot());
    expect(connected.find((command) => command.id === "fit-view")?.disabled).toBe(false);
    unregister();
  });

  it("renders Shapr-style Items, tool, and History surfaces", () => {
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).toContain("Items");
    expect(html).toContain("Import CAD");
    expect(html).toContain("History");
    expect(html).toContain('aria-label="Mate actions"');
    expect(html).toContain('aria-label="Mate connectors"');
    expect(html).toContain('aria-label="Fastened mates"');
    expect(html).toContain("Session-only Part proof");
    expect(html).toContain('aria-label="Part inspector"');
    expect(html).toContain('aria-label="History"');
    expect(html).toContain("Problems");
    expect(html).toContain('class="browser-panel active" data-panel="items"');
    expect(html).toContain('class="browser-panel active" data-panel="mates"');
    expect(html).toContain('class="cad-property-sheet" data-panel="inspect"');
    expect(html).toContain('class="cad-property-sheet" data-panel="visualization"');
    expect(html).toContain('aria-label="Configurations"');
    // The item tree's filter is the shared CollectionFilter inside TreePanel;
    // it replaced CAD's own `.browser-filter` search field.
    expect(html).toContain('class="aui-collection-filter"');
    expect(html).toContain('data-aether-window-drag-region="true"');
    expect(html).toContain('aria-label="CAD workspace"');
    expect(html).toContain('class="aui-tree"');
    expect(html).toContain('class="aui-listbox"');
    expect(html).not.toContain('id="reference-list"');
    expect(html).not.toContain('class="history-row"');
    expect(html).not.toContain('class="connector-row"');
    expect(html).not.toContain('class="mate-row"');
    expect(html).not.toContain('class="history-sidebar"');
    expect(html).toContain('data-panel="configurations"');
    expect(html).toContain('id="items-filter"');
    expect(html).toContain("aui-inspector-section-heading");
    expect(html).not.toContain('id="part-width"');
    expect(html).not.toContain('id="connector-card"');
    expect(html).not.toContain('id="loading-card"');
  });

  it("renders canonical-ready Structure, Mates, BOM, and inspector datasets through shared widgets", () => {
    cadPresentation.patch({ activePanel: "mates" });
    cadAssemblyWorkspace.setReady(canonicalAssemblyData);
    cadAssemblyWorkspace.dispatch({ type: "select-tab", tab: "structure" });
    const structure = renderToStaticMarkup(<AetherCADShell />);
    expect(structure).toContain('role="tablist"');
    expect(structure).toContain('aria-label="Assembly structure"');
    expect(structure).toContain("Drive Assembly");
    expect(structure).toContain("Bracket:1");
    expect(structure).toContain('aria-label="Assembly inspector"');
    expect(structure).toContain("revision-12");
    expect(structure).not.toContain("Session-only Part proof");

    cadAssemblyWorkspace.dispatch({ type: "select-tab", tab: "constraints" });
    const constraints = renderToStaticMarkup(<AetherCADShell />);
    expect(constraints).toContain('aria-label="Canonical mate connectors"');
    expect(constraints).toContain('aria-label="Canonical mates"');
    expect(constraints).toContain("revolute · satisfied");

    cadAssemblyWorkspace.dispatch({ type: "select-tab", tab: "bom" });
    const bom = renderToStaticMarkup(<AetherCADShell />);
    expect(bom).toContain('aria-label="BOM structure"');
    expect(bom).toContain('role="radio" aria-checked="true" tabindex="0"><span>Hierarchical</span>');
    expect(bom).toContain("Flattened");
    expect(bom).toContain('aria-label="Assembly bill of materials"');
    expect(bom).toContain("BR-100");
    expect(bom).toContain("Aluminum");
  });

  it("shows honest Structure and BOM dependency states before the canonical producer is connected", () => {
    cadPresentation.patch({ activePanel: "mates" });
    cadAssemblyWorkspace.dispatch({ type: "select-tab", tab: "structure" });
    const structure = renderToStaticMarkup(<AetherCADShell />);
    expect(structure).toContain("Persistent Assembly graph unavailable");
    expect(structure).toContain("waiting for the canonical Core workspace graph");

    cadAssemblyWorkspace.dispatch({ type: "select-tab", tab: "bom" });
    const bom = renderToStaticMarkup(<AetherCADShell />);
    expect(bom).toContain("BOM unavailable");
    expect(bom).not.toContain('aria-label="Assembly bill of materials"');
  });

  it("names the shell landmarks and live status surfaces", () => {
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).toContain('aria-label="Aether CAD home"');
    expect(html).toContain('aria-label="CAD workspace"');
    expect(html).toContain('aria-label="3D CAD viewport"');
    expect(html).toContain('aria-label="Settings"');
    expect(html).toContain('aria-label="Appearance');
    expect(html).toContain('aria-label="Performance"');
    expect(html).toContain('aria-label="Workspace modes"');
    expect(html).toContain('data-layout="docked"');
    expect(html).toContain('class="cad-screen-reader-status"');
    expect(html).toContain('id="status-message" role="status"');
    // The compact shell keeps its live model status and advisor conversation.
    expect(html).toContain('role="log" aria-label="Conversation" aria-live="polite"');
    expect(html).toContain('id="status-message" role="status" aria-live="polite" aria-atomic="true"');
  });

  it("shows errors visibly while keeping routine status compact", () => {
    cadPresentation.patch({ statusTone: "error", statusMessage: "Unsupported Part format version: 5. Update Aether CAD." });
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).toContain('class="cad-status-notice"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Unsupported Part format version: 5. Update Aether CAD.');
    expect(html).toContain('Dismiss');
    expect(html).not.toContain('class="cad-screen-reader-status"');
    cadPresentation.patch({ statusTone: "normal", statusMessage: "" });
  });

  it("renders Docked, Expanded, and Canvas from one persistent workspace shell", () => {
    for (const layout of ["docked", "expanded", "canvas"] as const) {
      cadPresentation.patch({ workspaceLayout: layout });
      const html = renderToStaticMarkup(<AetherCADShell />);
      expect(html).toContain(`data-layout="${layout}"`);
      expect(html).toContain('class="aui-shell"');
      expect(html).toContain('id="viewport"');
      expect(html).toContain('data-workspace-mode="modeling"');
      expect(html).toContain('aria-label="Workspace modes"');
    }
  });

  it("routes to Drawing creation and file opening without unmounting the 3D viewport", () => {
    cadPresentation.patch({ workspaceMode: "drawing" });
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).toContain('data-workspace-mode="drawing"');
    expect(html).toContain('class="cad-studio-viewport" aria-hidden="true" inert=""');
    expect(html).toContain('class="cad-drawing-route active" aria-hidden="false"');
    expect(html).toContain('aria-label="Drawing workspace navigation"');
    expect(html).toContain("← 3D model");
    expect(html).toContain("Open or create a drawing");
    expect(html).toContain("Open a Part to create its drawing, or open a document that holds one.");
    expect(html).toContain("New from Part");
    expect(html).toContain('id="viewport"');
    expect(html).not.toContain('data-drawing-command="add-sheet"');
  });

  it("renders an exact Inspect workbench and gates unsupported analysis", () => {
    cadPresentation.patch({ activePanel: "inspect" });
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).toContain('class="cad-property-sheet" data-panel="inspect"');
    expect(html).toContain('aria-label="Exact model inspection"');
    expect(html).toContain('data-command="fit-view"');
    expect(html).toContain('id="inspect-fit-view"');
    expect(html).toContain("Measure");
    expect(html).toContain("Physical properties");
    expect(html).toContain("Section view");
    // Curvature comb is not built; the curvature map display style is a palette entry, not an Inspect analysis.
    expect(html).not.toContain("Curvature comb");
    expect(html).toContain("Clearance");
    expect(html).toContain("Compare bodies");
    // Measuring picked entities is the Measure tool's floating window, not this panel.
    expect(html).not.toContain("Selected edge and face measurements");
    expect(html).toContain("Check interference");
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it("renders a working Visualization screen with honest assignment limits", () => {
    cadPresentation.patch({ activePanel: "visualization" });
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).toContain('class="cad-property-sheet" data-panel="visualization"');
    expect(html).toContain('aria-label="Material properties"');
    expect(html).toContain('data-panel="rendering"');
    expect(html).toContain('aria-label="Environment controls"');
    expect(html).toContain('aria-label="Environment preset"');
    expect(html).toContain("Save as new preset");
    expect(html).toContain('aria-label="Surface display style"');
    expect(html).toContain("Shaded with edges");
    expect(html).toContain("Hidden line");
    expect(html).toContain("Wireframe");
    expect(html).toContain('aria-label="Background"');
    expect(html).toContain('aria-label="Render material"');
    expect(html).toContain('aria-label="Environment intensity"');
    expect(html).toContain('aria-label="Viewport lighting preset"');
    expect(html).toContain('aria-label="Viewport ground mode"');
    expect(html).toContain("Contact shadows");
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('type="range"');
    expect(html).toContain("Blueprint");
    expect(html).not.toContain("Open Advanced to tune"); // The environment panel carries controls, not prose (2026-10-31).
  });

  it("projects controller presentation state into React-owned workflow surfaces", () => {
    cadPresentation.patch({
      activePanel: "mates",
      bottomPanelCollapsed: true,
      documentName: "Bracket",
      partOpen: true,
      activeTool: "connector",
      hover: { partName: "Body 1", label: "Plane face center", detail: "Face 4" },
      loading: { label: "Rebuilding exact feature history", detail: "Bracket" },
    });
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).not.toContain('class="aui-bottom-panel aui-bottom-panel--collapsed"');
    expect(html).toContain('class="browser-panel active" data-panel="mates"');
    expect(html).toContain("Place Mate Connector");
    // The hover readout card was removed: hovering is shown by highlighting the
    // geometry itself, not by a floating panel over the viewport.
    expect(html).not.toContain("Plane face center");
    expect(html).not.toContain('class="hover-card"');
    expect(html).toContain('class="aui-progress-surface"');
    expect(html).toContain("Rebuilding exact feature history");
    expect(html).toContain("Bracket");
    expect(html).toContain('aria-label="Configurations"');
  });

  it("exposes cancellable and backgroundable STEP task controls", () => {
    cadPresentation.patch({
      loading: {
        label: "Extracting B-Rep topology",
        detail: "assembly.step · analytic faces and edges",
        canCancel: true,
        canBackground: true,
        phase: "1 of 3",
        value: 0,
        max: 3,
      },
    });
    const foreground = renderToStaticMarkup(<AetherCADShell />);
    expect(foreground).toContain("Run in background");
    expect(foreground).toContain(">Cancel</button>");
    expect(foreground).toContain("1 of 3");
    expect(foreground).toContain('aria-valuemax="3"');

    cadPresentation.patch({ loading: { ...cadPresentation.snapshot().loading!, backgrounded: true } });
    const background = renderToStaticMarkup(<AetherCADShell />);
    expect(background).not.toContain('class="aui-progress-surface"');
    expect(background).toContain("Show import task");
  });

  it("renders working Home, New Part, Import, and honest Recovery states", () => {
    cadPresentation.patch({ startScreen: "home", startDialog: "new-workspace" });
    const newHTML = renderToStaticMarkup(<AetherCADShell />);
    expect(newHTML).toContain('aria-label="Aether CAD home"');
    expect(newHTML).toContain("New workspace");
    expect(newHTML).toContain("No recent workspaces");
    expect(newHTML).toContain('aria-label="New Part workspace"');
    expect(newHTML).toContain('id="new-part-name"');
    expect(newHTML).toContain('<option value="assembly">Assembly</option>');
    expect(newHTML).toContain("Open Assembly");

    cadPresentation.patch({ startDialog: "import" });
    const importHTML = renderToStaticMarkup(<AetherCADShell />);
    expect(importHTML).toContain('aria-label="Import CAD"');
    expect(importHTML).toContain("Choose files");
    expect(importHTML).toContain("STEP/IGES units are read from the source");

    cadPresentation.patch({ startScreen: "recovery", startDialog: null });
    const recoveryHTML = renderToStaticMarkup(<AetherCADShell />);
    expect(recoveryHTML).toContain('aria-label="Recovery"');
    expect(recoveryHTML).toContain("No recovery revisions");
    expect(recoveryHTML).toContain("Open saved Part");
  });

  it("renders the Export center with the formats that actually write", () => {
    cadPresentation.patch({
      startDialog: "export",
      documentName: "Drive Bracket",
      partOpen: true,
    });
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).toContain('aria-label="Export Part"');
    expect(html).toContain("Drive Bracket");
    // STEP and STL write for real now, so the dialog offers them as formats
    // rather than listing them as unavailable. It used to explain why they
    // could not be produced; asserting that text again would be asserting a
    // mock that no longer exists.
    expect(html).toContain("Aether CAD document (.aethercad)");
    expect(html).toContain("STEP — exact solid (.step)");
    expect(html).toContain("STL — manufacturing mesh (.stl)");
    // Native is the default format, so the primary action saves rather than
    // downloads.
    expect(html).toContain("Save native Part");
  });

  it("offers real assembly sources, placement, grounding and standard parts", () => {
    cadPresentation.patch({ startDialog: "insert-component" });
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).toContain('aria-label="Insert parts"');
    expect(html).toContain('This design');
    expect(html).toContain('Other designs');
    expect(html).toContain('Standard parts');
    expect(html).not.toContain('assembly-source-label');
    for (const axis of ['x', 'y', 'z']) expect(html).toContain(`id="assembly-position-${axis}"`);
    expect(html).toContain('Ground component');
    expect(html).toContain('Insert Part');
  });

  it("renders one explicit Part-local manual connector frame", () => {
    cadPresentation.patch({ startDialog: "add-connector" });
    const html = renderToStaticMarkup(<AetherCADShell />);
    expect(html).toContain('aria-label="Add manual mate connector"');
    expect(html).toContain('id="connector-name"');
    expect(html).toContain('id="connector-frame-label"');
    expect(html).toContain('id="connector-origin-x"');
    expect(html).toContain('id="connector-origin-y"');
    expect(html).toContain('id="connector-origin-z"');
    expect(html).toContain('id="connector-primary-axis"');
    expect(html).toContain('id="connector-secondary-axis"');
    expect(html).toContain(">mm<");
    expect(html).toContain('class="aui-coordinate-fields" role="group" aria-label="Origin"');
    expect(html).toContain("The origin is relative to the Part");
    expect(html).toContain("Add Connector");
  });

  it("renders persistent mate endpoints, all v1 types, and solved-preview gating", () => {
    cadAssemblyWorkspace.setReady(canonicalAssemblyData);
    cadPresentation.patch({ startDialog: "create-mate" });
    const draft = renderToStaticMarkup(<AetherCADShell />);
    expect(draft).toContain('aria-label="Create Assembly mate"');
    expect(draft).toContain('id="assembly-mate-name"');
    expect(draft).toContain('id="assembly-mate-type"');
    expect(draft).toContain('<option value="fastened" selected="">Fastened</option>');
    expect(draft).toContain('<option value="revolute">Revolute</option>');
    expect(draft).toContain('<option value="prismatic">Slider</option>');
    for (const kind of ["cylindrical", "ball", "planar", "pin_slot", "parallel"])
      expect(draft).toContain(`<option value="${kind}">`);
    expect(draft).toContain('id="assembly-mate-endpoint-a"');
    expect(draft).toContain('id="assembly-mate-endpoint-b"');
    expect(draft).toContain("Bracket:1 · Mount connector");
    expect(draft).toContain("Arm:1 · Pivot connector");
    expect(draft).toContain("Preview Solve");
    expect(draft).toContain("Apply Mate");

    cadPresentation.patch({
      matePreview: {
        state: "ready",
        revision: "revision-12",
        solveStatus: "solved",
        remainingFreeDOFCount: 0,
        residual: 0,
        diagnosticMessages: [],
      },
    });
    const solved = renderToStaticMarkup(<AetherCADShell />);
    expect(solved).toContain("Preview solved");
    expect(solved).toContain("0 free DOF · residual 0");

  });

  it("renders Preferences and Help instead of inert header controls", () => {
    cadPresentation.patch({ startDialog: "preferences" });
    const preferences = renderToStaticMarkup(<AetherCADShell />);
    expect(preferences).toContain('aria-label="Aether CAD Settings"');
    expect(preferences).toContain("Plain project folders");
    expect(preferences).toContain("0.01 mm");
    expect(preferences).toContain("Authoring Defaults");
    // Sidebar panes for the macOS-style settings anatomy.
    for (const pane of ["Workspace", "Layout", "UI", "Renderer", "Appearance", "Materials", "Lighting", "Navigation", "Developer"])
      expect(preferences).toContain(pane);

    cadPresentation.patch({ startDialog: "help" });
    const help = renderToStaticMarkup(<AetherCADShell />);
    // Help now opens the settings tray on its Help pane.
    expect(help).toContain('aria-label="Aether CAD Settings"');
    expect(help).toContain("Part workflow");
    expect(help).toContain("Assembly workflow");
    expect(help).toContain("Zoom to fit");
  });
});
