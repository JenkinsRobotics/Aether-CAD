/** The five standard object tabs, composed from the same shared panel controls. */
import { useEffect, useRef, type ReactNode } from 'react';
import '../CADInspector.css';

// Object tab (StandardAppShell id) → the CAD panel requests it answers.
export const rightSidebarGroups = {
  // The checkpoint's panels (2026-11-26) sit in the standard tabs: analysis with Inspector, configurations with
  // Properties, physical material with Materials and appearance.
  inspector: ['inspect', 'surface-analysis', 'performance'],
  properties: ['inspector', 'parameters', 'configurations'],
  appearance: ['visualization', 'physical-material'],
  transform: ['mates'],
  effects: ['rendering', 'view'],
} as const;

export function rightSidebarGroup(id: string): string {
  if (id === "material") id = "visualization";
  return Object.entries(rightSidebarGroups).find(([, children]) => children.some((child) => child === id))?.[0] ?? id;
}

/** One object tab's content: its panels' sections, one after another, under the shell's header. No sub-tab strip
 *  (Properties Studio standard, Jonathan 2026-11-27); a request for one panel scrolls it into view. */
export function RightSidebarPanel({ label, tabs, request }: {
  label: string;
  tabs: { id: string; label: string; content: ReactNode }[];
  request: { id: string; sequence: number };
}) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (request.sequence) root.current?.querySelector<HTMLElement>(`[data-cad-panel="${request.id}"]`)?.scrollIntoView?.({block: 'start', behavior: 'smooth'});
  }, [request.id, request.sequence]);
  return <section ref={root} className="cad-sidebar-panel" aria-label={label}>
    {tabs.map(tab => <div key={tab.id} data-cad-panel={tab.id} className="cad-sidebar-content" aria-label={tab.label}>
      {tab.content}
    </div>)}
  </section>;
}
