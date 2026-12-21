import { Node, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { getPageDimensions, DEFAULT_MARGINS, PAGE_GAP } from '../utils/paginationHelper';
import { planPages } from '../utils/pageLayout';

export const PaginationPluginKey = new PluginKey('pagination');

// Safety valve against a layout that never settles
const MAX_RELAYOUTS = 6;

export const PageBreak = Node.create({
  name: 'pageBreak',

  group: 'block',

  atom: true,

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    return {
      pageNumber: {
        default: null,
        parseHTML: element => element.getAttribute('data-page-number'),
        renderHTML: attributes => {
          if (!attributes.pageNumber) {
            return {};
          }
          return {
            'data-page-number': attributes.pageNumber,
          };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-page-break]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-page-break': 'true',
        class: 'page-break',
      }),
    ];
  },

  addCommands() {
    return {
      insertPageBreak: () => ({ commands }) => {
        return commands.insertContent({
          type: this.name,
        });
      },
      removeAllPageBreaks: () => ({ tr, state, dispatch }) => {
        const { doc } = state;
        const pageBreaks = [];

        doc.descendants((node, pos) => {
          if (node.type.name === this.name) {
            pageBreaks.push({ pos, node });
          }
        });

        if (pageBreaks.length === 0) {
          return false;
        }

        pageBreaks.reverse().forEach(({ pos, node }) => {
          tr.delete(pos, pos + node.nodeSize);
        });

        if (dispatch) {
          dispatch(tr);
        }

        return true;
      },
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Enter': () => this.editor.commands.insertPageBreak(),
    };
  },
});

/**
 * Measures the top-level blocks (and table rows) where they are drawn, takes away the
 * page spacing already inserted to get their natural positions, and plans the pages
 * from those (#277). Measuring real positions, instead of adding up heights, keeps
 * small errors from piling up over the pages.
 */
export function computePageLayout(view, config) {
  const dimensions = getPageDimensions(config.pageSize, config.orientation);
  const margins = { ...DEFAULT_MARGINS, ...(config.margins || {}) };
  const root = view.dom;
  const rootRect = root.getBoundingClientRect();
  // Undo any zoom transform: positions are planned in layout pixels
  const scale = root.offsetHeight > 0 && rootRect.height > 0 ? rootRect.height / root.offsetHeight : 1;
  const y = (v) => (v - rootRect.top) / scale;

  const blocks = [];
  let shift = 0; // page spacing currently drawn above the block
  let prevMarginBottom = 0;

  view.state.doc.forEach((node, offset) => {
    const dom = view.nodeDOM(offset);
    if (!dom || dom.nodeType !== 1) return;
    const rect = dom.getBoundingClientRect();

    if (node.type.name === 'pageBreak') {
      const top = y(rect.top) - shift;
      blocks.push({ kind: 'break', pos: offset, nodeSize: node.nodeSize, top, bottom: top });
      shift += parseFloat(dom.style.height) || 0;
      prevMarginBottom = 0;
      return;
    }

    const style = window.getComputedStyle(dom);
    const marginTop = parseFloat(style.marginTop) || 0;
    const marginBottom = parseFloat(style.marginBottom) || 0;
    // A spacer drawn before the block, plus the margin collapse it prevents
    const before = dom.previousElementSibling;
    if (before && before.classList.contains('page-gap')) {
      shift += before.offsetHeight + Math.min(prevMarginBottom, marginTop);
    }

    let rows = null;
    let rowGaps = 0;
    if (node.type.name === 'table') {
      rows = [];
      node.forEach((row, rowOffset) => {
        const pos = offset + 1 + rowOffset;
        const tr = view.nodeDOM(pos);
        if (!tr || tr.nodeType !== 1) return;
        const gap = parseFloat(tr.style.getPropertyValue('--pg-gap')) || 0;
        const r = tr.getBoundingClientRect();
        let header = row.childCount > 0;
        row.forEach((cell) => { if (cell.type.name !== 'tableHeader') header = false; });
        rows.push({ pos, header, top: y(r.top) - shift - rowGaps, bottom: y(r.bottom) - shift - rowGaps - gap });
        rowGaps += gap;
      });
    }

    blocks.push({
      kind: rows ? 'table' : 'block',
      pos: offset,
      top: y(rect.top) - shift,
      bottom: y(rect.bottom) - shift - rowGaps,
      marginTop,
      marginBottom,
      rows,
    });
    shift += rowGaps;
    prevMarginBottom = marginBottom;
  });

  return planPages(blocks, {
    pageHeight: dimensions.heightPx,
    pageGap: config.pageGap ?? PAGE_GAP,
    marginTop: margins.top,
    marginBottom: margins.bottom,
  });
}

function layoutSignature(layout) {
  if (!layout) return '';
  const spacers = layout.spacers
    .map(s => `${s.pos}:${Math.round(s.height)}`)
    .join(',');
  const forced = layout.forcedBreaks
    .map(b => `${b.pos}:${Math.round(b.height)}`)
    .join(',');
  const rows = (layout.rowBreaks || [])
    .map(r => `${r.pos}:${Math.round(r.gap)}`)
    .join(',');
  return `${layout.pageCount}|${spacers}|${forced}|${rows}`;
}

function buildDecorations(doc, layout, config) {
  if (!config.enabled || !layout) {
    return DecorationSet.empty;
  }

  const decorations = [];

  layout.spacers.forEach(({ pos, height }) => {
    decorations.push(
      Decoration.widget(
        pos,
        () => {
          const gap = document.createElement('div');
          gap.className = 'page-gap';
          gap.style.height = `${height}px`;
          gap.setAttribute('contenteditable', 'false');
          gap.setAttribute('aria-hidden', 'true');
          return gap;
        },
        {
          side: -1,
          key: `page-gap-${pos}-${Math.round(height)}`,
          ignoreSelection: true,
          marks: [],
        }
      )
    );
  });

  layout.forcedBreaks.forEach(({ pos, nodeSize, height }) => {
    decorations.push(
      Decoration.node(pos, pos + nodeSize, {
        style: `height: ${height}px;`,
      })
    );
  });

  // Table rows pushed to the next page: extra space above the row's content, with the
  // end of the sheet and the grey gap drawn over the cells (see .pg-row-break)
  (layout.rowBreaks || []).forEach(({ pos, gap, paperEnd, gapEnd }) => {
    const row = doc.nodeAt(pos);
    if (!row || row.type.name !== 'tableRow') return;
    decorations.push(
      Decoration.node(pos, pos + row.nodeSize, {
        class: 'pg-row-break',
        style: `--pg-gap: ${gap}px; --pg-paper: ${paperEnd}px; --pg-gap-end: ${gapEnd}px;`,
      })
    );
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Measures the rendered document after every change and keeps the page
 * layout decorations in sync.
 */
class PaginationLayoutView {
  constructor(view) {
    this.view = view;
    this.frame = null;
    this.relayouts = 0;
    this.reportedPageCount = null;

    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.schedule());
      this.observer.observe(view.dom);
    }

    this.schedule();
  }

  schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.measure();
    });
  }

  update(view, previousState) {
    this.view = view;

    const config = PaginationPluginKey.getState(view.state);
    const previousConfig = PaginationPluginKey.getState(previousState);
    const configChanged =
      config?.enabled !== previousConfig?.enabled ||
      config?.pageSize !== previousConfig?.pageSize ||
      config?.orientation !== previousConfig?.orientation ||
      config?.margins !== previousConfig?.margins ||
      config?.pageGap !== previousConfig?.pageGap;

    if (config?.onLayoutChange !== previousConfig?.onLayoutChange) {
      // A newly registered listener has not seen the current count yet
      this.reportedPageCount = null;
      this.schedule();
    }

    if (view.state.doc !== previousState.doc || configChanged) {
      this.relayouts = 0;
      this.schedule();
    }
  }

  reportPageCount(config, pageCount) {
    if (this.reportedPageCount === pageCount) return;
    this.reportedPageCount = pageCount;
    if (typeof config.onLayoutChange === 'function') {
      config.onLayoutChange({ pageCount });
    }
  }

  measure() {
    const { view } = this;
    if (!view || !view.dom || !view.dom.isConnected) return;

    const config = PaginationPluginKey.getState(view.state);
    if (!config) return;

    if (!config.enabled) {
      if (layoutSignature(config.layout) !== '') {
        view.dispatch(
          view.state.tr.setMeta(PaginationPluginKey, {
            layout: { pageCount: 1, spacers: [], forcedBreaks: [], rowBreaks: [] },
          })
        );
      }
      this.reportPageCount(config, 1);
      return;
    }

    const layout = computePageLayout(view, config);
    this.reportPageCount(config, layout.pageCount);

    if (layoutSignature(layout) === layoutSignature(config.layout)) {
      this.relayouts = 0;
      return;
    }

    if (this.relayouts >= MAX_RELAYOUTS) return;
    this.relayouts += 1;

    view.dispatch(view.state.tr.setMeta(PaginationPluginKey, { layout }));
  }

  destroy() {
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.observer) this.observer.disconnect();
  }
}

export const Pagination = Node.create({
  name: 'pagination',

  addOptions() {
    return {
      enabled: true,
      pageSize: 'A4',
      orientation: 'portrait',
      margins: { ...DEFAULT_MARGINS },
      showPageNumbers: true,
      pageNumberPosition: 'bottom-center',
      pageGap: PAGE_GAP,
      wordsPerPage: 800,
      autoCalculate: true,
      onLayoutChange: null,
    };
  },

  addProseMirrorPlugins() {
    const options = this.options;

    return [
      new Plugin({
        key: PaginationPluginKey,
        state: {
          init() {
            return {
              enabled: options.enabled,
              pageSize: options.pageSize,
              orientation: options.orientation,
              margins: options.margins,
              showPageNumbers: options.showPageNumbers,
              pageNumberPosition: options.pageNumberPosition,
              pageGap: options.pageGap,
              wordsPerPage: options.wordsPerPage,
              autoCalculate: options.autoCalculate,
              onLayoutChange: options.onLayoutChange,
              layout: { pageCount: 1, spacers: [], forcedBreaks: [], rowBreaks: [] },
              decorations: DecorationSet.empty,
            };
          },
          apply(tr, value, oldState, newState) {
            const meta = tr.getMeta(PaginationPluginKey);
            const next = meta ? { ...value, ...meta } : value;

            // A fresh measurement always rebuilds the decoration set
            if (meta && (meta.layout || 'enabled' in meta)) {
              return {
                ...next,
                decorations: buildDecorations(newState.doc, next.layout, next),
              };
            }

            if (tr.docChanged) {
              // Keep spacers attached to their block until the next measure pass
              return {
                ...next,
                decorations: next.decorations.map(tr.mapping, tr.doc),
              };
            }

            return next;
          },
        },
        props: {
          decorations(state) {
            return PaginationPluginKey.getState(state)?.decorations;
          },
        },
        view(editorView) {
          return new PaginationLayoutView(editorView);
        },
      }),
    ];
  },

  addCommands() {
    return {
      setPaginationEnabled: (enabled) => ({ tr, dispatch }) => {
        if (dispatch) {
          tr.setMeta(PaginationPluginKey, { enabled });
        }
        return true;
      },
      setPaginationOptions: (options) => ({ tr, dispatch }) => {
        if (dispatch) {
          tr.setMeta(PaginationPluginKey, options);
        }
        return true;
      },
      autoCalculatePageBreaks: () => ({ editor, tr, state, dispatch }) => {
        const { doc } = state;
        const pluginState = PaginationPluginKey.getState(state);

        if (!pluginState?.enabled) {
          return false;
        }

        editor.commands.removeAllPageBreaks();

        const { wordsPerPage } = pluginState;
        let wordCount = 0;
        const insertPositions = [];

        doc.descendants((node, pos) => {
          if (node.isText) {
            const words = node.text.split(/\s+/).filter(w => w.length > 0);
            wordCount += words.length;

            if (wordCount >= wordsPerPage) {
              const nextBlockPos = findNextBlockBoundary(doc, pos);
              if (nextBlockPos && !insertPositions.includes(nextBlockPos)) {
                insertPositions.push(nextBlockPos);
                wordCount = 0;
              }
            }
          }
        });

        insertPositions.reverse().forEach(pos => {
          tr.insert(pos, state.schema.nodes.pageBreak.create());
        });

        if (dispatch && insertPositions.length > 0) {
          dispatch(tr);
        }

        return insertPositions.length > 0;
      },
      getPageCount: () => ({ state }) => {
        const pluginState = PaginationPluginKey.getState(state);

        if (pluginState?.enabled && pluginState.layout?.pageCount) {
          return pluginState.layout.pageCount;
        }

        let pageCount = 1;
        state.doc.descendants((node) => {
          if (node.type.name === 'pageBreak') {
            pageCount++;
          }
        });

        return pageCount;
      },
    };
  },
});

function findNextBlockBoundary(doc, currentPos) {
  let foundPos = null;
  let searchPos = currentPos;

  doc.nodesBetween(currentPos, doc.content.size, (node, pos) => {
    if (foundPos !== null) return false;

    if (pos > searchPos && node.isBlock && node.type.name !== 'pageBreak') {
      foundPos = pos;
      return false;
    }
  });

  return foundPos;
}

export default Pagination;
