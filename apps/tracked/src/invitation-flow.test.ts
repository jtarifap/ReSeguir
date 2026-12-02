import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AcceptInvitationRes, InvitationInfo,
} from '@ubicacion/shared';
import { InvitationFlow } from './invitation-flow';

const invitation: InvitationInfo = { ownerName: 'Jorge', label: 'Familia' };
const accepted: AcceptInvitationRes = {
  deviceToken: 'device-secret-from-server',
  intervalSeconds: 60,
  ownerName: 'Jorge',
};

function makeFlow(options?: {
  infoError?: Error;
  acceptError?: Error;
  storeError?: Error;
}) {
  const calls: Array<{ kind: string; args: unknown[] }> = [];
  let storedToken: string | null = null;
  const api = {
    async getInvitation(token: string) {
      calls.push({ kind: 'get', args: [token] });
      if (options?.infoError) throw options.infoError;
      return invitation;
    },
    async acceptInvitation(token: string, displayName: string) {
      calls.push({ kind: 'accept', args: [token, displayName] });
      if (options?.acceptError) throw options.acceptError;
      return accepted;
    },
  };
  const store = {
    async save(token: string) {
      calls.push({ kind: 'save', args: [token] });
      if (options?.storeError) throw options.storeError;
      storedToken = token;
    },
    async get() { return storedToken; },
    async remove() { storedToken = null; },
  };
  return { flow: new InvitationFlow(api, store), calls, store };
}

test('load obtains the invitation owner and label before acceptance', async () => {
  const { flow, calls } = makeFlow();
  const result = await flow.load('invite-token');
  assert.deepEqual(result, invitation);
  assert.deepEqual(calls, [{ kind: 'get', args: ['invite-token'] }]);
  assert.equal(flow.state.status, 'ready');
});

test('requires explicit consent and a non-empty display name before accepting', async () => {
  const { flow, calls } = makeFlow();
  await flow.load('invite-token');
  await assert.rejects(flow.accept('Ana', false), /consent_required/);
  await assert.rejects(flow.accept('   ', true), /invalid_display_name/);
  assert.equal(calls.some((call) => call.kind === 'accept'), false);
  assert.equal(calls.some((call) => call.kind === 'save'), false);
});

test('accepts once and stores the returned device token securely', async () => {
  const { flow, calls, store } = makeFlow();
  await flow.load('invite-token');
  await flow.accept('  Ana  ', true);
  assert.deepEqual(calls, [
    { kind: 'get', args: ['invite-token'] },
    { kind: 'accept', args: ['invite-token', 'Ana'] },
    { kind: 'save', args: ['device-secret-from-server'] },
  ]);
  assert.equal(await store.get(), 'device-secret-from-server');
  assert.equal(flow.state.status, 'accepted');
});

test('expired invitation never stores a device token', async () => {
  const { flow, calls, store } = makeFlow({ infoError: new Error('invalid_or_expired') });
  await assert.rejects(flow.load('expired-token'), /invalid_or_expired/);
  assert.equal(flow.state.status, 'error');
  assert.equal(calls.some((call) => call.kind === 'accept'), false);
  assert.equal(await store.get(), null);
});

test('reports secure-storage failure without making a second acceptance request', async () => {
  const { flow, calls } = makeFlow({ storeError: new Error('secure storage unavailable') });
  await flow.load('invite-token');
  await assert.rejects(flow.accept('Ana', true), /secure storage unavailable/);
  assert.equal(calls.filter((call) => call.kind === 'accept').length, 1);
  assert.equal(flow.state.status, 'error');
});
