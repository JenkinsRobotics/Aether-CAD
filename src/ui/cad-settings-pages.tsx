import { useState } from "react";
import type { AppSettingsPage } from "@aether/session/home/settings-catalog";
import { CADSettingsPane, type CADSettingsPaneProps } from "./CADSettingsWindow";

/** Aether CAD's own settings pages (2026-12-01): the editor's settings panes, one page each. With the library's,
 *  the shared Aether Studio pages and the server page (session home's useAppSettingsPages) they are CAD's one
 *  settings catalog, shown the same in the home's Settings and in the editor's settings window. */
const PANES: readonly [id: string, label: string, icon: AppSettingsPage["icon"], group: string, hint: string][] = [
  ["workspace", "Workspace", "folder", "Aether CAD", "Where new documents are kept, and authoring defaults."],
  ["layout", "Layout", "layout", "Aether CAD", "The editor's tool bar, panels and window layout."],
  ["ui", "UI", "sidebar", "Aether CAD", "Color mode, theme and feature window style."],
  ["renderer", "Renderer", "cube", "Viewport", "Rendering and performance."],
  ["appearance", "Appearance", "palette", "Viewport", "Part colors, display style and background."],
  ["materials", "Materials & Edges", "layers", "Viewport", "Materials and edge display."],
  ["lighting", "Lighting", "lighting", "Viewport", "Lighting presets and the floor."],
  ["navigation", "Navigation", "mouse", "Viewport", "Mouse, trackpad and view cube navigation."],
  ["commands", "Commands", "commands", "Reference", "Every command, searchable, with its shortcut."],
  ["help", "Help", "help", "Reference", "Shortcuts and where to learn more."],
  ["developer", "Developer", "hammer", "Advanced", "Diagnostics for development."],
];

export function cadSettingsPages(props: Omit<CADSettingsPaneProps, "pane">): AppSettingsPage[] {
  return PANES.map(([pane, label, icon, group, hint]) => ({ id: `cad-${pane}`, label, icon, group, hint, body: <CADSettingsPane pane={pane} {...props} /> }));
}

const CHROME_KEY = "aether-cad.chrome.studio-v1";
/** The same pane outside the editor (the home's Settings): the editor's layout choice is read and saved on the device. */
function HomePane(props: { pane: string }) {
  const [chromeTheme, setChromeTheme] = useState<"suite" | "classic">(() => { try { return localStorage.getItem(CHROME_KEY) === "classic" ? "classic" : "suite"; } catch { return "suite"; } });
  return <CADSettingsPane {...props} chromeTheme={chromeTheme} paletteCommands={[]} onOpenCommandPalette={() => {}}
    onChromeTheme={theme => { setChromeTheme(theme); try { localStorage.setItem(CHROME_KEY, theme); } catch { /* this session only */ } }} />;
}
export function cadHomeSettingsPages(): AppSettingsPage[] {
  return PANES.map(([pane, label, icon, group, hint]) => ({ id: `cad-${pane}`, label, icon, group, hint, body: <HomePane pane={pane} /> }));
}
