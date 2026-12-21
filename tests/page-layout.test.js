import test from 'node:test';
import assert from 'node:assert/strict';
import { planPages, pageGeometry } from '../src/app/researcher/publications/collaborate/edit/[id]/utils/pageLayout.js';

// A4 at 96 dpi with 1-inch margins and the editor's 24 px gap
const A4 = { pageHeight: 1123, pageGap: 24, marginTop: 72, marginBottom: 72 };
const g = pageGeometry(A4);
// Content bands: page 1 72–1051, page 2 1219–2198, page 3 2366–3345

// Paragraphs of a given height stacked with collapsed 16 px margins, from the top
function paragraphs(heights, { start = 72, margin = 16, posStep = 10 } = {}) {
  let y = start;
  return heights.map((h, i) => {
    const b = { kind: 'block', pos: i * posStep, top: y, bottom: y + h, marginTop: margin, marginBottom: margin };
    y += h + margin;
    return b;
  });
}

test('geometry: content bands and page of a position', () => {
  assert.equal(g.contentHeight, 979);
  assert.equal(g.contentTop(1), 1219);
  assert.equal(g.pageOf(100), 0);
  assert.equal(g.pageOf(1100), 0, 'bottom margin and gap belong to the page above');
  assert.equal(g.pageOf(1219), 1);
});

test('a paragraph that crosses the end of a page moves to the next page top', () => {
  const blocks = paragraphs([400, 400, 300]); // third: 904–1204, crosses 1051
  const out = planPages(blocks, A4);
  assert.equal(out.pageCount, 2);
  assert.equal(out.spacers.length, 1);
  assert.equal(out.spacers[0].pos, 20);
  // natural top 904 + spacer + the 16 px margin that no longer collapses = 1219
  assert.equal(904 + out.spacers[0].height + 16, 1219);
});

test('no drift: twenty pages of headings and paragraphs, every block starts inside a content band', () => {
  const heights = Array.from({ length: 160 }, (_, i) => (i % 5 === 0 ? 38 : 70 + ((i * 37) % 90)));
  const blocks = paragraphs(heights);
  const out = planPages(blocks, A4);
  const spacerAt = new Map(out.spacers.map((s) => [s.pos, s.height]));
  let shift = 0;
  let prevMb = 0;
  for (const b of blocks) {
    if (spacerAt.has(b.pos)) shift += spacerAt.get(b.pos) + Math.min(prevMb, b.marginTop);
    const top = b.top + shift;
    const bottom = b.bottom + shift;
    const p = g.pageOf(top);
    assert.ok(top >= g.contentTop(p) - 1, `block ${b.pos} starts in the top margin (${top})`);
    assert.ok(bottom <= g.contentBottom(p) + 1, `block ${b.pos} runs into the bottom margin (${bottom} > ${g.contentBottom(p)})`);
    prevMb = b.marginBottom;
  }
  assert.ok(out.pageCount >= 10);
  // The first block of each new page sits exactly at the content top
  for (const s of out.spacers) {
    const b = blocks.find((x) => x.pos === s.pos);
    let sh = 0; let pm = 0;
    for (const x of blocks) {
      if (spacerAt.has(x.pos)) sh += spacerAt.get(x.pos) + Math.min(pm, x.marginTop);
      if (x === b) break;
      pm = x.marginBottom;
    }
    assert.equal(Math.round(b.top + sh), g.contentTop(g.pageOf(b.top + sh)));
  }
});

test('a table that crosses a page breaks between rows', () => {
  // A table at 700–1300 with six 100 px rows: rows 4 (1000–1100) and on do not fit
  const rows = [0, 1, 2, 3, 4, 5].map((i) => ({ pos: 101 + i * 10, top: 700 + i * 100, bottom: 800 + i * 100 }));
  const out = planPages([
    { kind: 'block', pos: 0, top: 72, bottom: 684, marginTop: 0, marginBottom: 16 },
    { kind: 'table', pos: 100, top: 700, bottom: 1300, marginTop: 16, marginBottom: 16, rows },
    { kind: 'block', pos: 200, top: 1316, bottom: 1400, marginTop: 16, marginBottom: 16 },
  ], A4);
  assert.equal(out.spacers.length, 0, 'the table is not moved whole');
  assert.equal(out.rowBreaks.length, 1);
  const rb = out.rowBreaks[0];
  assert.equal(rb.pos, 131, 'the row that does not fit (1000–1100) moves');
  assert.equal(1000 + rb.gap, 1219, 'to the next page content top');
  assert.equal(rb.paperEnd, 1123 - 1000, 'white to the end of the sheet');
  assert.equal(rb.gapEnd, rb.paperEnd + 24, 'then the grey gap');
  assert.equal(out.pageCount, 2);
});

test('a table taller than two pages breaks more than once; a short table near the bottom moves whole', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ pos: 1000 + i, top: 72 + i * 80, bottom: 152 + i * 80 }));
  const long = planPages([{ kind: 'table', pos: 999, top: 72, bottom: 72 + 30 * 80, marginTop: 0, marginBottom: 0, rows }], A4);
  assert.equal(long.rowBreaks.length, 2);
  assert.equal(long.pageCount, 3);

  const shortRows = [{ pos: 51, top: 1000, bottom: 1040 }, { pos: 52, top: 1040, bottom: 1080 }];
  const moved = planPages([
    { kind: 'block', pos: 0, top: 72, bottom: 984, marginTop: 0, marginBottom: 16 },
    { kind: 'table', pos: 50, top: 1000, bottom: 1080, marginTop: 16, marginBottom: 16, rows: shortRows.map((r) => ({ ...r, top: r.top, bottom: r.bottom })) },
  ], A4);
  // First row 1000–1040 fits, so the table splits after it rather than moving
  assert.equal(moved.rowBreaks.length, 1);
  assert.equal(moved.rowBreaks[0].pos, 52);

  const noRowFits = planPages([
    { kind: 'block', pos: 0, top: 72, bottom: 1020, marginTop: 0, marginBottom: 16 },
    { kind: 'table', pos: 50, top: 1036, bottom: 1116, marginTop: 16, marginBottom: 16, rows: [{ pos: 51, top: 1036, bottom: 1076 }, { pos: 52, top: 1076, bottom: 1116 }] },
  ], A4);
  assert.equal(noRowFits.spacers.length, 1, 'not even the first row fits: the table moves');
  assert.equal(noRowFits.rowBreaks.length, 0);
});

test('blocks taller than a page and manual page breaks', () => {
  const tall = planPages([{ kind: 'block', pos: 0, top: 72, bottom: 72 + 1500, marginTop: 0, marginBottom: 0 }], A4);
  assert.equal(tall.spacers.length, 0);
  assert.equal(tall.pageCount, 2);
  const withBreak = planPages([
    { kind: 'block', pos: 0, top: 72, bottom: 300, marginTop: 0, marginBottom: 0 },
    { kind: 'break', pos: 10, nodeSize: 1, top: 300, bottom: 300 },
    { kind: 'block', pos: 11, top: 300, bottom: 400, marginTop: 0, marginBottom: 0 },
  ], A4);
  assert.equal(300 + withBreak.forcedBreaks[0].height, 1219);
  assert.equal(withBreak.pageCount, 2);
});

test('a header row is not left alone at the bottom of a page', () => {
  const rows = [
    { pos: 51, top: 980, bottom: 1030, header: true },
    { pos: 52, top: 1030, bottom: 1110 },
    { pos: 53, top: 1110, bottom: 1190 },
  ];
  const out = planPages([
    { kind: 'block', pos: 0, top: 72, bottom: 964, marginTop: 0, marginBottom: 16 },
    { kind: 'table', pos: 50, top: 980, bottom: 1190, marginTop: 16, marginBottom: 16, rows },
  ], A4);
  assert.equal(out.spacers.length, 1, 'the table moves with its header');
  assert.equal(out.spacers[0].pos, 50);
  assert.equal(out.rowBreaks.length, 0);
});

test('a table taller than a page whose header would be orphaned moves, then breaks by rows', () => {
  const rows = [{ pos: 61, top: 990, bottom: 1040, header: true }, ...Array.from({ length: 20 }, (_, i) => ({ pos: 62 + i, top: 1040 + i * 80, bottom: 1120 + i * 80 }))];
  const out = planPages([
    { kind: 'block', pos: 0, top: 72, bottom: 974, marginTop: 0, marginBottom: 16 },
    { kind: 'table', pos: 60, top: 990, bottom: 1040 + 20 * 80, marginTop: 16, marginBottom: 16, rows },
  ], A4);
  assert.equal(out.spacers.length, 1);
  assert.equal(out.spacers[0].pos, 60);
  assert.ok(out.rowBreaks.length >= 1);
  assert.ok(!out.rowBreaks.some((r) => r.pos === 62), 'never right after the header');
});
