import assert from 'node:assert/strict';
import test from 'node:test';
import { isCacheableAppAsset } from '../public/pwa-policy.js';

const origin = 'https://reseguir.example';

test('permite cachear únicamente shell y recursos estáticos de la misma app', () => {
  assert.equal(isCacheableAppAsset(`${origin}/`, origin), true);
  assert.equal(isCacheableAppAsset(`${origin}/index.html`, origin), true);
  assert.equal(isCacheableAppAsset(`${origin}/assets/app-a1b2.js`, origin), true);
  assert.equal(isCacheableAppAsset(`${origin}/icons/app.svg`, origin), true);
  assert.equal(isCacheableAppAsset(`${origin}/manifest.webmanifest`, origin), true);
});

test('no cachea invitaciones, APIs, WebSocket, tiles ni URLs con query', () => {
  assert.equal(isCacheableAppAsset(`${origin}/i/invitation-secret`, origin), false);
  assert.equal(isCacheableAppAsset(`${origin}/auth/login`, origin), false);
  assert.equal(isCacheableAppAsset(`${origin}/tracked`, origin), false);
  assert.equal(isCacheableAppAsset(`${origin}/locations/native`, origin), false);
  assert.equal(isCacheableAppAsset(`${origin}/ws`, origin), false);
  assert.equal(isCacheableAppAsset('https://tile.openstreetmap.org/1/2/3.png', origin), false);
  assert.equal(isCacheableAppAsset(`${origin}/assets/app.js?token=secret`, origin), false);
});

test('rechaza URLs malformadas y recursos de otro origin', () => {
  assert.equal(isCacheableAppAsset('not a URL', origin), false);
  assert.equal(isCacheableAppAsset('https://other.example/assets/app.js', origin), false);
});
