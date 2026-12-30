import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const editorPath = path.resolve(root, 'src/pages/ArticleEditorPage.tsx');
const authContextPath = path.resolve(root, 'src/lib/auth/AuthContext.tsx');
const authServicePath = path.resolve(root, 'src/lib/auth/authService.ts');
const draftStoragePath = path.resolve(root, 'src/utils/editorDraftStorage.ts');

const editorSource = fs.readFileSync(editorPath, 'utf8');
const authContextSource = fs.readFileSync(authContextPath, 'utf8');
const authServiceSource = fs.readFileSync(authServicePath, 'utf8');
const draftStorageSource = fs.readFileSync(draftStoragePath, 'utf8');

function loadTsModule(tsSource) {
  const transpiled = ts.transpileModule(tsSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('exports', 'module', transpiled);
  fn(mod.exports, mod);
  return mod.exports;
}

const draftStorage = loadTsModule(draftStorageSource);

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return Array.from(map.keys())[i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    }
  };
}

// Extract and load pure resolveAuthStateOnEvent from authService.ts
const fnStart = authServiceSource.indexOf('export function resolveAuthStateOnEvent');
const fnEnd = authServiceSource.indexOf('\nexport const authService');
const resolveFnSource = authServiceSource.slice(fnStart, fnEnd);
const { resolveAuthStateOnEvent } = loadTsModule(resolveFnSource);

const adminUser = {
  id: 'user-admin-1',
  name: 'Admin User',
  email: 'admin@example.com',
  role: 'ADMIN',
  status: 'ACTIVE'
};

test('1. Transient profile lookup failure preserves existing privileged session on TOKEN_REFRESHED', () => {
  const result = resolveAuthStateOnEvent(adminUser, 'TOKEN_REFRESHED', {
    user: null,
    status: 'TRANSIENT_LOOKUP_FAILURE',
    sessionUserId: 'user-admin-1'
  });
  assert.deepEqual(result, adminUser);
});

test('2. Confirmed role downgrade in database removes privileged access immediately', () => {
  const downgraded = { ...adminUser, role: 'STUDENT' };
  const result = resolveAuthStateOnEvent(adminUser, 'TOKEN_REFRESHED', {
    user: downgraded,
    status: 'VERIFIED_PROFILE',
    sessionUserId: 'user-admin-1'
  });
  assert.equal(result.role, 'STUDENT');
});

test('3. INACTIVE account loses access immediately', () => {
  const result = resolveAuthStateOnEvent(adminUser, 'TOKEN_REFRESHED', {
    user: null,
    status: 'INACTIVE_ACCOUNT',
    sessionUserId: 'user-admin-1'
  });
  assert.equal(result, null);
});

test('4. Invalid or unauthenticated session clears currentUser immediately', () => {
  const result = resolveAuthStateOnEvent(adminUser, 'TOKEN_REFRESHED', {
    user: null,
    status: 'UNAUTHENTICATED'
  });
  assert.equal(result, null);
});

test('5. User A draft cannot be restored by User B (including tampered ownerId)', () => {
  const storage = createMemoryStorage();
  draftStorage.saveArticleDraftToStorage(storage, 'user-a', 'new', {
    title: 'User A Secret Draft',
    slug: 'user-a-secret',
    isSlugManuallyEdited: false,
    category: 'Tutorial',
    selectedAuthorId: 'user-a',
    authorName: 'User A',
    authorRole: 'Admin',
    authorAvatar: '',
    coverImageUrl: '',
    aspectRatio: 'default',
    excerpt: 'Secret excerpt',
    content: 'Secret body',
    tags: ['UiPath'],
    isFeatured: false
  });

  // User B cannot see User A's draft
  assert.equal(draftStorage.restoreArticleDraftFromStorage(storage, 'user-b', 'new'), null);

  // Even if stored under User B's key with User A's ownerId, restore rejects it
  const userBKey = draftStorage.getArticleDraftStorageKey('user-b', 'new');
  storage.setItem(userBKey, JSON.stringify({ ownerId: 'user-a', title: 'Tampered' }));
  assert.equal(draftStorage.restoreArticleDraftFromStorage(storage, 'user-b', 'new'), null);

  // User A restores their own draft intact
  const restoredA = draftStorage.restoreArticleDraftFromStorage(storage, 'user-a', 'new');
  assert.equal(restoredA.title, 'User A Secret Draft');
  assert.equal(restoredA.ownerId, 'user-a');
});

test('6. Logout clears current user draft keys without deleting another user drafts', () => {
  const storage = createMemoryStorage();
  draftStorage.saveArticleDraftToStorage(storage, 'user-a', 'new', {
    title: 'Draft A1',
    slug: 'a1',
    isSlugManuallyEdited: false,
    category: 'Tutorial',
    selectedAuthorId: 'user-a',
    authorName: 'A',
    authorRole: 'Admin',
    authorAvatar: '',
    coverImageUrl: '',
    aspectRatio: 'default',
    excerpt: 'A1',
    content: 'Body A1',
    tags: [],
    isFeatured: false
  });
  draftStorage.saveArticleDraftToStorage(storage, 'user-b', 'new', {
    title: 'Draft B1',
    slug: 'b1',
    isSlugManuallyEdited: false,
    category: 'Tutorial',
    selectedAuthorId: 'user-b',
    authorName: 'B',
    authorRole: 'Core',
    authorAvatar: '',
    coverImageUrl: '',
    aspectRatio: 'default',
    excerpt: 'B1',
    content: 'Body B1',
    tags: [],
    isFeatured: false
  });

  draftStorage.clearUserArticleDraftsFromStorage(storage, 'user-a');
  assert.equal(draftStorage.restoreArticleDraftFromStorage(storage, 'user-a', 'new'), null);
  assert.equal(draftStorage.restoreArticleDraftFromStorage(storage, 'user-b', 'new')?.title, 'Draft B1');
});

test('7. Dirty-state protection, sticky header z-index, and logout cleanup wiring are intact', () => {
  assert.match(editorSource, /initializedKeyRef\.current === editorSessionKey \|\| isDirtyRef\.current/);
  assert.match(editorSource, /restoreArticleDraftFromStorage\(window\.sessionStorage, currentUserId, articleId\)/);
  assert.match(editorSource, /clearArticleDraftFromStorage\(window\.sessionStorage, currentUserId, articleId\)/);
  assert.match(editorSource, /className="article-editor-header"[\s\S]*?zIndex:\s*45/);
  assert.match(authContextSource, /clearUserArticleDraftsFromStorage\(window\.sessionStorage, currentUser\.id\)/);
  assert.match(authContextSource, /resolveAuthStateOnEvent\(prev, event, resolution\)/);
});
