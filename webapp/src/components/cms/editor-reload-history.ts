import { history, redo, undo, undoDepth, redoDepth, closeHistory } from '@tiptap/pm/history';
import { EditorState, Selection } from '@tiptap/pm/state';
import { Step } from '@tiptap/pm/transform';

export function captureRichHistory(state: EditorState) {
  const past = undoDepth(state);
  const future = redoDepth(state);
  // Use only the history plugin while traversing a detached state. Editor
  // plugins may have side effects or append transactions on the live view.
  let snapshot = state.reconfigure({ plugins: [history()] });
  for (let index = 0; index < past; index++) {
    if (!undo(snapshot, transaction => { snapshot = snapshot.apply(transaction); })) {
      throw new Error('Incomplete undo history');
    }
  }
  const start = snapshot.doc.toJSON();
  const events: { before: unknown; after: unknown; steps: unknown[] }[] = [];
  for (let index = 0; index < past + future; index++) {
    const before = snapshot.selection.toJSON();
    if (!redo(snapshot, transaction => {
      events.push({
        before,
        after: transaction.selection.toJSON(),
        steps: transaction.steps.map(step => step.toJSON()),
      });
      snapshot = snapshot.apply(transaction);
    })) throw new Error('Incomplete redo history');
  }
  return { start, events, future };
}

export function restoreRichHistory(current: EditorState, saved: ReturnType<typeof captureRichHistory>) {
  const { schema } = current;
  if (!Array.isArray(saved.events) || !Number.isInteger(saved.future) ||
      saved.future < 0 || saved.future > saved.events.length) throw new Error('Invalid history');
  let state = EditorState.create({ schema, doc: schema.nodeFromJSON(saved.start), plugins: [history({ depth: Math.max(100, saved.events.length) })] });
  state.doc.check();
  for (const event of saved.events) {
    state = state.apply(state.tr.setSelection(Selection.fromJSON(state.doc, event.before)));
    const transaction = closeHistory(state.tr);
    for (const step of event.steps) transaction.step(Step.fromJSON(schema, step));
    transaction.doc.check();
    state = state.apply(transaction.setSelection(Selection.fromJSON(transaction.doc, event.after)));
  }
  for (let index = 0; index < saved.future; index++) {
    if (!undo(state, transaction => { state = state.apply(transaction); })) throw new Error('Incomplete restored history');
  }
  if (undoDepth(state) !== saved.events.length - saved.future || redoDepth(state) !== saved.future ||
      !state.doc.eq(current.doc)) throw new Error('History does not match the restored document');
  return state.reconfigure({ plugins: current.plugins });
}
