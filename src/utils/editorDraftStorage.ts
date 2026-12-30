export const ARTICLE_DRAFT_PREFIX = 'ace_article_editor_draft_';

export interface StoredArticleDraft {
  ownerId: string;
  title: string;
  slug: string;
  isSlugManuallyEdited: boolean;
  category: string;
  selectedAuthorId: string;
  authorName: string;
  authorRole: string;
  authorAvatar: string;
  coverImageUrl: string;
  aspectRatio: string;
  excerpt: string;
  content: string;
  tags: string[];
  isFeatured: boolean;
}

export interface StorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function getArticleDraftStorageKey(userId: string, articleId?: string | null): string {
  const safeUserId = (userId || '').trim() || 'anonymous';
  const safeArticleId = (articleId || '').trim() || 'new';
  return `${ARTICLE_DRAFT_PREFIX}${safeUserId}_${safeArticleId}`;
}

export function saveArticleDraftToStorage(
  storage: StorageLike | null | undefined,
  userId: string,
  articleId: string | null | undefined,
  draft: Omit<StoredArticleDraft, 'ownerId'>
): void {
  if (!storage || !userId) return;
  try {
    const key = getArticleDraftStorageKey(userId, articleId);
    storage.setItem(key, JSON.stringify({ ...draft, ownerId: userId }));
  } catch {
    // Ignore storage quota/access errors
  }
}

export function restoreArticleDraftFromStorage(
  storage: StorageLike | null | undefined,
  userId: string,
  articleId: string | null | undefined
): StoredArticleDraft | null {
  if (!storage || !userId) return null;
  try {
    const key = getArticleDraftStorageKey(userId, articleId);
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredArticleDraft>;
    if (!parsed || typeof parsed !== 'object' || parsed.ownerId !== userId) {
      return null;
    }
    return parsed as StoredArticleDraft;
  } catch {
    return null;
  }
}

export function clearArticleDraftFromStorage(
  storage: StorageLike | null | undefined,
  userId: string,
  articleId: string | null | undefined
): void {
  if (!storage || !userId) return;
  try {
    storage.removeItem(getArticleDraftStorageKey(userId, articleId));
  } catch {
    // Ignore storage errors
  }
}

export function clearUserArticleDraftsFromStorage(
  storage: StorageLike | null | undefined,
  userId: string
): void {
  if (!storage || !userId) return;
  try {
    const userPrefix = `${ARTICLE_DRAFT_PREFIX}${userId}_`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(userPrefix)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      storage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}
