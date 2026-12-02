import assert from 'node:assert/strict';
import test from 'node:test';
import { validateDisplayName, validateInvitationLabel } from './invitation-validation';

test('accepts a non-empty invitation label up to 80 characters', () => {
  assert.equal(validateInvitationLabel('Familia'), true);
  assert.equal(validateInvitationLabel(`a${'b'.repeat(79)}`), true);
});

test('rejects empty, whitespace-only and overlong invitation labels', () => {
  assert.equal(validateInvitationLabel(''), false);
  assert.equal(validateInvitationLabel('   '), false);
  assert.equal(validateInvitationLabel('x'.repeat(81)), false);
  assert.equal(validateInvitationLabel(12), false);
});

test('accepts a non-empty display name up to 80 characters', () => {
  assert.equal(validateDisplayName('Ana'), true);
  assert.equal(validateDisplayName(`a${'b'.repeat(79)}`), true);
});

test('rejects empty, whitespace-only and overlong display names', () => {
  assert.equal(validateDisplayName(''), false);
  assert.equal(validateDisplayName('   '), false);
  assert.equal(validateDisplayName('x'.repeat(81)), false);
  assert.equal(validateDisplayName(null), false);
});
