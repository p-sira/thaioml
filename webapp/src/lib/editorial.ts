import { ARTICLE_PAGE_SIZE } from './article-pagination'

export const ARTICLE_STATUSES = [
  ['pitch', 'Pitch'],
  ['accepted', 'Accepted'],
  ['drafting', 'Drafting'],
  ['in_review', 'In Review'],
  ['approved', 'Approved'],
  ['published', 'Published'],
] as const

export interface ArticleData {
  title?: string
  snomed_id?: string
  id?: string | number
  type?: string
  specialty?: string[]
  tags?: string[]
  parents?: string[]
  editorial_division?: string | string[]
  editorial_section?: string | string[]
  review_status?: string
  abstract?: string
  assigned_editor?: string
  assigned_reviewers?: string | string[]
  assigned_student_reviewers?: string | string[]
  active_author?: string
  authors?: string[]
  editors?: string[]
  student_reviewers?: string[]
  reviewers?: string[]
  review_history?: ReviewRecord[]
  last_medical_review?: string
}

export type ReviewKind = 'student' | 'professional'

export interface ReviewRecord {
  reviewer: string
  kind: ReviewKind
  revision: string
  reviewed_at: string
  recorded_by: string
}

export function usernames(value: unknown): string[] {
  const names = Array.isArray(value)
    ? value.filter((name): name is string => typeof name === 'string' && Boolean(name.trim()))
    : typeof value === 'string' && value.trim() ? value.split(',').map(name => name.trim()).filter(Boolean) : []
  return [...new Set(names.map(name => name.trim().toLowerCase()))]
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

export function isArticleAssignedTo(article: EditorialArticle, username: string, roles = { isAuthor: true, isEditor: true, isReviewer: true, isStudentReviewer: true }) {
  if (!username) return false
  username = username.toLowerCase()
  const { active_author, assigned_editor, assigned_reviewers, assigned_student_reviewers } = article.data
  return ((roles.isAuthor || roles.isEditor) && usernames(active_author).includes(username))
    || (roles.isEditor && usernames(assigned_editor).includes(username))
    || (roles.isReviewer && usernames(assigned_reviewers).includes(username))
    || (roles.isStudentReviewer && usernames(assigned_student_reviewers).includes(username))
}
