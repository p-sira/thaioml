import { z } from 'zod';

const label = z.string().trim().min(1).max(120);
const id = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const input = { id, label };
const day = 86_400_000;
const date = z.iso.date();
const definition = z.strictObject({
  inputs: z.array(z.union([
    z.strictObject({ ...input, unit: label, integer: z.boolean().optional(), min: z.number(), max: z.number() }).refine(field => field.min < field.max),
    z.strictObject({ ...input, type: z.literal('date') }),
    z.strictObject({ ...input, options: z.array(z.strictObject({ label, value: z.number() })).min(2).max(50) }),
  ])).min(1).max(30),
  formula: z.string().min(1).max(500),
  result: label,
  unit: label.optional(),
  format: z.enum(['date', 'weeks_days']).optional(),
  decimals: z.int().min(0).max(6).optional(),
  maxDays: z.int().positive().optional(),
  examples: z.array(z.strictObject({ values: z.record(id, z.union([date, z.number()])), expected: z.union([label, z.number()]) })).min(1).max(20),
});
export type CalculatorDefinition = z.infer<typeof definition>;

// Parse only decimal arithmetic. Authored text never reaches a JS evaluator.
export function calculate(config: CalculatorDefinition, values: Record<string, number | string>) {
  if (Object.keys(values).length !== config.inputs.length) throw new Error('Supply exactly one value per input.');
  const inputs = new Map<string, number>();
  for (const field of config.inputs) {
    const value = values[field.id];
    if ('type' in field) {
      if (!date.safeParse(value).success) throw new Error(`Invalid date for ${field.label}.`);
      inputs.set(field.id, Date.parse(String(value)) / day);
      continue;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || ('options' in field
      ? !field.options.some(option => option.value === value)
      : value < field.min || value > field.max || field.integer && !Number.isInteger(value))) throw new Error(`Invalid value for ${field.label}.`);
    inputs.set(field.id, value);
  }
  const unused = new Set(inputs.keys());
  const tokens = config.formula.match(/[a-z][a-z0-9_]*|\d+(?:\.\d+)?|\S/g) ?? [];
  let index = 0;
  function operand(): number {
    const token = tokens[index++];
    if (token === '-') return -operand();
    if (token === '(') {
      const value = expression();
      if (tokens[index++] !== ')') throw new Error('Missing closing parenthesis.');
      return value;
    }
    if (token && /^\d/.test(token) && Number.isFinite(Number(token))) return Number(token);
    if (!token || !inputs.has(token)) throw new Error(`Expected a number or input at token ${index}.`);
    unused.delete(token);
    return inputs.get(token)!;
  }
  const precedence = (token: string) => token === '*' || token === '/' ? 2 : token === '+' || token === '-' ? 1 : 0;
  function expression(minimum = 1): number {
    let value = operand();
    while (precedence(tokens[index]) >= minimum) {
      const operator = tokens[index++];
      const right = expression(precedence(operator) + 1);
      if (operator === '/' && right === 0) throw new Error('Cannot divide by zero.');
      value = operator === '+' ? value + right : operator === '-' ? value - right
        : operator === '*' ? value * right : value / right;
      if (!Number.isFinite(value)) throw new Error('Result outside supported range.');
    }
    return value;
  }
  const result = expression();
  if (index !== tokens.length) throw new Error(`Unexpected token at position ${index + 1}.`);
  if (unused.size) throw new Error(`Unused inputs: ${[...unused].join(', ')}.`);
  if (config.format) {
    if (!Number.isInteger(result)) throw new Error('Expected a whole number of days.');
    if (config.format === 'weeks_days') {
      if (result < 0 || result > config.maxDays!) throw new Error(`Check the dates. Supported range is 0 to ${config.maxDays} days.`);
      return `${Math.floor(result / 7)}w ${result % 7}d`;
    }
    const output = new Date(result * day);
    if (!(output.getUTCFullYear() >= 1 && output.getUTCFullYear() <= 9999)) throw new Error('Date outside supported range.');
    return output.toISOString().slice(0, 10);
  }
  return result.toLocaleString('en-US', { useGrouping: false, minimumFractionDigits: config.decimals, maximumFractionDigits: config.decimals });
}

export const calculatorSchema = definition.superRefine((config, context) => {
  const issue = (message: string) => context.addIssue({ code: 'custom', message });
  if (config.format ? config.decimals !== undefined || config.unit !== undefined : config.decimals === undefined)
    return issue('Use decimals and optional units only for numeric results.');
  if ((config.format === 'weeks_days') !== (config.maxDays !== undefined)) return issue('Provide maxDays only for weeks_days results.');
  if (new Set(config.inputs.map(field => field.id)).size !== config.inputs.length) return issue('Input IDs must be unique.');
  for (const field of config.inputs) {
    if ('options' in field && new Set(field.options.map(option => option.label)).size !== field.options.length)
      return issue(`Duplicate option label for ${field.label}.`);
  }
  for (const [index, example] of config.examples.entries()) {
    try {
      const actual = calculate(config, example.values);
      if ((config.format ? actual : Number(actual)) !== example.expected) return issue(`Example ${index + 1} gives ${actual}, expected ${example.expected}.`);
    } catch (error) {
      return issue(`Example ${index + 1}: ${(error as Error).message}`);
    }
  }
});

export function calculatorError(data: Record<string, unknown>, required: boolean) {
  if (data.content_type !== undefined && data.content_type !== 'calculator') return 'Invalid content type.';
  if (data.calculator === undefined) {
    if (required && data.content_type === 'calculator') return 'Add a calculator definition before review.';
    return;
  }
  if (data.content_type !== 'calculator') return 'Set content_type to calculator.';
  const parsed = calculatorSchema.safeParse(data.calculator);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return ['calculator', ...issue.path].join('.') + ': ' + issue.message;
  }
}
