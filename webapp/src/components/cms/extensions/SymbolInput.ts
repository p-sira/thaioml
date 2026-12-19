import { Extension, textInputRule } from '@tiptap/core';

export const SymbolInput = Extension.create({
  name: 'symbolInput',
  addInputRules() {
    return [
      textInputRule({ find: /(?:<->|←>)$/, replace: '↔' }),
      textInputRule({ find: /<-$/, replace: '←' }),
      textInputRule({ find: /->$/, replace: '→' }),
      textInputRule({ find: />=$/, replace: '≥' }),
      textInputRule({ find: /<=$/, replace: '≤' }),
    ];
  },
});
