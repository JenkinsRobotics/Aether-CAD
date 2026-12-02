import { cadSnapping } from "../../core/stores/cad-snapping-store";
import { cameraMenuItems, selectCameraMenuItem } from "./camera-menu";
import { useEnvironmentMenu } from "./environment-menu";
import { cadCommands } from "../../core/cad-command-registry";
/** Camera navigation and the viewport surface itself. */
import { cadCameraPresentation } from "../../core/stores/cad-camera-presentation-store";
import { type CADPresentationSnapshot, cadPresentation } from "../../core/stores/cad-presentation-store";
import { AetherIcon, ProgressOverlay, ViewportNavigationCube, type EnvironmentControlAction } from "@aether/ui";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { bindViewportContextGesture } from "../../viewport/context-menu-gesture";
import { cadViewportContext } from "../../viewport/context-menu";
import { ViewportContextMenu } from "./viewport-context-menu";
import { SelectionControls } from "./viewport";
import { ViewportTools } from "./viewport";

/** The view cube for the standard shell: the full cube and the orientation its collapsed compass shows. */
export function useCADViewCube() {
  const camera = useSyncExternalStore(cadCameraPresentation.subscribe, cadCameraPresentation.snapshot, cadCameraPresentation.snapshot);
  return { orientation: camera.orientation, content: <ViewportNavigationCube
    id="view-cube"
    homeMenuItems={cameraMenuItems(camera.projection)}
    onHomeMenuSelect={selectCameraMenuItem}
    appearance="studio"
    orientation={camera.orientation}
    upAxis={camera.upAxis}
    onSelectView={(view) => cadCameraPresentation.dispatch({ type: "select-view", view })}
    onFit={() => cadCameraPresentation.dispatch({ type: "fit-isometric" })}
    onSelectDirection={(direction) => cadCameraPresentation.dispatch({ type: "select-direction", direction })}
    onNudge={(horizontalSteps, verticalSteps) => cadCameraPresentation.dispatch({ type: "nudge", horizontalSteps, verticalSteps })}
    onRoll={(quarterTurns) => cadCameraPresentation.dispatch({ type: "roll", quarterTurns })}
  /> };
}

/** The environment stack's workspace controls: fit, snapping, grid and display. */
export function useCADEnvironment(): { actions: EnvironmentControlAction[]; onSelect: (id: string) => void } {
  const menu = useEnvironmentMenu();
  const snapping = useSyncExternalStore(cadSnapping.subscribe, cadSnapping.snapshot, cadSnapping.snapshot);
  const commands = useSyncExternalStore(cadCommands.subscribe, cadCommands.snapshot, cadCommands.snapshot);
  return { actions: [
    {id:"fit",label:"Fit view",icon:<AetherIcon name="fit"/>,disabled:!commands["fit-view"].enabled},
    {id:"snap",label:"Snapping",icon:<AetherIcon name="timeline-snap"/>,pressed:snapping.enabled},
    {id:"snap-options",label:"Snapping options",icon:<AetherIcon name="sliders"/>,items:[
      {id:"snap-geometry",label:"Snap to geometry",kind:"checkbox",checked:snapping.geometry,disabled:!snapping.enabled},
      {id:"snap-grid",label:"Snap to grid",kind:"checkbox",checked:snapping.grid,disabled:!snapping.enabled},
    ]},
    {id:"grid",label:"Show grid",icon:<AetherIcon name="grid-3"/>,pressed:["grid","both"].includes(menu.appearance.floorMode)},
    {id:"display",label:"Display and environment",icon:<AetherIcon name="cube-transparent"/>,items:menu.items},
  ], onSelect: id => {
    if(id==="fit") cadCommands.execute("fit-view");
    else if(id==="snap") cadSnapping.set({enabled:!snapping.enabled});
    else if(id==="snap-geometry") cadSnapping.set({geometry:!snapping.geometry});
    else if(id==="snap-grid") cadSnapping.set({grid:!snapping.grid});
    else menu.onSelect(id);
  } };
}

export function ViewportSurface({
  presentation,
}: {
  presentation: CADPresentationSnapshot;
}) {
  const viewport = useRef<HTMLElement>(null);
  useEffect(() => viewport.current ? bindViewportContextGesture(viewport.current, event => cadViewportContext.open(event)) : undefined, []);
  return (
    <section ref={viewport} id="viewport" className="viewport" aria-label="3D CAD viewport">
      <div className="instructions"><strong>CAD authoring</strong><span>Sketch → Extrude · Connector → Fastened Mate</span><span>RMB orbit · MMB pan · wheel zoom</span></div>
      <ViewportTools activePanel={presentation.activePanel} />
      <SelectionControls />
      <ViewportContextMenu />
      {presentation.activeTool === "connector" ? <div id="connector-card" className="mate-card">
        <div className="mate-title"><span>Place Mate Connector</span><button type="button" aria-label="Cancel tool" onClick={() => cadPresentation.dispatch({ type: "cancel-tool" })}>×</button></div>
        <div className="single-step"><span className="step-dot active">+</span><div><b>Choose an exact anchor</b><span>Hover a face, edge, circle/ellipse, shaft/bore, cone, sphere, or vertex and click. The connector remains attached to that Part.</span></div></div>
        <p>Create as many connectors as needed. A connector is one half of a future mate.</p>
      </div> : null}
      {presentation.activeTool === "fastened" ? <div id="mate-card" className="mate-card">
        <div className="mate-title"><span>Fastened Mate</span><button type="button" aria-label="Cancel tool" onClick={() => cadPresentation.dispatch({ type: "cancel-tool" })}>×</button></div>
        <div className="mate-step"><span className="step-dot active">1</span><div><b>Moving connector</b><span>{presentation.movingPick}</span></div></div>
        <div className="mate-step"><span className={`step-dot${presentation.targetPick.startsWith("Choose") ? " active" : ""}`}>2</span><div><b>Target connector</b><span>{presentation.targetPick}</span></div></div>
        <p>Click visible connector anchors or use Pick in the connector list. Origins and X axes align; primary Z axes oppose.</p>
      </div> : null}
      {presentation.awaitingSketchPlane ? <div id="sketch-plane-card" className="sketch-plane-card">
        <header><div><b>Create Sketch</b><span>Select a plane</span></div><button type="button" title="Cancel" onClick={() => cadPresentation.dispatch({ type: "cancel-sketch-plane" })}>×</button></header>
        <p>Choose <b>Top</b>, <b>Front</b>, or <b>Right Plane</b> in the Items browser. The new sketch opens normal to that plane with its center anchored to the Origin.</p>
      </div> : null}
      <ProgressOverlay
        open={presentation.loading !== null && !presentation.loading.backgrounded}
        label={presentation.loading?.label ?? "Working"}
        detail={presentation.loading?.detail}
        phase={presentation.loading?.phase}
        value={presentation.loading?.value}
        max={presentation.loading?.max}
        onCancel={presentation.loading?.canCancel ? () => cadPresentation.dispatch({ type: "cancel-loading" }) : undefined}
        onBackground={presentation.loading?.canBackground ? () => cadPresentation.dispatch({ type: "background-loading" }) : undefined}
      />
    </section>
  );
}
