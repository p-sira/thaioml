import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import type { ArticleDocument } from '../src/lib/article-document';
import { remarkArticleMarks } from '../src/lib/remark-article-marks';
import { remarkArticleTables } from '../src/lib/remark-article-tables';
import { remarkCitations } from '../src/lib/remark-citations';
import { skipAutomaticTerminologyLinks } from '../src/lib/remark-thaioml-linker';
import {
  articleConceptId, defaultMatchCase, mappingTarget, overlappingMapping,
  terminologyLinks, terminologyMatcher, terminologyTarget,
} from '../src/lib/terminology';
import { auditEditorialCheckout } from './audit-editorial-checkout';

type Occurrence = { phrase: string; bodyLine: number | null; context: string; treatmentDetails: boolean };
type Decision = {
  phrase: string;
  id: string;
  label: string;
  reason: string;
  before: number;
  after: number;
  added: Occurrence[];
  removed: Occurrence[];
};
const processor = unified().use(remarkParse).use(remarkGfm)
  .use(remarkArticleTables).use(remarkArticleMarks).use(remarkCitations);

function auditArticle({ content, data }: ArticleDocument) {
  const links = terminologyLinks(data.snomed_links);
  const own = articleConceptId(data);
  const candidate = terminologyLinks(links);
  const decisions = new Map<string, Decision>();
  for (const [phrase, entry] of Object.entries(links)) {
    const { id, label, matchCase, target } = terminologyTarget(entry);
    let reason = 'candidate';
    if (!matchCase) reason = 'already insensitive';
    else if (id === own) reason = 'self link';
    else if (defaultMatchCase(phrase)) reason = 'abbreviation-like';
    else if (overlappingMapping(links, phrase, false, phrase)) reason = 'case collision';
    else candidate[phrase] = mappingTarget(target, false);
    decisions.set(phrase, { phrase, id, label, reason, before: 0, after: 0, added: [], removed: [] });
  }
  if (!decisions.size) return [];

  const before = terminologyMatcher(links, own);
  const after = terminologyMatcher(candidate, own);
  function compare(text: string, bodyLine: number | null, treatmentDetails: boolean) {
    const oldMatches = [...(before?.(text) ?? [])];
    const newMatches = [...(after?.(text) ?? [])];
    type Match = (typeof oldMatches)[number];
    const key = ({ key, start }: Match) => JSON.stringify([key, start]);
    const oldKeys = new Set(oldMatches.map(key));
    const newKeys = new Set(newMatches.map(key));
    const occurrence = ({ phrase, start }: Match): Occurrence => ({
      phrase, bodyLine, treatmentDetails,
      context: text.slice(Math.max(0, start - 95), start + phrase.length + 95),
    });
    for (const match of oldMatches) {
      const decision = decisions.get(match.key)!;
      decision.before++;
      if (!newKeys.has(key(match))) decision.removed.push(occurrence(match));
    }
    for (const match of newMatches) {
      const decision = decisions.get(match.key)!;
      decision.after++;
      if (!oldKeys.has(key(match))) decision.added.push(occurrence(match));
    }
  }
  const input = { value: content, data: { thaiomlArticleData: data } };
  const tree = processor.runSync(processor.parse(input), input);
  visit(tree, 'emphasis', node => {
    const details = node.data?.hProperties?.['data-treatment-details'];
    if (typeof details === 'string') compare(details, node.position?.start.line ?? null, true);
  });
  visit(tree, (node, index, parent) => {
    if (skipAutomaticTerminologyLinks(node)) return SKIP;
    if (node.type === 'text' && parent && index !== undefined) compare(node.value, node.position?.start.line ?? null, false);
  });
  return [...decisions.values()];
}

const [checkout, ...extra] = process.argv.slice(2);
if (!checkout || extra.length) throw new Error('Usage: audit-terminology-case <editorial-checkout>');
const report = auditEditorialCheckout(checkout, (_root, _file, article) => auditArticle(article));
console.log(JSON.stringify(report, null, 2));
if (report.errors.length) process.exitCode = 1;
