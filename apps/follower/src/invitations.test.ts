import assert from 'node:assert/strict';
import test from 'node:test';
import { invitationTokenFromPath } from './invitations';

test('extracts a single invitation token from /i/:token', () => {
  assert.equal(invitationTokenFromPath('/i/abc123'), 'abc123');
});

test('rejects empty, extra-segment, encoded-slash and non-invitation paths', () => {
  assert.equal(invitationTokenFromPath('/i/'), null);
  assert.equal(invitationTokenFromPath('/i/abc/extra'), null);
  assert.equal(invitationTokenFromPath('/i/abc%2Fdef'), null);
  assert.equal(invitationTokenFromPath('/tracked'), null);
});

test('rejects query-like or unsafe token characters', () => {
  assert.equal(invitationTokenFromPath('/i/abc?x=1'), null);
  assert.equal(invitationTokenFromPath('/i/abc%20def'), null);
});
