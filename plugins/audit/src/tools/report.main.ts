// The audit report on the canvas: one readable frame that is updated when the same scope is reported again.
import { solidPaint } from '@ofp/sandbox';
import { CANVAS_ITEMS, VERDICT_TEXT, type Report, type Verdict } from '../lib/report';
import { thousands } from '../lib/scope';
import { INK, TINT, addFill, chip, drawingFor, loadInter, placeBeside, stack, text } from '../sandbox/draw';
import { breathe, newPace } from './common.main';

const OWNER_KEY = 'pegboard.reportFor';
const WIDTH = 760;
const INKS: Record<Verdict, [RGB, RGB]> = { pass: [INK.green, TINT.green], warn: [INK.amber, TINT.amber], fail: [INK.red, TINT.red], none: [INK.quiet, TINT.quiet] };

function rule(parent: FrameNode): void {
  const line = figma.createFrame();
  line.name = 'Line';
  line.resize(WIDTH, 1);
  line.fills = [solidPaint(INK.line)];
  parent.appendChild(line);
  line.layoutSizingHorizontal = 'FILL';
}

export const reportHandlers = {
  /** Draw the report beside what it is about. `ids` are the layers that were checked, none for the page. */
  'report.place': async (p: { report: Report; ids: string[] }): Promise<{ updated: boolean }> => {
    await loadInter();
    const owner = p.ids.length > 0 ? p.ids.join(' ') : 'page';
    let beside: SceneNode | null = null;
    if (p.ids.length > 0) {
      const node = await figma.getNodeByIdAsync(p.ids[0]);
      if (node && !node.removed && node.type !== 'PAGE' && node.type !== 'DOCUMENT') beside = node as SceneNode;
    }
    const { frame: sheet, isNew } = drawingFor(OWNER_KEY, owner, `Audit report, ${p.report.scope}`, 'report');
    sheet.layoutMode = 'VERTICAL';
    sheet.resize(WIDTH + 96, Math.max(1, sheet.height));
    sheet.layoutSizingHorizontal = 'FIXED';
    sheet.layoutSizingVertical = 'HUG';
    sheet.paddingTop = sheet.paddingBottom = sheet.paddingLeft = sheet.paddingRight = 48;
    sheet.itemSpacing = 32;
    sheet.cornerRadius = 16;
    sheet.fills = [solidPaint(INK.paper)];

    const head = stack('Title', 'VERTICAL', { gap: 4 });
    addFill(sheet, head);
    addFill(head, text(`Audit of ${p.report.scope}`, 32, INK.text, 'Semi Bold'));
    addFill(head, text(p.report.date, 14, INK.quiet));

    const table = stack('Summary', 'VERTICAL', { gap: 12 });
    addFill(sheet, table);
    for (const s of p.report.sections) {
      const row = stack(s.title, 'HORIZONTAL', { gap: 16, centre: true });
      addFill(table, row);
      const name = text(s.title, 15, INK.text, 'Medium');
      row.appendChild(name);
      name.textAutoResize = 'HEIGHT';
      name.resize(200, name.height);
      addFill(row, text(s.summary, 15, INK.quiet));
      row.appendChild(chip(VERDICT_TEXT[s.verdict], 13, INKS[s.verdict][0], INKS[s.verdict][1]));
      rule(table);
    }

    const pace = newPace();
    for (let i = 0; i < p.report.sections.length; i++) {
      const s = p.report.sections[i];
      if (s.items.length === 0 && !s.note) continue;
      const block = stack(s.title, 'VERTICAL', { gap: 12 });
      addFill(sheet, block);
      addFill(block, text(s.title, 20, INK.text, 'Semi Bold'));
      const shown = s.items.slice(0, CANVAS_ITEMS);
      for (const item of shown) {
        const line = stack(item.title, 'VERTICAL', { gap: 2 });
        addFill(block, line);
        const top = stack('Finding', 'HORIZONTAL', { gap: 16 });
        addFill(line, top);
        addFill(top, text(item.title, 14, INK.text, 'Medium'));
        top.appendChild(text(item.detail, 14, INK.text));
        if (item.where) addFill(line, text(item.where, 12, INK.quiet));
      }
      if (s.items.length > shown.length) addFill(block, text(`${thousands(s.items.length - shown.length)} more in the panel and in the Markdown`, 13, INK.quiet));
      if (s.note) addFill(block, text(s.note, 13, INK.quiet));
      pace.done += 300;
      pace.part = (i + 1) / p.report.sections.length;
      await breathe(pace);
    }

    if (isNew) placeBeside(sheet, beside, 120);
    figma.currentPage.selection = [sheet];
    figma.viewport.scrollAndZoomIntoView([sheet]);
    figma.commitUndo();
    return { updated: !isNew };
  },
};
