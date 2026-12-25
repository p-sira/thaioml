import type { ProfileCredentials } from './user-profile'
import { editorialUserId } from './editorial-access'
import { ARTICLE_PAGE_SIZE } from './article-pagination'

export const ARTICLE_STATUSES = [
  ['pitch', 'Pitch'],
  ['accepted', 'Accepted'],
  ['drafting', 'Drafting'],
  ['in_review', 'In review'],
  ['approved', 'Ready for editorial check'],
  ['published', 'Published'],
] as const

export interface ArticleData {
  title?: string
  snomed_id?: string
  id?: string | number
  content_type?: 'calculator'
  type?: string
  tags?: string[]
  parents?: string[]
  synonyms?: string[]
  editorial_division?: string | string[]
  editorial_section?: string | string[]
  review_status?: string
  abstract?: string
  ai_assistance?: import('./ai-assistance').AiAssistance
  assigned_editor?: string
  assigned_reviewers?: string | string[]
  assigned_student_reviewers?: string | string[]
  active_author?: string
  contributor_names?: Record<string, string>
  authors?: string[]
  editors?: string[]
  student_reviewers?: string[]
  reviewers?: string[]
  review_history?: ReviewRecord[]
  reviewer_qualifications?: Record<string, ProfileCredentials>
  last_medical_review?: string
}

export type ReviewKind = 'student' | 'professional'

export interface ReviewRecord {
  reviewer: string
  kind: ReviewKind
  revision: string
  reviewed_at: string
  recorded_by: string
  source_commit?: string
  qualifications?: ProfileCredentials
}

export function articleReviewHistory(value: unknown): ReviewRecord[] {
  if (!Array.isArray(value)) return [];
  return value.filter((record): record is ReviewRecord =>
    record && typeof record.reviewer === 'string' && editorialUserId.test(record.reviewer)
    && ['student', 'professional'].includes(record.kind)
    && typeof record.revision === 'string' && /^[a-f0-9]{64}$/.test(record.revision)
    && typeof record.reviewed_at === 'string' && !Number.isNaN(Date.parse(record.reviewed_at))
    && typeof record.recorded_by === 'string' && editorialUserId.test(record.recorded_by));
}

export function latestArticleReview(value: unknown) {
  return articleReviewHistory(value).reduce<ReviewRecord | undefined>((latest, record) =>
    !latest || Date.parse(record.reviewed_at) >= Date.parse(latest.reviewed_at) ? record : latest, undefined);
}

export function contributorIds(value: unknown): string[] {
  const names = Array.isArray(value)
    ? value.filter((name): name is string => typeof name === 'string' && Boolean(name.trim()))
    : typeof value === 'string' && value.trim() ? value.split(',').map(name => name.trim()).filter(Boolean) : []
  return [...new Set(names.map(name => name.trim()).filter(id => editorialUserId.test(id)))]
}

export interface EditorialArticle {
  path: string
  data: ArticleData
  /** Derived from explicitly linked topics in recognized educational hubs. */
  collectionPaths?: string[][]
}

export interface EditorialCollection {
  path: string[]
  type: string[]
}

export interface EditorialCollectionMembership {
  collection: EditorialCollection
  hubPath: string
  targets: string[]
}

export interface EditorialBatch {
  articles: EditorialArticle[]
  hubs: { path: string; body: string }[]
  collections?: EditorialCollectionMembership[]
  nextCursor: { tree: string; offset: number } | null
  // Snapshot provenance. Each article's page is aligned with the articles array.
  index?: { shards: string[]; pages: number[] }
}

export const EDITORIAL_BATCH_SIZE = 20
export const EDITORIAL_DISPLAY_SIZE = ARTICLE_PAGE_SIZE
export const editorialSlug = (path: string) => path.split('/').pop()!.replace(/\.md$/, '')
export const editorialConcept = (data: ArticleData) => String(data.snomed_id ?? data.id ?? '')

/** Apply classifications across all loaded, authorized drafts, regardless of batch order. */
export function applyEditorialCollections(articles: EditorialArticle[], memberships: EditorialCollectionMembership[]): EditorialArticle[] {
  const accessible = new Set(articles.map(article => article.path))
  const visibleCollections = memberships.filter(membership => accessible.has(membership.hubPath))
    .map(membership => ({ ...membership, targets: new Set(membership.targets) }))
  return articles.map(article => {
    const keys = [editorialConcept(article.data), editorialSlug(article.path)].filter(Boolean)
    const collectionPaths = visibleCollections.filter(({ collection, hubPath, targets }) =>
      article.path === hubPath || (typeof article.data.type === 'string' && collection.type.includes(article.data.type.toLowerCase().trim()) && keys.some(id => targets.has(id))),
    ).map(({ collection }) => collection.path)
    return collectionPaths.length ? { ...article, collectionPaths } : article
  })
}

export function isArticleAssignedTo(article: EditorialArticle, userId: string, roles = { isAuthor: true, isEditor: true, isReviewer: true, isStudentReviewer: true }) {
  if (!userId) return false
  const { active_author, assigned_editor, assigned_reviewers, assigned_student_reviewers } = article.data
  return ((roles.isAuthor || roles.isEditor) && contributorIds(active_author).includes(userId))
    || (roles.isEditor && contributorIds(assigned_editor).includes(userId))
    || (roles.isReviewer && contributorIds(assigned_reviewers).includes(userId))
    || (roles.isStudentReviewer && contributorIds(assigned_student_reviewers).includes(userId))
}
