/**
 * Page layout for the paginated editor (#277). Pure: no DOM.
 *
 * Input: the document's top-level blocks with their positions measured as if no page
 * spacing had been inserted ("natural" positions, in px from the top of the editor,
 * which is the top of page 1). Output: where to insert space so that nothing sits in
 * a page's bottom margin, the grey gap or the next page's top margin.
 *
 *  - a block that does not fit on the rest of a page moves to the top of the next
 *    page (a spacer before it); a block taller than a page stays and runs over
 *  - a table breaks between rows: the first row that does not fit is pushed to the
 *    next page (a row break); a single row taller than a page runs over
 *  - a manual page break fills the rest of its page
 *
 * Working from natural positions (rather than adding up heights) keeps errors from
 * piling up over the pages, and makes the layout settle in one pass.
 */

export const TOLERANCE = 1;

/** Page bands for { pageHeight, pageGap, marginTop, marginBottom }. */
export function pageGeometry({ pageHeight, pageGap, marginTop, marginBottom }) {
  const pitch = pageHeight + pageGap;
  const contentHeight = pageHeight - marginTop - marginBottom;
  const contentTop = (k) => marginTop + k * pitch;
  const contentBottom = (k) => contentTop(k) + contentHeight;
  // Page k owns everything from its content top to the next page's content top.
  const pageOf = (y) => Math.max(0, Math.floor((y + TOLERANCE - marginTop) / pitch));
  return { pitch, contentHeight, contentTop, contentBottom, pageOf, pageGap, marginBottom };
}

/**
 * @param blocks [{ kind: 'block'|'table'|'break', pos, nodeSize?, top, bottom,
 *                  marginTop, marginBottom, rows?: [{ pos, top, bottom, header? }] }]
 *               natural positions, in document order; header: a row of header cells
 * @returns { pageCount, spacers: [{ pos, height }], forcedBreaks: [{ pos, nodeSize, height }],
 *            rowBreaks: [{ pos, gap, paperEnd, gapEnd }] }
 *   rowBreaks: gap = space added above the row; within it, the old page's paper ends at
 *   paperEnd and the grey gap at gapEnd (so the gap can be drawn over the table).
 */
export function planPages(blocks = [], geometry) {
  const g = pageGeometry(geometry);
  const spacers = [];
  const forcedBreaks = [];
  const rowBreaks = [];
  if (g.contentHeight <= 0) return { pageCount: 1, spacers, forcedBreaks, rowBreaks };

  let shift = 0; // space inserted so far
  let prevMarginBottom = 0;
  let end = g.contentTop(0); // bottom of the last block, with the space inserted

  const fitsOn = (top, bottom) => bottom <= g.contentBottom(g.pageOf(top)) + TOLERANCE;
  const firstOnPage = (top, marginTop = 0) => top <= g.contentTop(g.pageOf(top)) + marginTop + TOLERANCE;

  // Move a block to the next page's content top. A spacer before it also stops its top
  // margin collapsing with the previous block's bottom margin; that space counts too.
  const moveBlock = (b, top) => {
    const lost = Math.min(prevMarginBottom, b.marginTop || 0);
    const height = Math.max(0, g.contentTop(g.pageOf(top) + 1) - top - lost);
    spacers.push({ pos: b.pos, height });
    shift += height + lost;
  };

  for (const b of blocks) {
    if (b.kind === 'break') {
      const y = b.top + shift;
      const height = Math.max(0, g.contentTop(g.pageOf(Math.max(y, end)) + 1) - y);
      forcedBreaks.push({ pos: b.pos, nodeSize: b.nodeSize, height });
      shift += height;
      end = y + height;
      prevMarginBottom = 0;
      continue;
    }

    const height = b.bottom - b.top;
    let top = b.top + shift;

    if (!fitsOn(top, b.bottom + shift) && !firstOnPage(top, b.marginTop)) {
      // A header row is never left alone at the bottom of a page: the first body row
      // has to fit too, or the table moves whole.
      const firstBody = b.kind === 'table' ? (b.rows?.find((r) => !r.header) || b.rows?.[0]) : null;
      const rowsCanSplit = firstBody && fitsOn(firstBody.top + shift, firstBody.bottom + shift);
      // Move it whole unless it is a table whose first body row still fits here. Other
      // blocks taller than a page stay; a tall table moves and then breaks by rows.
      if (!rowsCanSplit && (height <= g.contentHeight || b.kind === 'table')) {
        moveBlock(b, top);
        top = b.top + shift;
      }
    }

    if (b.kind === 'table' && b.rows?.length && !fitsOn(top, b.bottom + shift)) {
      for (const r of b.rows) {
        const rTop = r.top + shift;
        const rBottom = r.bottom + shift;
        if (fitsOn(rTop, rBottom) || firstOnPage(rTop) || r.bottom - r.top > g.contentHeight) continue;
        const p = g.pageOf(rTop);
        const gap = g.contentTop(p + 1) - rTop;
        const paperEnd = Math.max(0, g.contentBottom(p) + g.marginBottom - rTop);
        rowBreaks.push({ pos: r.pos, gap, paperEnd, gapEnd: paperEnd + g.pageGap });
        shift += gap;
      }
    }

    prevMarginBottom = b.marginBottom || 0;
    end = b.bottom + shift;
  }

  const pageCount = g.pageOf(Math.max(end - TOLERANCE, g.contentTop(0))) + 1;
  return { pageCount, spacers, forcedBreaks, rowBreaks };
}
