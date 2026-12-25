import { calculatorError } from '@/lib/calculator';
import matter from 'gray-matter';
import { z } from 'zod';
import { aiAssistanceValues } from '@/lib/ai-assistance';
import { validateArticleSynonyms } from '@/lib/article-synonyms';
import { contributorIds } from '@/lib/editorial';
import { editorialAssignmentFields, editorialCreditFields, editorialUserId } from '@/lib/editorial-access';
import { conceptId } from '@/lib/terminology';

const contentFields = ['title', 'content_type', 'calculator', 'abstract', 'snomed_id', 'synonyms', 'ai_assistance', 'editorial_division', 'editorial_section'] as const;
type Metadata = Record<string, unknown>;

// gray-matter exposes its safe YAML engine at runtime.
const yaml = (matter as typeof matter & {
  engines: { yaml: { parse(source: string): unknown; stringify(data: Metadata): string } };
}).engines.yaml;

function fields(isEditor: boolean) {
  return isEditor ? [...contentFields, ...editorialAssignmentFields, ...editorialCreditFields] : contentFields;
}

const userId = z.string().regex(editorialUserId);
const labels = z.union([z.string(), z.array(z.string())]);
const schemas = {
  content_type: z.literal('calculator').optional(),
  calculator: z.unknown(),
  title: z.string().refine(value => !/[\r\n]/.test(value)),
  abstract: z.string().optional(),
  snomed_id: z.string().refine(value => value === '' || Boolean(conceptId(value))).optional(),
  synonyms: z.custom(validateArticleSynonyms),
  ai_assistance: z.enum(aiAssistanceValues).optional(),
  editorial_division: labels.optional(),
  editorial_section: labels.optional(),
  active_author: userId.or(z.literal('')).nullish(),
  assigned_editor: userId.or(z.literal('')).nullish(),
  assigned_student_reviewers: z.array(userId).optional(),
  assigned_reviewers: z.array(userId).optional(),
  authors: z.array(userId).optional(),
  editors: z.array(userId).optional(),
} satisfies Record<ReturnType<typeof fields>[number], z.ZodType>;

export function editableFrontmatter(data: Metadata, isEditor: boolean) {
  const values = Object.fromEntries(fields(isEditor).filter(key => data[key] !== undefined).map(key => [key, data[key]]));
  return yaml.stringify(values);
}

export function applyEditableFrontmatter(source: string, current: Metadata, saved: Metadata, isEditor: boolean) {
  const parsed = yaml.parse(source);
  if (parsed !== undefined && (!parsed || typeof parsed !== 'object' || Object.getPrototypeOf(parsed) !== Object.prototype)) {
    throw new Error('Enter a single YAML mapping.');
  }
  const data = (parsed ?? {}) as Metadata;
  const allowed = fields(isEditor);
  for (const key of Object.keys(data)) {
    if (!allowed.some(field => field === key)) throw new Error(`You cannot edit "${key}" in Advanced Markdown.`);
  }
  const next = { ...current };
  for (const key of allowed) {
    const value: unknown = data[key];
    const previous = current[key];
    if (Object.is(value, previous) || Array.isArray(value) && Array.isArray(previous)
      && value.length === previous.length && value.every((item, index) => Object.is(item, previous[index]))) continue;
    if (!schemas[key].safeParse(value).success) {
      throw new Error(key === 'snomed_id' ? 'Enter the SNOMED CT concept ID as a quoted string of digits.' : `Invalid value for "${key}".`);
    }
    if ((key === 'authors' || key === 'editors') && contributorIds(saved[key]).some(id => !contributorIds(value).includes(id))) {
      throw new Error(`Keep the saved contributor credits in "${key}".`);
    }
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  const error = calculatorError(next, false);
  if (error) throw new Error(error);
  return next;
}
