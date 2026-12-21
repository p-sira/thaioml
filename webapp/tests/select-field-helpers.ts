import { fireEvent, screen, within } from '@testing-library/react';

// jsdom has no layout or scrolling. Radix scrolls the active option into view.
HTMLElement.prototype.scrollIntoView ??= () => {};

export function chooseSelectOption(trigger: HTMLElement, name: string | RegExp) {
  fireEvent.click(trigger);
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name }));
}
