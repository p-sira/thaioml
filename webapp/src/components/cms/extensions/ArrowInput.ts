import { Extension, textInputRule } from '@tiptap/core';

export const ArrowInput = Extension.create({
  name: 'arrowInput',
  addInputRules() {
    return [
      textInputRule({ find: /(?:<->|←>)$/, replace: '↔' }),
      textInputRule({ find: /<-$/, replace: '←' }),
      textInputRule({ find: /->$/, replace: '→' }),
    ];
  },
});
