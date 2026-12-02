import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { parsePartDocument } from '@aether/core/document';
import { cadCommands } from '../../core/cad-command-registry';
import { applyDocumentUnits } from '../../app/document-preferences';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
let dom, doc, apply;
beforeAll(async () => {
  dom = new JSDOM('<!doctype html><body><div class="cad-studio-viewport"></div></body>', { url: 'http://localhost/cad/' });
  for (const key of ['window', 'document', 'HTMLElement', 'CustomEvent', 'Event', 'location']) vi.stubGlobal(key, dom.window[key]);
  doc = parsePartDocument(readFileSync(new URL('../../../service/tests/fixtures/automation-part.part.json', import.meta.url), 'utf8'));
  apply = vi.fn(async (next) => { doc = next; });
  (await import('../../ui/windows/feature-authoring')).mountFeatureAuthoring(() => doc, apply);
});
afterEach(async () => {
  document.querySelectorAll('[data-feature-action="discard"]').forEach((button) => button.click());
  await new Promise((resolve) => setTimeout(resolve, 30));
});
afterAll(() => { dom.window.close(); vi.unstubAllGlobals(); });

/** Visible captions in document order: entity boxes, parameter rows and sub-setting headers. */
const captions = (win) => [...win.querySelectorAll('*')]
  .filter((el) => !el.closest('[hidden]'))
  .filter((el) => el.matches('.aui-feature-entities, .aui-feature-row, [class*="subsection"]'))
  .map((el) => el.firstElementChild?.textContent?.trim() ?? '');

it("Fillet carries Onshape's Edge controls in order, names each kernel gap, and has no Target body", async () => {
  cadCommands.execute('feature-fillet');
  const win = document.querySelector('.cad-feature-dialog');
  expect([...win.querySelectorAll('.aui-feature-tabs button, [role="tablist"] button')].map((b) => b.textContent.trim())).toEqual(['Edge', 'Full round']);
  const seen = captions(win).join(' | ');
  for (const expected of ['Entities to fillet', 'Tangent propagation', 'Measurement', 'Radius', 'Variable fillet']) expect(seen).toContain(expected);
  // Unbuilt options are not shown (no placeholders, 2026-11-26). Control is built (Distance and G2 Curvature).
  for (const gap of ['Asymmetric', 'Partial fillet', 'Allow edge overflow', 'Smooth fillet corners']) expect(seen).not.toContain(gap);
  expect(seen).not.toContain('Target body');
  // The Entities box takes the picks on the Edge tab, not the Full round face boxes mounted after it.
  expect(win.querySelector('.aui-feature-entities[aria-label^="Entities to fillet"]').dataset.picking).toBe('true');
  expect(win.querySelector('.aui-feature-entities[aria-label^="Side face"]').dataset.picking).toBe('false');
  const index = (label) => captions(win).findIndex((c) => c.startsWith(label));
  expect(index('Measurement')).toBeLessThan(index('Radius')); expect(index('Radius')).toBeLessThan(index('Variable fillet'));
  // Gaps are recorded (disabled, explained) and hidden: release builds show no placeholders.
  const gaps = [...win.querySelectorAll('[aria-disabled="true"]')];
  expect(gaps.length).toBeGreaterThanOrEqual(5);
  for (const gap of gaps) { expect(gap.title).toMatch(/kernel/); expect(gap.hidden).toBe(true); }
  // Choosing Conic refuses with the gap named, never a silent circular fillet; Curvature (G2) is enabled.
  const control = win.querySelector('select[aria-label="Control"]');
  control.value = 'conic'; control.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(win.textContent).toMatch(/conic \(rho\) fillets/));
  control.value = 'curvature'; control.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(win.textContent).not.toMatch(/conic \(rho\) fillets/));
});

it('Fillet Full round shows Side face, Opposite side face, Faces to replace and Tangent propagation', async () => {
  cadCommands.execute('feature-fillet');
  const win = document.querySelector('.cad-feature-dialog');
  [...win.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Full round').click();
  expect(win.querySelector('select[aria-label="Fillet type"]').value).toBe('full-round');
  expect(captions(win).slice(0, 4)).toEqual(['Side face', 'Opposite side face', 'Faces to replace', 'Tangent propagation']);
  await vi.waitFor(() => expect(win.textContent).toContain('Select the side face.'));
});


it('variable fillet point radii display and edit inches while retaining canonical millimetres', () => {
  applyDocumentUnits({ length: { unit: 'in', decimals: 3 } });
  try {
    cadCommands.execute('feature-fillet');
    const win = document.querySelector('.cad-feature-dialog');
    win.querySelector('input[type="checkbox"][aria-label="Variable fillet"]').click();
    const add = [...win.querySelectorAll('button')].find(button => button.textContent === 'Add point on edge');
    add.click();
    const points = win.querySelector('input[aria-label="Points on edge"]');
    expect(JSON.parse(points.value)[0].radiusMillimeters).toBe(0.5);
    const radius = win.querySelector('input[aria-label="Point 1 radius"]');
    expect(Number(radius.value)).toBeCloseTo(0.5 / 25.4, 10);
    radius.value = '0.020'; radius.dispatchEvent(new Event('change'));
    expect(JSON.parse(points.value)[0].radiusMillimeters).toBeCloseTo(0.508, 10);
    add.click();
    expect(Number(win.querySelector('input[aria-label="Point 1 radius"]').value)).toBeCloseTo(0.020, 10);
  } finally { applyDocumentUnits({}); }
});
