import fs from 'node:fs';
import path from 'node:path';
import { buildTerminologyIndex } from './src/lib/terminology-index';
import { buildPublishedMediaIndex } from './src/lib/published-media';
import { buildContributionIndex, writeContributionAssets } from './src/lib/contribution-index';
import { CONTRIBUTION_ASSET_DIRECTORY } from './src/lib/contributions';
import { defineDocs, defineConfig } from 'fumadocs-mdx/config';
import { remarkThaiOMLLinker } from './src/lib/remark-thaioml-linker';
import { remarkCitations } from './src/lib/remark-citations';
import { pageSchema } from 'fumadocs-core/source/schema';
import { z } from 'zod';

const terminology = buildTerminologyIndex(path.resolve('content/docs'));
fs.mkdirSync('.source', { recursive: true });
writeContributionAssets(
  buildContributionIndex(path.resolve('content/docs/articles')),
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

export const { docs, meta } = defineDocs({
  dir: 'content/docs',
  docs: {
    schema: pageSchema.extend({
      id: z.union([z.string(), z.number()]).optional(),
      snomed_id: z.string().optional(),
      type: z.string().optional(),
      abstract: z.string().optional(),
      references: z.unknown().optional(),
      snomed_links: z.unknown().optional(),
      authors: z.array(z.string()).optional(),
      student_reviewers: z.array(z.string()).optional(),
      reviewers: z.array(z.string()).optional(),
      editors: z.array(z.string()).optional(),
      last_medical_review: z.string().optional(),
    }),
  },
});

export default defineConfig({
  mdxOptions: {
    // Managed media is resolved at request time. Do not probe private images
    // or treat the API path as a file under public/ during static compilation.
    remarkImageOptions: false,
    remarkPlugins: [remarkCitations, [remarkThaiOMLLinker, terminology, terminologyPath]],
  },
});
