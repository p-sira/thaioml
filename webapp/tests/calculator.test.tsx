import { fireEvent, render, screen } from '@testing-library/react';
import Calculator from '@/components/Calculator';
import { calculate, calculatorSchema } from '@/lib/calculator';

const dating = calculatorSchema.parse({
  inputs: [{ id: 'edc', type: 'date', label: 'Due date' }, { id: 'visit', type: 'date', label: 'Visit' }],
  formula: '280 - (edc - visit)', format: 'weeks_days', result: 'GA', maxDays: 314,
  examples: [{ values: { edc: '2024-03-01', visit: '2024-02-29' }, expected: '39w 6d' }],
});

test('a date change clears the previous result and rejects dates before gestation', () => {
  render(<Calculator config={dating} />);
  const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  set('Due date', '2024-03-01');
  set('Visit', '2024-03-02');
  fireEvent.click(screen.getByText('Calculate'));
  expect(screen.getByRole('status').textContent).toBe('GA: 40w 1d');
  set('Visit', '2023-01-01');
  expect(screen.getByRole('status').textContent).toBe('');
  fireEvent.click(screen.getByText('Calculate'));
  expect(screen.getByRole('status').textContent).toMatch(/Check the dates/);
});

test('calendar arithmetic round-trips across leap day and rejects invalid dates and examples', () => {
  const inverse = calculatorSchema.parse({
    ...dating, format: 'date', maxDays: undefined, formula: 'visit + 280 - (weeks * 7 + days)',
    inputs: [dating.inputs[1], { id: 'weeks', label: 'Weeks', min: 0, max: 44, unit: 'w', integer: true },
      { id: 'days', label: 'Days', min: 0, max: 6, unit: 'd', integer: true }],
    examples: [{ values: { visit: '2024-02-29', weeks: 39, days: 6 }, expected: '2024-03-01' }],
  });
  expect(calculate(inverse, { visit: '2024-02-28', weeks: 39, days: 5 })).toBe('2024-03-01');
  expect(() => calculate(inverse, { visit: '2023-02-29', weeks: 39, days: 5 })).toThrow();
  expect(() => calculate(inverse, { visit: '2024-02-28', weeks: 39, days: 7 })).toThrow();
  expect(calculatorSchema.safeParse({ ...dating, formula: '280 + (edc - visit)' }).success).toBe(false);
});

test('scored choices and numeric ranges constrain arithmetic and reject executable input', () => {
  const config = calculatorSchema.parse({
    inputs: [{ id: 'n', label: 'Count', min: 0, max: 10, unit: 'items' },
      { id: 'bonus', label: 'Bonus', options: [{ label: 'Yes', value: 1 }, { label: 'No', value: 0 }] }],
    formula: 'bonus + n / 3', result: 'Score', decimals: 2,
    examples: [{ values: { n: 5, bonus: 1 }, expected: 2.67 }],
  });
  expect(() => calculate(config, { n: 5, bonus: 2 })).toThrow();
  expect(() => calculate(config, { n: 11, bonus: 1 })).toThrow();
  for (const formula of ['n + bonus; alert(1)', 'n / (bonus - 1)', 'n + missing', 'n + bonus ** 2']) {
    expect(calculatorSchema.safeParse({ ...config, formula }).success).toBe(false);
  }
});
