import assert from 'node:assert/strict';
import test from 'node:test';
import { parseInvitationDeepLink } from './deep-link';

test('extracts only a safe token from reseguir://i/:token', () => {
  assert.equal(parseInvitationDeepLink('reseguir://i/abc123'), 'abc123');
  assert.equal(parseInvitationDeepLink('reseguir://i/a_b-9'), 'a_b-9');
});

test('rejects other schemes, hosts, empty tokens and extra path segments', () => {
  assert.equal(parseInvitationDeepLink('https://reseguir.example/i/abc123'), null);
  assert.equal(parseInvitationDeepLink('https://other.example/i/abc123'), null);
  assert.equal(parseInvitationDeepLink('reseguir://other/abc123'), null);
  assert.equal(parseInvitationDeepLink('reseguir://i/'), null);
  assert.equal(parseInvitationDeepLink('reseguir://i/abc/extra'), null);
  assert.equal(parseInvitationDeepLink('reseguir://i/%2F'), null);
  assert.equal(parseInvitationDeepLink('reseguir://i/abc?next=other'), null);
  assert.equal(parseInvitationDeepLink('not a URL'), null);
});
