import remarkFlexiTable from '@motolab/remark-flexi-table';
import type { Plugin } from 'unified';
import type { Root } from 'mdast';
import { visit } from 'unist-util-visit';

/** Keep the other GFM constructs, replacing only its pipe-table tokenizer. */
export const remarkArticleTables: Plugin<[], Root> = function () {
  (this.data().micromarkExtensions ??= []).push({ disable: { null: ['table'] } });
  remarkFlexiTable.call(this, {
    headerless: false,
    singleCaret: false,
    colspanRight: false,
    multiline: false,
    caption: false,
  });
  return tree => {
    // The editor serializes hard breaks inside cells as <br>. Render these
    // as Markdown breaks without allowing arbitrary draft HTML in preview.
    visit(tree, 'tableCell', cell => {
      visit(cell, 'html', (node, index, parent) => {
        if (parent && index !== undefined && /^<br\s*\/?\s*>$/i.test(node.value)) {
          parent.children[index] = { type: 'break', position: node.position };
        }
      });
    });
  };
};
