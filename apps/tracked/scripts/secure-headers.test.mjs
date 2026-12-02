import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const packageRoot = resolve(process.cwd(), '../../node_modules/@capgo/background-geolocation');
const sourceFile = join(
  packageRoot,
  'android/src/main/java/com/capgo/capacitor_background_geolocation/HeaderAesGcmCodec.java',
);

test('Android header codec encrypts bearer data and rejects ciphertext tampering', () => {
  assert.ok(readFileSync(sourceFile, 'utf8').includes('class HeaderAesGcmCodec'));
  const javaHome = process.env.JAVA_HOME;
  assert.ok(javaHome, 'JAVA_HOME must point to a JDK to verify the Android header codec');
  const executable = process.platform === 'win32' ? '.exe' : '';
  const javac = join(javaHome, 'bin', `javac${executable}`);
  const java = join(javaHome, 'bin', `java${executable}`);
  const temp = mkdtempSync(join(tmpdir(), 'resegiur-header-codec-'));

  const harness = String.raw`package com.capgo.capacitor_background_geolocation;
import java.security.GeneralSecurityException;
import java.util.Base64;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

public final class HeaderAesGcmCodecTest {
  public static void main(String[] args) throws Exception {
    HeaderAesGcmCodec.Base64Codec base64 = new HeaderAesGcmCodec.Base64Codec() {
      public String encode(byte[] value) { return Base64.getEncoder().encodeToString(value); }
      public byte[] decode(String value) { return Base64.getDecoder().decode(value); }
    };
    SecretKey key = new SecretKeySpec(new byte[32], "AES");
    String plaintext = "{\"Authorization\":\"Bearer private-device-token\"}";
    String encrypted = HeaderAesGcmCodec.encrypt(plaintext, key, base64);
    if (!HeaderAesGcmCodec.shouldMigrateLegacy(plaintext, false)) {
      throw new AssertionError("legacy plaintext was not selected for first-run migration");
    }
    if (HeaderAesGcmCodec.shouldMigrateLegacy(plaintext, true)) {
      throw new AssertionError("plaintext was accepted after the Keystore key already existed");
    }
    if (HeaderAesGcmCodec.shouldMigrateLegacy(encrypted, false)) {
      throw new AssertionError("encrypted data was incorrectly treated as legacy plaintext");
    }
    if (encrypted.contains(plaintext) || encrypted.contains("private-device-token")) {
      throw new AssertionError("plaintext appeared in encrypted header value");
    }
    if (!plaintext.equals(HeaderAesGcmCodec.decrypt(encrypted, key, base64))) {
      throw new AssertionError("AES-GCM round trip did not preserve the header");
    }
    String second = HeaderAesGcmCodec.encrypt(plaintext, key, base64);
    if (encrypted.equals(second)) throw new AssertionError("encryption reused a deterministic IV");

    byte[] payload = base64.decode(encrypted.substring(HeaderAesGcmCodec.PREFIX.length()));
    payload[payload.length - 1] ^= 1;
    String tampered = HeaderAesGcmCodec.PREFIX + base64.encode(payload);
    try {
      HeaderAesGcmCodec.decrypt(tampered, key, base64);
      throw new AssertionError("tampered ciphertext was accepted");
    } catch (GeneralSecurityException expected) {
      // AES-GCM authentication must fail on modified ciphertext.
    }
  }
}
`;

  const harnessFile = join(temp, 'HeaderAesGcmCodecTest.java');
  writeFileSync(harnessFile, harness);
  try {
    execFileSync(javac, ['-d', temp, sourceFile, harnessFile], { stdio: 'pipe' });
    execFileSync(java, ['-cp', temp, 'com.capgo.capacitor_background_geolocation.HeaderAesGcmCodecTest'], {
      stdio: 'pipe',
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
