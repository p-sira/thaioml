import path from 'node:path';
import { importPublishedContent } from '../src/lib/import-published-content';

const repository = process.env.THAIOML_CONTENT_REPOSITORY_DIR;
if (!repository) throw new Error('Set THAIOML_CONTENT_REPOSITORY_DIR to a trusted, pinned Git checkout or bare repository.');
console.log(importPublishedContent(path.resolve(repository), path.resolve(__dirname, '../..')));
