import { Modal } from '@/components/ui/Modal';
import { commentShortcut, linkShortcut, saveShortcut, shortcutLabel } from './editor-shortcuts';

const richFormatting = [
  ['Bold', 'B'],
  ['Italic', 'I'],
  ['Strikethrough', 'Shift+S'],
  ['Heading 2', 'Alt+2'],
  ['Heading 3', 'Alt+3'],
  ['Numbered list', 'Shift+7'],
  ['Bulleted list', 'Shift+8'],
  ['Blockquote', 'Shift+B'],
  ['Inline code', 'E'],
  ['Insert or edit link', linkShortcut],
];

export default function KeyboardShortcutsDialog({ apple, rich, markdown, annotate, reply, save, onClose }: {
  apple: boolean;
  rich: boolean;
  markdown: boolean;
  annotate: boolean;
  reply: boolean;
  save: boolean;
  onClose: () => void;
}) {
  const shortcuts = [
    ...(save ? [['Save to GitHub', saveShortcut]] : []),
    ...(rich || markdown ? [['Undo', 'Z'], ['Redo', apple ? 'Shift+Z' : 'Y']] : []),
    ...(rich ? richFormatting : []),
    ...(annotate ? [['Comment on selection', commentShortcut]] : []),
    ...(reply ? [['Post from the comment or reply field', 'Enter']] : []),
    ...(rich ? [['Save from the article marker dialog', 'Enter']] : []),
    ...(markdown ? [['Select parent syntax', 'I']] : []),
  ];

  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <div className="space-y-3 p-5 text-sm">
        <p>{shortcuts.length ? 'Shortcuts available in the current view.' : 'No Studio shortcuts are available in this view.'}</p>
        {shortcuts.length > 0 && (
          <dl className="divide-y divide-border">
            {shortcuts.map(([action, keys]) => (
              <div key={action} className="flex items-baseline justify-between gap-4 py-1.5">
                <dt>{action}</dt>
                <dd className="shrink-0"><kbd>{shortcutLabel(keys, apple)}</kbd></dd>
              </div>
            ))}
            {markdown && (
              <>
                <div className="flex items-baseline justify-between gap-4 py-1.5">
                  <dt>Indent or outdent</dt>
                  <dd><kbd>Tab</kbd> / <kbd>Shift+Tab</kbd></dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-1.5">
                  <dt>Move focus out of Markdown</dt>
                  <dd className="shrink-0"><kbd>Esc</kbd> then <kbd>Tab</kbd> or <kbd>Shift+Tab</kbd></dd>
                </div>
              </>
            )}
          </dl>
        )}
      </div>
    </Modal>
  );
}
