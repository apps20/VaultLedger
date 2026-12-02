/**
 * Payload-First Security TDD Spec & Verification Matrix for VaultLedger Firestore Rules.
 * Validates the "Dirty Dozen" adversarial payloads against the expected rule invariants.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; emailVerified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_PAYLOADS: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Cross-User Vault Read/Write',
    collectionPath: '/users/userA',
    operation: 'get',
    auth: { uid: 'userB', emailVerified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isOwner(userId)',
  },
  {
    id: 2,
    name: 'Unverified Email Bypass',
    collectionPath: '/users/userA/entries/entry1',
    operation: 'create',
    auth: { uid: 'userA', emailVerified: false },
    payload: {
      ownerId: 'userA',
      ciphertext: 'AAAAAAAAAAAAAAAA',
      iv: 'BBBBBBBBBBBB',
      keyVersion: 1,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerifiedUser()',
  },
  {
    id: 3,
    name: 'UID Spoofing on Vault Create',
    collectionPath: '/users/userA',
    operation: 'create',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      uid: 'userB',
      email: 'attacker@example.com',
      displayName: 'Attacker',
      salt: 'AAAAAAAAAAAAAAAA',
      wrappedKey: 'BBBBBBBBBBBBBBBB',
      wrapIv: 'CCCCCCCCCCCC',
      keyCheck: 'DDDDDDDDDDDDDDDD',
      keyCheckIv: 'EEEEEEEEEEEE',
      currency: 'USD',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidUserVault(incoming(), userId)',
  },
  {
    id: 4,
    name: 'Shadow/Ghost Field Injection',
    collectionPath: '/users/userA/entries/entry1',
    operation: 'create',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      ownerId: 'userA',
      ciphertext: 'AAAAAAAAAAAAAAAA',
      iv: 'BBBBBBBBBBBB',
      keyVersion: 1,
      isAdmin: true,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: "data.keys().hasOnly(['ownerId', 'ciphertext', 'iv', 'keyVersion', 'createdAt', 'updatedAt'])",
  },
  {
    id: 5,
    name: 'Client Timestamp Forgery',
    collectionPath: '/users/userA/entries/entry1',
    operation: 'create',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      ownerId: 'userA',
      ciphertext: 'AAAAAAAAAAAAAAAA',
      iv: 'BBBBBBBBBBBB',
      keyVersion: 1,
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 6,
    name: 'Immutable ownerId Tampering',
    collectionPath: '/users/userA/entries/entry1',
    operation: 'update',
    auth: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userB' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().ownerId == existing().ownerId && affectedKeys().hasOnly(...)',
  },
  {
    id: 7,
    name: 'Immutable createdAt Tampering',
    collectionPath: '/users/userA',
    operation: 'update',
    auth: { uid: 'userA', emailVerified: true },
    payload: { createdAt: 'request.time' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().createdAt == existing().createdAt',
  },
  {
    id: 8,
    name: 'Orphaned Entry Creation (No Parent Vault)',
    collectionPath: '/users/userA/entries/entry1',
    operation: 'create',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      ownerId: 'userA',
      ciphertext: 'AAAAAAAAAAAAAAAA',
      iv: 'BBBBBBBBBBBB',
      keyVersion: 1,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'exists(/databases/$(database)/documents/users/$(userId))',
  },
  {
    id: 9,
    name: 'ID Poisoning & Payload Size Exhaustion',
    collectionPath: `/users/userA/entries/${'x'.repeat(200)}`,
    operation: 'create',
    auth: { uid: 'userA', emailVerified: true },
    payload: {
      ownerId: 'userA',
      ciphertext: 'A'.repeat(20000),
      iv: 'BBBBBBBBBBBB',
      keyVersion: 1,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidId(entryId) && data.ciphertext.size() <= 8192',
  },
  {
    id: 10,
    name: 'Share Collection Scraping (Unfiltered List)',
    collectionPath: '/sharedEntries',
    operation: 'list',
    auth: { uid: 'userB', emailVerified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isSignedIn() && resource.data.ownerId == request.auth.uid',
  },
  {
    id: 11,
    name: 'Forged Share Referencing Another User Entry',
    collectionPath: '/sharedEntries/share1',
    operation: 'create',
    auth: { uid: 'userB', emailVerified: true },
    payload: {
      ownerId: 'userB',
      entryId: 'userA_entry1',
      ciphertext: 'AAAAAAAAAAAAAAAA',
      iv: 'BBBBBBBBBBBB',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'exists(/databases/$(database)/documents/users/$(request.auth.uid)/entries/$(incoming().entryId))',
  },
  {
    id: 12,
    name: 'Unauthorized Share Revocation or Mutation',
    collectionPath: '/sharedEntries/share1',
    operation: 'delete',
    auth: { uid: 'userB', emailVerified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'existing().ownerId == request.auth.uid',
  },
];
