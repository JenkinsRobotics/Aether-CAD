import { CADPerformancePanel } from "./CADPerformancePanel";
import { featureWindowStyle, setFeatureWindowStyle, type FeatureWindowStyle } from "../modeling/features/feature-window-style";
import { PartAppearancePanel } from "./panels/part-appearance";
import { Inspector } from "@aether/ui";
import { WorkspaceOrientationSettings } from "./chrome/WorkspaceOrientationSettings";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  activeAetherViewportTheme,
  aetherThemes,
  aetherViewportThemes,
  setAetherAppearance,
  setAetherTheme,
  setAetherViewportTheme,
  activeAetherTheme,
  type AppearanceMode,
  AetherIcon,
  Button,
  SettingsCard,
  SettingsRow,
  SettingsWindow,
  type CommandPaletteCommand,
  type SettingsSection,
} from "@aether/ui";
import { cadCommands, isCADCommandID } from "../core/cad-command-registry";
import { cadAppearance } from "../core/stores/cad-appearance-store";
import type {
  CADBackgroundPreset,
  CADDisplayStyle,
  CADFloorMode,
  CADLightingPreset,
} from "../core/stores/cad-appearance-store";
import { cadPresentation, type CADToolbarMode } from "../core/stores/cad-presentation-store";
import { documentUnits, subscribeDocumentUnits } from "../app/document-preferences";
import { AUX_TOOLBAR_ITEMS, auxToolbarItems, setAuxToolbarItem, subscribeAuxToolbarItems } from "../app/aux-toolbar-preferences";
import { unitChoice } from "@aether/core/units";
import { useAppSettingsPages } from "@aether/session/home/settings-catalog";
import { isStudioHosted } from "@aether/session/home/runtime";
import { CAD_DESIGN_KINDS, DESIGN_UNIT_OPTIONS } from "./home/design-kinds";
import { cadSettingsPages } from "./cad-settings-pages";


/** The stage presets CAD also ships as render environments, so choosing one keeps its own setting in step. */
const CAD_BACKGROUNDS: readonly CADBackgroundPreset[] = ["midnight", "graphite", "cad-light", "blueprint", "onshape"];

const select = (
  value: string,
  options: readonly { value: string; label: string }[],
  onChange?: (value: string) => void,
  props: { ariaLabel: string; disabled?: boolean } = { ariaLabel: "setting" },
) => (
  <select
    aria-label={props.ariaLabel}
    value={value}
    disabled={props.disabled}
    onChange={(event) => onChange?.(event.target.value)}
  >
    {options.map((option) => (
      <option key={option.value} value={option.value}>
        {option.label}
      </option>
    ))}
  </select>
);

/** Aether CAD's per-app settings, faithful to the Anima Studio Settings
 *  window. Rows without a working implementation render disabled. */
export function CADSettingsWindow({
  open,
  onClose,
  chromeTheme,
  onChromeTheme,
  initialPane = "cad-workspace",
  paletteCommands,
  onOpenCommandPalette,
}: {
  open: boolean;
  onClose: () => void;
  initialPane?: string;
} & Omit<CADSettingsPaneProps, "pane" | "onClose">) {
  // CAD's one settings catalog (Jonathan, 2026-12-01): the same pages as the home's Settings — the library's, CAD's
  // own, the shared Aether Studio ones (the window adds those itself) and the Studio server.
  const pages = useAppSettingsPages({ app: "cad", brand: "Aether CAD", design: { kinds: CAD_DESIGN_KINDS, units: DESIGN_UNIT_OPTIONS }, hosted: isStudioHosted(),
    appPages: cadSettingsPages({ chromeTheme, onChromeTheme, paletteCommands, onOpenCommandPalette, onClose }) }).filter(page => page.group !== "Aether Studio");
  const resolve = (id: string) => pages.some(page => page.id === id) ? id : `cad-${id}`;
  const [pane, setPane] = useState(() => resolve(initialPane));
  useEffect(() => {
    if (open) setPane(resolve(initialPane));
  }, [open, initialPane]);
  const sections: SettingsSection[] = [...new Set(pages.map(page => page.group))].map(group => ({ title: group,
    panes: pages.filter(page => page.group === group).map(page => ({ id: page.id, label: page.label, icon: <AetherIcon name={page.icon} /> })) }));
  return (
    <SettingsWindow
      open={open}
      title="Aether CAD Settings"
      sections={sections}
      activePaneID={pane}
      onSelectPane={setPane}
      onClose={onClose}
    >
      {pages.find(page => page.id === pane)?.body ?? null}
    </SettingsWindow>
  );
}

export interface CADSettingsPaneProps {
  pane: string;
  chromeTheme: "suite" | "classic";
  onChromeTheme: (theme: "suite" | "classic") => void;
  paletteCommands: readonly CommandPaletteCommand[];
  onOpenCommandPalette: () => void;
  /** In the settings window, closes it (Run a command, open command search). */
  onClose?: () => void;
}

/** One pane of Aether CAD's settings: the same content in the editor's settings window and in the home's Settings
 *  pages (2026-12-01), so the app and the home show the same settings. */
export function CADSettingsPane({ pane, chromeTheme, onChromeTheme, paletteCommands, onOpenCommandPalette, onClose }: CADSettingsPaneProps) {
  const [commandQuery, setCommandQuery] = useState("");
  const [colorMode, setColorMode] = useState<string>(() => (typeof document === "undefined" ? undefined : document.documentElement.dataset.appearance) ?? "system");
  const [interfaceTheme, setInterfaceTheme] = useState<string>(activeAetherTheme);
  const [windowStyle, setWindowStyle] = useState<string>(featureWindowStyle);
  const commandGroups = useMemo(() => {
    const query = commandQuery.trim().toLowerCase();
    const matches = paletteCommands.filter(
      (command) =>
        !query ||
        command.label.toLowerCase().includes(query) ||
        (command.keywords ?? []).some((keyword) => keyword.includes(query)),
    );
    const groups = new Map<string, CommandPaletteCommand[]>();
    for (const command of matches) {
      const category = command.category ?? "Other";
      const list = groups.get(category) ?? [];
      list.push(command);
      groups.set(category, list);
    }
    return [...groups.entries()];
  }, [paletteCommands, commandQuery]);
  const appearance = useSyncExternalStore(
    cadAppearance.subscribe,
    cadAppearance.snapshot,
    cadAppearance.snapshot,
  );
  const presentation = useSyncExternalStore(
    cadPresentation.subscribe,
    cadPresentation.snapshot,
    cadPresentation.snapshot,
  );
  const units = useSyncExternalStore(subscribeDocumentUnits, documentUnits, documentUnits);
  const lengthUnit = unitChoice(units, "length").unit;
  return (
    <>
      {pane === "workspace" ? (
        <>
          <SettingsCard
            title="Project Workspace"
            caption="Choose where new Aether CAD documents are stored by default."
          >
            <SettingsRow
              label="Default project location"
              disabled
              caption="Hosted documents live in the Aether Studio library; a local folder default arrives with workspace packaging."
            >
              <input aria-label="Default project location" value="Aether Studio library" disabled readOnly />
              <Button disabled>Change…</Button>
            </SettingsRow>
          </SettingsCard>
          <SettingsCard
            title="Authoring Defaults"
            caption="Defaults for newly imported assets and new documents."
          >
            <SettingsRow
              label="Document length units"
              caption={`Current Part: ${lengthUnit}. Change per document in Document controls → Workspace units.`}
              disabled
            >
              {select(lengthUnit, [{ value: lengthUnit, label: lengthUnit }], undefined, {
                ariaLabel: "Document length units",
                disabled: true,
              })}
            </SettingsRow>
            <SettingsRow
              label="Unitless model units"
              disabled
              caption="STL and OBJ are unitless. The import review sheet still lets the operator override this choice per file."
            >
              {select("mm", [
                { value: "mm", label: "Millimeters (mm)" },
                { value: "cm", label: "Centimeters (cm)" },
                { value: "in", label: "Inches (in)" },
                { value: "m", label: "Meters (m)" },
              ], undefined, { ariaLabel: "Unitless model units", disabled: true })}
            </SettingsRow>
            <SettingsRow label="Display precision" disabled caption="Fixed presentation precision for the current Part contract.">
              <output>0.01 mm</output>
            </SettingsRow>
            <SettingsRow label="Autosave" caption="Always on for hosted Parts and Assemblies, with refresh recovery.">
              <input type="checkbox" className="aui-switch" aria-label="Autosave always on" checked readOnly disabled />
            </SettingsRow>
            <SettingsRow
              label="Default frame rate"
              disabled
              caption="Animation clip default — an Aether Animation setting."
            >
              <input type="range" aria-label="Default frame rate" min={12} max={60} defaultValue={30} disabled />
              <output>30 fps</output>
            </SettingsRow>
          </SettingsCard>
          <SettingsCard
            tone="notice"
            title="Plain project folders"
            caption="Each project remains a browsable folder containing project.json, characters, scenes, editor metadata, and portable assets."
          />
        </>
      ) : pane === "layout" ? (
        <>
          <SettingsCard icon={<AetherIcon name="layout" />} title="Tool presentation">
            <SettingsRow label="Toolbars">
              {select(
                presentation.toolbarMode,
                [
                  { value: "traditional", label: "Docked (top)" },
                  { value: "floating", label: "Floating (bottom)" },
                ],
                (mode) =>
                  cadPresentation.dispatch({
                    type: "select-toolbar-mode",
                    mode: mode as CADToolbarMode,
                  }),
                { ariaLabel: "Toolbars" },
              )}
            </SettingsRow>
            <SettingsRow label="Window chrome">
              {select(
                chromeTheme,
                [
                  { value: "suite", label: "Full suite layout" },
                  { value: "classic", label: "Classic layout" },
                ],
                (theme) => onChromeTheme(theme as "suite" | "classic"),
                { ariaLabel: "Window chrome" },
              )}
            </SettingsRow>
            <SettingsRow label="Aux toolbar" caption="Buttons on the bottom-left toolbar. It opens the aux sidebar and the part list; the feature tree stays in the left column unless you add its toggle.">
              <AuxToolbarChoices />
            </SettingsRow>
            <SettingsRow label="Panels">
              <Button onClick={() => cadPresentation.dispatch({ type: "reset-panel-placements" })}>
                Reset panel placements
              </Button>
            </SettingsRow>
          </SettingsCard>
        </>
      ) : pane === "ui" ? (
        <>
          {/* The same controls as Aether Studio › Appearance & icons, so the UI pane
              is never a locked duplicate (Jonathan, 2026-10-31). */}
          <SettingsCard icon={<AetherIcon name="sidebar" />} title="Appearance">
            <SettingsRow label="Color mode">
              {select(colorMode, [
                { value: "system", label: "System" },
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
              ], (mode) => { setAetherAppearance(mode as AppearanceMode); setColorMode(mode); }, { ariaLabel: "Color mode" })}
            </SettingsRow>
            <SettingsRow label="Interface theme">
              {select(interfaceTheme, aetherThemes.map((theme) => ({ value: theme.id, label: theme.name })),
                (id) => { setAetherTheme(id); setInterfaceTheme(id); }, { ariaLabel: "Interface theme" })}
            </SettingsRow>
            <SettingsRow label="Feature windows" caption="Both Aether UI designs: the choice applies to every editor opened from now on.">
              {select(windowStyle, [
                { value: "compact", label: "Compact — title above, Cancel and Apply below" },
                { value: "standard", label: "Standard — ✓ and ✕ in the header" },
              ], (style) => { setFeatureWindowStyle(style as FeatureWindowStyle); setWindowStyle(style); }, { ariaLabel: "Feature window style" })}
            </SettingsRow>
            <SettingsRow label="Viewport theme" caption="Also under Viewport › Appearance › Background.">
              {select(activeAetherViewportTheme() ?? appearance.background,
                aetherViewportThemes.map((theme) => ({ value: theme.id, label: theme.name })),
                (id) => setAetherViewportTheme(id), { ariaLabel: "Viewport theme" })}
            </SettingsRow>
          </SettingsCard>
        </>
      ) : pane === "renderer" ? (
        <>
          <Inspector><CADPerformancePanel active /></Inspector>
        </>
      ) : pane === "appearance" ? (
        <>
          <SettingsCard icon={<AetherIcon name="palette" />} title="Viewport appearance">
            <SettingsRow label="Display style">
              {select(
                appearance.displayStyle,
                [
                  { value: "shaded", label: "Shaded" },
                  { value: "shaded-edges", label: "Shaded with edges" },
                  { value: "wireframe", label: "Wireframe" },
                  { value: "hidden-line", label: "Hidden line" },
                  { value: "ghost", label: "Ghost" },
                  { value: "zebra", label: "Zebra analysis" },
                  { value: "draft-analysis", label: "Draft analysis" },
                  { value: "curvature-map", label: "Curvature map" },
                  { value: "accessibility", label: "Accessibility" },
                ],
                (style) =>
                  cadAppearance.dispatch({ type: "set-display-style", style: style as CADDisplayStyle }),
                { ariaLabel: "Display style" },
              )}
            </SettingsRow>
            {/* The stage is a suite viewport theme (core/assets/themes/viewports).
                Picking one restyles every app's viewport; CAD's own preset is
                kept in step for the ids it also ships, so the view is right
                before any theme has been chosen. */}
            <SettingsRow label="Background">
              {select(
                activeAetherViewportTheme() ?? appearance.background,
                aetherViewportThemes.map((theme) => ({ value: theme.id, label: theme.name })),
                (id) => {
                  setAetherViewportTheme(id);
                  if (CAD_BACKGROUNDS.includes(id as CADBackgroundPreset)) {
                    cadAppearance.dispatch({ type: "set-background", background: id as CADBackgroundPreset });
                  }
                },
                { ariaLabel: "Background" },
              )}
            </SettingsRow>
            <SettingsRow label="Ground">
              {select(
                appearance.floorMode,
                [
                  { value: "none", label: "None" },
                  { value: "grid", label: "Grid" },
                  { value: "floor", label: "Floor" },
                  { value: "both", label: "Grid and floor" },
                ],
                (mode) => cadAppearance.dispatch({ type: "set-floor-mode", mode: mode as CADFloorMode }),
                { ariaLabel: "Ground" },
              )}
            </SettingsRow>
            <SettingsRow label="Contact shadows">
              <input
                type="checkbox"
                aria-label="Contact shadows"
                checked={appearance.contactShadowsVisible}
                onChange={(event) =>
                  cadAppearance.dispatch({
                    type: "set-contact-shadows-visible",
                    visible: event.target.checked,
                  })
                }
              />
            </SettingsRow>
            <SettingsRow label="Reset">
              <Button onClick={() => cadAppearance.dispatch({ type: "reset" })}>Reset appearance</Button>
            </SettingsRow>
          </SettingsCard>
          <SettingsCard icon={<AetherIcon name="design" />} title="Coordinated themes" caption="Whole-viewport theme presets arrive with the shared CAD theme runtime.">
            <SettingsRow label="Coordinated CAD theme" disabled>
              {select("onshape", [
                { value: "onshape", label: "Onshape" },
                { value: "studio-blue", label: "Studio Blue" },
                { value: "blueprint", label: "Blueprint" },
                { value: "midnight-glow", label: "Midnight Glow" },
              ], undefined, { ariaLabel: "Coordinated CAD theme", disabled: true })}
            </SettingsRow>
            <SettingsRow label="Reflections" disabled>
              {select("subtle", [
                { value: "off", label: "Reflections Off" },
                { value: "subtle", label: "Subtle Reflections" },
                { value: "studio", label: "Studio Reflections" },
              ], undefined, { ariaLabel: "Reflections", disabled: true })}
            </SettingsRow>
            <SettingsRow label="Environment rotation" disabled>
              <input type="range" aria-label="Environment rotation" min={0} max={360} defaultValue={0} disabled />
              <output>0°</output>
            </SettingsRow>
          </SettingsCard>
        </>
      ) : pane === "materials" ? (
        <>
          <SettingsCard icon={<AetherIcon name="layers" />} title="Materials & Edges">
            <Inspector><PartAppearancePanel /></Inspector>
            <SettingsRow label="Feature edges">
              <input
                type="checkbox"
                aria-label="Feature edges"
                checked={appearance.edgesVisible}
                onChange={(event) =>
                  cadAppearance.dispatch({ type: "set-edges-visible", visible: event.target.checked })
                }
              />
            </SettingsRow>
            <SettingsRow label="Preserve STEP / XDE colors" disabled caption="Imported color policy is not configurable yet.">
              <input type="checkbox" className="aui-switch" aria-label="Preserve STEP / XDE colors" checked disabled readOnly />
            </SettingsRow>
            <SettingsRow label="Edge definition" disabled>
              <input type="range" aria-label="Edge definition" min={0} max={100} defaultValue={82} disabled />
            </SettingsRow>
          </SettingsCard>
        </>
      ) : pane === "lighting" ? (
        <>
          <SettingsCard icon={<AetherIcon name="lighting" />} title="Lighting">
            <SettingsRow label="Preset">
              {select(
                appearance.lightingPreset,
                [
                  { value: "studio", label: "Studio" },
                  { value: "softbox", label: "Softbox" },
                  { value: "daylight", label: "Daylight" },
                  { value: "dark-room", label: "Dark room" },
                  { value: "model-studio", label: "Model Studio" },
                ],
                (preset) =>
                  cadAppearance.dispatch({
                    type: "set-lighting-preset",
                    preset: preset as CADLightingPreset,
                  }),
                { ariaLabel: "Lighting preset" },
              )}
            </SettingsRow>
            <SettingsRow label="Environment intensity">
              <input
                type="range"
                aria-label="Environment intensity"
                min={0}
                max={100}
                value={appearance.environmentPercent}
                onChange={(event) =>
                  cadAppearance.dispatch({
                    type: "set-environment-percent",
                    percent: Number(event.target.value),
                  })
                }
              />
              <output>{appearance.environmentPercent}%</output>
            </SettingsRow>
            <SettingsRow label="Cast viewport shadows" disabled caption="Shadow casting follows the lighting preset; a dedicated toggle is not implemented.">
              <input type="checkbox" className="aui-switch" aria-label="Cast viewport shadows" checked disabled readOnly />
            </SettingsRow>
            <SettingsRow label="Key light" disabled caption="Per-light rig control arrives with the shared theme runtime.">
              <input type="range" aria-label="Key light" min={0} max={100} defaultValue={40} disabled />
            </SettingsRow>
            <SettingsRow label="Fill light" disabled>
              <input type="range" aria-label="Fill light" min={0} max={100} defaultValue={16} disabled />
            </SettingsRow>
            <SettingsRow label="Rim light" disabled>
              <input type="range" aria-label="Rim light" min={0} max={100} defaultValue={8} disabled />
            </SettingsRow>
          </SettingsCard>
        </>
      ) : pane === "commands" ? (
        <>
          <SettingsCard icon={<AetherIcon name="commands" />} title="Command search" caption="Every command is searchable from the keyboard.">
            <SettingsRow label="Focus command search">
              <output>⌘K</output>
              <Button
                onClick={() => {
                  onClose?.();
                  onOpenCommandPalette();
                }}
              >
                Open
              </Button>
            </SettingsRow>
          </SettingsCard>
          <SettingsCard icon={<AetherIcon name="commands" />} title="All commands">
            <SettingsRow label="Filter">
              <input
                aria-label="Filter commands"
                value={commandQuery}
                placeholder="Search commands"
                onChange={(event) => setCommandQuery(event.target.value)}
              />
            </SettingsRow>
            {commandGroups.map(([category, list]) => (
              <div key={category} className="cad-settings-command-group">
                <strong className="aui-settings-card-caption">{category}</strong>
                {list.map((command) => (
                  <SettingsRow key={command.id} label={command.label} disabled={command.disabled} caption={command.disabledReason}>
                    {command.shortcut ? <output>{command.shortcut}</output> : null}
                    <Button
                      disabled={command.disabled}
                      onClick={() => {
                        if (isCADCommandID(command.id)) cadCommands.execute(command.id);
                        onClose?.();
                      }}
                    >
                      Run
                    </Button>
                  </SettingsRow>
                ))}
              </div>
            ))}
          </SettingsCard>
        </>
      ) : pane === "help" ? (
        <>
          <SettingsCard icon={<AetherIcon name="document" />} title="Part workflow">
            <ol className="cad-settings-steps">
              <li>Start New Part and choose a principal plane.</li>
              <li>Sketch profiles and apply dimensions and constraints.</li>
              <li>Finish Sketch, then Extrude or Revolve to rebuild the exact OCCT Body.</li>
            </ol>
          </SettingsCard>
          <SettingsCard icon={<AetherIcon name="assembly" />} title="Assembly workflow">
            <ol className="cad-settings-steps">
              <li>Import CAD files or create a Part.</li>
              <li>Place exact mate connectors on inferred topology.</li>
              <li>Choose Fastened and pick moving then target connectors.</li>
            </ol>
          </SettingsCard>
          <SettingsCard icon={<AetherIcon name="window" />} title="Keyboard and viewport">
            <SettingsRow label="Zoom to fit"><output>F</output></SettingsRow>
            <SettingsRow label="Open Sketch"><output>R</output></SettingsRow>
            <SettingsRow label="Cancel the active tool or plane choice"><output>Esc</output></SettingsRow>
            <SettingsRow label="Command palette"><output>⌘K</output></SettingsRow>
            <SettingsRow label="Orbit"><output>RMB</output></SettingsRow>
            <SettingsRow label="Pan"><output>MMB</output></SettingsRow>
            <SettingsRow label="Zoom"><output>Wheel</output></SettingsRow>
          </SettingsCard>
          <SettingsCard
            tone="notice"
            title="Where to look"
            caption="Problems reports definition warnings. Properties shows canonical Part values and exact topology statistics."
          />
        </>
      ) : pane === "navigation" ? (
        <>
          <WorkspaceOrientationSettings />
          <SettingsCard icon={<AetherIcon name="mouse" />} title="Navigation Profile" caption="Viewport-only preferences · saved in this browser.">
            <SettingsRow label="Navigation profile" disabled caption="Profiles and custom button maps arrive with input mapping.">
              {select("default", [
                { value: "default", label: "Default (RMB orbit · MMB pan)" },
                { value: "solidworks", label: "SolidWorks" },
                { value: "onshape", label: "Onshape" },
                { value: "fusion", label: "Fusion 360" },
                { value: "custom", label: "Custom" },
              ], undefined, { ariaLabel: "Navigation profile", disabled: true })}
            </SettingsRow>
          </SettingsCard>
          <SettingsCard
            icon={<AetherIcon name="history" />}
            title="Motion Response"
            caption="Tune each camera movement independently without changing its button mapping."
          >
            <SettingsRow label="Orbit speed" value="Standard" stacked disabled>
              <input type="range" aria-label="Orbit speed" min={0} max={4} defaultValue={2} disabled />
            </SettingsRow>
            <SettingsRow label="Pan speed" value="Standard" stacked disabled>
              <input type="range" aria-label="Pan speed" min={0} max={4} defaultValue={2} disabled />
            </SettingsRow>
            <SettingsRow label="Zoom speed" value="Reduced" stacked disabled>
              <input type="range" aria-label="Zoom speed" min={0} max={4} defaultValue={1} disabled />
            </SettingsRow>
            <SettingsRow label="Reverse wheel zoom direction" disabled>
              <input type="checkbox" className="aui-switch" aria-label="Reverse wheel zoom direction" disabled />
            </SettingsRow>
          </SettingsCard>
          <SettingsCard icon={<AetherIcon name="window" />} title="Keyboard" caption="Viewport shortcuts.">
            <SettingsRow label="Fit shortcut">
              <output>F</output>
            </SettingsRow>
            <SettingsRow label="Sketch shortcut">
              <output>R</output>
            </SettingsRow>
            <SettingsRow label="Cancel">
              <output>Esc</output>
            </SettingsRow>
          </SettingsCard>
        </>
      ) : (
        <>
          <SettingsCard icon={<AetherIcon name="hammer" />} title="Developer">
            <SettingsRow label="Engine frame diagnostics" disabled caption="Not implemented.">
              <input type="checkbox" className="aui-switch" aria-label="Engine frame diagnostics" disabled />
            </SettingsRow>
            <SettingsRow label="Exact topology statistics overlay" disabled caption="Shown today in the Properties panel instead.">
              <input type="checkbox" className="aui-switch" aria-label="Exact topology statistics overlay" disabled />
            </SettingsRow>
          </SettingsCard>
        </>
      )}
    </>
  );
}

function AuxToolbarChoices() {
  const shown = useSyncExternalStore(subscribeAuxToolbarItems, auxToolbarItems, auxToolbarItems);
  return <span className="cad-aux-toolbar-choices" role="group" aria-label="Aux toolbar buttons">
    {AUX_TOOLBAR_ITEMS.map(item => <label key={item.id}>
      <input type="checkbox" checked={shown.includes(item.id)} onChange={event => setAuxToolbarItem(item.id, event.currentTarget.checked)} /> {item.label}
    </label>)}
  </span>;
}
