import { AetherIcon, Button, FieldRow, IconButton, Popover, SelectField, type PanelPlacement } from "@aether/ui";
import "./CADPopups.css";

/** Presentation controls only; the CAD shell owns the actual layout state. The tool bar's place is fixed by the
 *  standard app shell, so only panel placements are offered. */
export function CADWorkspaceLayoutPopover({anchor,onClose,panels,onPlacement,onReset}: {
  anchor: HTMLElement | null; onClose: () => void;
  panels: readonly {id:string;label:string;placement:PanelPlacement}[];
  onPlacement: (id:string,placement:PanelPlacement)=>void; onReset:()=>void;
}) {
  return (
    <Popover open={!!anchor} anchor={anchor} onClose={onClose} ariaLabel="Workspace layout" placement="bottom-end">
      <div className="cad-layout-popover">
        <div className="cad-layout-popover-header">
          <strong>Workspace layout</strong>
          <IconButton size="small" label="Close workspace layout" onClick={onClose}>
            <AetherIcon name="close" />
          </IconButton>
        </div>
        {panels.map((panel) => (
          <FieldRow key={panel.id} label={panel.label}>
            <SelectField
              aria-label={`${panel.label} placement`}
              value={panel.placement}
              options={[
                { value: "docked", label: panel.id === "properties" ? "Dock right" : "Dock left" },
                { value: "floating", label: "Float" },
                { value: "hidden", label: "Hidden" },
              ]}
              onChange={(event) => onPlacement(panel.id, event.target.value as PanelPlacement)}
            />
          </FieldRow>
        ))}
        <Button onClick={onReset}>Reset panel placements</Button>
      </div>
    </Popover>
  );
}
