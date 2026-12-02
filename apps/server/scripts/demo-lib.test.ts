import assert from 'node:assert/strict';
import test from 'node:test';
import { DEMO_MAX_OFFSET_DEG, DEMO_PEOPLE, nextPoint, sha256 } from './demo-lib';

test('hay dos personas de demo con IDs y tokens únicos', () => {
  assert.equal(DEMO_PEOPLE.length, 2);
  assert.equal(new Set(DEMO_PEOPLE.map((p) => p.id)).size, 2);
  assert.equal(new Set(DEMO_PEOPLE.map((p) => p.deviceToken)).size, 2);
  assert.deepEqual(DEMO_PEOPLE.map((p) => p.displayName), ['Demo Barcelona', 'Demo Tordera']);
});

test('cada persona parte de su ciudad', () => {
  const [barcelona, tordera] = DEMO_PEOPLE;
  assert.ok(Math.abs(barcelona.center.lat - 41.3874) < 0.001);
  assert.ok(Math.abs(barcelona.center.lng - 2.1686) < 0.001);
  assert.ok(Math.abs(tordera.center.lat - 41.7006) < 0.001);
  assert.ok(Math.abs(tordera.center.lng - 2.7175) < 0.001);
});

test('el paseo aleatorio se queda a menos de 0.01 grados del centro', () => {
  // nextPoint rounds to 6 decimal places; allow that rounding at the boundary.
  const maxOffsetWithRounding = DEMO_MAX_OFFSET_DEG + 0.0000005 + 1e-12;
  for (const person of DEMO_PEOPLE) {
    let current = { ...person.center };
    for (let i = 0; i < 500; i++) {
      current = nextPoint(person.center, current);
      assert.ok(Math.abs(current.lat - person.center.lat) <= maxOffsetWithRounding);
      assert.ok(Math.abs(current.lng - person.center.lng) <= maxOffsetWithRounding);
    }
  }
});

test('sha256 es determinista y devuelve 64 caracteres hex', () => {
  const a = sha256('demo');
  assert.equal(a, sha256('demo'));
  assert.match(a, /^[0-9a-f]{64}$/);
});
