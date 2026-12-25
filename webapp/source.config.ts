import { calculatorSchema } from './src/lib/calculator';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { planRelease } from './scripts/library-release.mjs';
import { buildTerminologyIndex } from './src/lib/terminology-index';
import { buildLibraryRedirects } from './src/lib/build-library-redirects';
import { buildPublishedMediaIndex } from './src/lib/published-media';
import { articleRevisionDates, buildContributionIndex, writeContributionAssets } from './src/lib/contribution-index';
import { CONTRIBUTION_ASSET_DIRECTORY } from './src/lib/contributions';
import { editorialUserId } from './src/lib/editorial-access';
import { buildArticlePublicationData, publicArticleHistory } from './src/lib/article-publication-index';
import { buildPublishedArticleCatalog } from './src/lib/published-article-catalog';
import { credentialsSchema } from './src/lib/user-profile';
import { defineDocs, defineConfig } from 'fumadocs-mdx/config';
import { remarkThaiOMLLinker } from './src/lib/remark-thaioml-linker';
import { remarkCitations } from './src/lib/remark-citations';
import { remarkArticleTables } from './src/lib/remark-article-tables';
import { remarkArticleMarks } from './src/lib/remark-article-marks';
import { remarkArticleTitle } from './src/lib/remark-article-title';
import { rehypeArticleSections } from './src/lib/rehype-article-sections';
import { flexiTableHandlers } from '@motolab/remark-flexi-table';
import { pageSchema } from 'fumadocs-core/source/schema';
import { z } from 'zod';
import { aiAssistanceDeclaration, aiAssistanceValues } from './src/lib/ai-assistance';

const redirects = buildLibraryRedirects();
const terminology = buildTerminologyIndex(path.resolve('content/docs'), redirects);
fs.mkdirSync('.source', { recursive: true });
const aliasesPath = path.resolve('.source/concept-redirects.json');
const aliases = JSON.stringify(redirects.concepts.map(({ from, to }) => ({ from, to })));
if (!fs.existsSync(aliasesPath) || fs.readFileSync(aliasesPath, 'utf8') !== aliases) {
  fs.writeFileSync(aliasesPath, aliases);
}
const termsVersionPath = path.resolve('.source/terms-version.json');
const termsVersion = JSON.stringify(createHash('sha256').update(JSON.stringify(
  ['terms-of-use.md', 'terms-of-use-th.md'].map(file => fs.readFileSync(path.join('content/docs', file), 'utf8'))
)).digest('hex'));
if (!fs.existsSync(termsVersionPath) || fs.readFileSync(termsVersionPath, 'utf8') !== termsVersion) {
  fs.writeFileSync(termsVersionPath, termsVersion);
}
const articleDirectory = path.resolve('content/docs/articles');
const studioCatalogPath = path.resolve('public/studio-articles.json');
const conceptsByBlob: Record<string, string | null> = {};
const catalog = buildPublishedArticleCatalog(articleDirectory, conceptsByBlob);
const studioCatalog = JSON.stringify(catalog);
const conceptsPath = path.resolve('.source/published-concepts.json');
const concepts = JSON.stringify(conceptsByBlob);
if (!fs.existsSync(conceptsPath) || fs.readFileSync(conceptsPath, 'utf8') !== concepts) {
  fs.writeFileSync(conceptsPath, concepts);
}
if (!fs.existsSync(studioCatalogPath) || fs.readFileSync(studioCatalogPath, 'utf8') !== studioCatalog) {
  fs.writeFileSync(studioCatalogPath, studioCatalog);
}
const contentRepository = process.env.THAIOML_CONTENT_REPOSITORY_DIR;
const articleHistory = publicArticleHistory(articleDirectory, contentRepository);
const publicationIndexPath = path.resolve('.source/article-publications.json');
const publicationData = buildArticlePublicationData(articleDirectory, articleHistory, contentRepository);
const publications = JSON.stringify(publicationData.publications);
if (!fs.existsSync(publicationIndexPath) || fs.readFileSync(publicationIndexPath, 'utf8') !== publications) {
  fs.writeFileSync(publicationIndexPath, publications);
}
const cache = process.env.THAIOML_LIBRARY_CACHE;
const plan = cache && planRelease(cache, catalog, publicationData.publications, terminology);
if (plan) fs.writeFileSync('.source/release-plan.json', JSON.stringify(plan));
const reusedPath = '.source/reused-pages.json';
const reused = JSON.stringify(plan ? plan.reuse : []);
if (!fs.existsSync(reusedPath) || fs.readFileSync(reusedPath, 'utf8') !== reused) {
  fs.writeFileSync(reusedPath, reused);
}

const articleVersionsPath = path.resolve('.source/article-versions.json');
const articleVersions = JSON.stringify(publicationData.versions);
if (!fs.existsSync(articleVersionsPath) || fs.readFileSync(articleVersionsPath, 'utf8') !== articleVersions) {
  fs.writeFileSync(articleVersionsPath, articleVersions);
}
writeContributionAssets(
  buildContributionIndex(articleDirectory, articleRevisionDates(articleDirectory, articleHistory)),
  path.resolve('public', CONTRIBUTION_ASSET_DIRECTORY),
  path.resolve('.source/contributions.json'),
);
const mediaIndexPath = path.resolve('.source/media.json');
const mediaIndex = JSON.stringify(buildPublishedMediaIndex(path.resolve('content/docs/articles'), path.resolve('public')));
if (!fs.existsSync(mediaIndexPath) || fs.readFileSync(mediaIndexPath, 'utf8') !== mediaIndex) {
  fs.writeFileSync(mediaIndexPath, mediaIndex);
}
const terminologyPath = path.resolve('.source/terminology.json');
const serializedTerminology = JSON.stringify(terminology);
if (!fs.existsSync(terminologyPath) || fs.readFileSync(terminologyPath, 'utf8') !== serializedTerminology) {
  fs.writeFileSync(terminologyPath, serializedTerminology);
}

const creditedUsers = z.array(z.string().regex(editorialUserId)).optional();

export const { docs, meta } = defineDocs({
  dir: 'content/docs',
  docs: {
    schema: pageSchema.extend({
      id: z.union([z.string(), z.number()]).optional(),
      snomed_id: z.string().optional(),
      content_type: z.literal('calculator').optional(),
      calculator: calculatorSchema.optional(),
      type: z.string().optional(),
      abstract: z.string().optional(),
      synonyms: z.array(z.string().trim().min(1)).optional(),
      authors: creditedUsers,
      student_reviewers: creditedUsers,
      reviewers: creditedUsers,
      reviewer_qualifications: z.record(z.string().regex(editorialUserId), credentialsSchema).optional(),
      editors: creditedUsers,
      contributor_names: z.record(z.string().regex(editorialUserId), z.string()).optional(),
      last_medical_review: z.string().optional(),
      ai_assistance: z.preprocess(value => value === undefined ? undefined : aiAssistanceDeclaration({ ai_assistance: value }), z.enum(aiAssistanceValues).optional()),
      ai_assisted: z.boolean().optional(),
    }),
  },
});

export default defineConfig({
  mdxOptions: {
    // Managed media is resolved at request time. Do not probe private images
    // or treat the API path as a file under public/ during static compilation.
    remarkImageOptions: false,
    remarkPlugins: [remarkArticleTitle, remarkArticleTables, remarkArticleMarks, remarkCitations, [remarkThaiOMLLinker, terminology, terminologyPath]],
    remarkRehypeOptions: { handlers: flexiTableHandlers() },
    rehypePlugins: defaults => [...defaults, rehypeArticleSections],
  },
});
