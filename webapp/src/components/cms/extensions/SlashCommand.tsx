import { Extension, Editor, Range } from '@tiptap/core';
import Suggestion, { type SuggestionOptions } from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import { PluginKey } from '@tiptap/pm/state';
import { referenceIdPattern } from '@/lib/citations';

import { 
  forwardRef, 
  useImperativeHandle, 
  useState 
} from 'react';

interface CommandItem {
  title: string;
  description?: string;
  shortcut?: string;
  action: (editor: Editor, range: Range) => void;
}

interface SlashCommandStorage {
  references: unknown;
  onTerm?: CommandItem['action'];
  onReference?: CommandItem['action'];
}

declare module '@tiptap/core' {
  interface Storage {
    slashCommand: SlashCommandStorage;
  }
}

export function updateSlashCommandStorage(editor: Editor, storage: SlashCommandStorage) {
  Object.assign(editor.storage.slashCommand, storage);
}

interface CommandProps {
  items: CommandItem[];
  command: (item: CommandItem) => void;
}

interface CommandListHandle {
  onKeyDown: (props: { event: KeyboardEvent }) => boolean;
}

const CommandList = forwardRef<CommandListHandle, CommandProps>((props, ref) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const activeIndex = Math.min(selectedIndex, props.items.length - 1);

  const selectItem = (index: number) => {
    const item = props.items[index];
    if (item) {
      props.command(item);
    }
  };

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }: { event: KeyboardEvent }) => {
      if (!props.items.length) return false;
      if (event.key === 'ArrowUp') {
        setSelectedIndex((activeIndex + props.items.length - 1) % props.items.length);
        return true;
      }
      if (event.key === 'ArrowDown') {
        setSelectedIndex((activeIndex + 1) % props.items.length);
        return true;
      }
      if (event.key === 'Enter') {
        selectItem(activeIndex);
        return true;
      }
      return false;
    },
  }));

  return (
    <div className="bg-surface border border-border rounded shadow-lg overflow-hidden w-64 text-sm text-foreground p-1">
      {props.items.length ? (
        props.items.map((item: CommandItem, index: number) => (
          <button
            type="button"
            className={`w-full text-left px-2 py-1.5 rounded ${
              index === activeIndex ? 'bg-accent/15 text-accent' : 'hover:bg-border/60'
            }`}
            key={item.title}
            onMouseDown={event => event.preventDefault()}
            onClick={() => selectItem(index)}
          >
            {item.title}
            {item.description && <span className="block truncate text-xs text-foreground-muted">{item.description}</span>}
          </button>
        ))
      ) : (
        <div className="px-2 py-1.5 text-foreground-muted">No results</div>
      )}
    </div>
  );
});
CommandList.displayName = 'CommandList';

function insertReferenceCitation(editor: Editor, range: Range, id: string) {
  const { doc } = editor.state;
  let from = range.from;
  let previous = doc.resolve(from).nodeBefore;
  // Only combine citations in the same text block, with no intervening prose.
  while (previous?.isText && /^\s+$/.test(previous.text ?? '')) {
    from -= previous.nodeSize;
    previous = doc.resolve(from).nodeBefore;
  }
  let ids = [id];
  if (previous?.type.name === 'citation') {
    from -= previous.nodeSize;
    ids = [...new Set<string>([...previous.attrs.ids, id])];
  } else {
    from = range.from;
  }
  editor.chain().focus().insertContentAt({ from, to: range.to }, { type: 'citation', attrs: { ids } }).run();
}

export const SlashCommand = Extension.create<object, SlashCommandStorage>({
  name: 'slashCommand',

  addStorage() { return { references: undefined }; },

  addProseMirrorPlugins() {
    return [
      Suggestion<CommandItem, CommandItem>({
        editor: this.editor,
        char: '/',
        command: ({ editor, range, props }) => props.action(editor, range),
        ...getSuggestionOptions({
          onTerm: (editor, range) => this.storage.onTerm?.(editor, range),
          onReference: (editor, range) => this.storage.onReference?.(editor, range),
        }),
      }),
      Suggestion<CommandItem, CommandItem>({
        editor: this.editor,
        pluginKey: new PluginKey('referenceSuggestion'),
        char: '@',
        allow: ({ editor, state }) => editor.isEditable && !state.selection.$from.parent.type.spec.code && !(state.storedMarks ?? state.selection.$from.marks()).some(mark => mark.type.name === 'code'),
        items: ({ query }) => {
          const value = this.storage.references;
          if (!Array.isArray(value)) return [];
          const search = query.toLowerCase();
          return value.filter(item => item && typeof item.id === 'string' && referenceIdPattern.test(item.id) && typeof item.text === 'string' && item.text.trim() && item.id.toLowerCase().startsWith(search)).slice(0, 8).map(item => ({
            title: `@${item.id}`,
            description: item.text,
            action: (editor: Editor, range: Range) => insertReferenceCitation(editor, range, item.id),
          }));
        },
        command: ({ editor, range, props }: { editor: Editor; range: Range; props: CommandItem }) => props.action(editor, range),
        render: renderCommands,
      }),
    ];
  },
});

const getSuggestionOptions = (actions: {
  onTerm: CommandItem['action'];
  onReference: CommandItem['action'];
}): Partial<SuggestionOptions<CommandItem, CommandItem>> => ({
  allow: ({ editor }) => editor.isEditable,
  items: ({ query }: { query: string }): CommandItem[] => {
    return [
      {
        title: 'Term Search',
        shortcut: 'term',
        action: actions.onTerm,
      },
      {
        title: 'Add reference',
        shortcut: 'ref',
        action: actions.onReference,
      },
      {
        title: 'Heading 1',
        action: (editor: Editor, range: Range) => {
          editor.chain().focus().deleteRange(range).setNode('heading', { level: 1 }).run();
        },
      },
      {
        title: 'Heading 2',
        action: (editor: Editor, range: Range) => {
          editor.chain().focus().deleteRange(range).setNode('heading', { level: 2 }).run();
        },
      }
    ].filter(item => item.title.toLowerCase().startsWith(query.toLowerCase()) || item.shortcut?.startsWith(query.toLowerCase())).slice(0, 5);
  },

  render: renderCommands,
});

const renderCommands: NonNullable<SuggestionOptions<CommandItem, CommandItem>['render']> = () => {
    let component: ReactRenderer<CommandListHandle, CommandProps> | undefined;
    let unmount: (() => void) | undefined;

    return {
      onStart: (props) => {
        component = new ReactRenderer<CommandListHandle, CommandProps>(CommandList, {
          props,
          editor: props.editor,
          className: 'z-50',
        });
        unmount = props.mount(component.element);
      },

      onUpdate(props) {
        component?.updateProps(props);
      },

      onKeyDown(props) {
        return component?.ref?.onKeyDown(props) ?? false;
      },

      onExit() {
        unmount?.();
        component?.destroy();
        unmount = undefined;
        component = undefined;
      },
    };
};
