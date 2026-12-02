import { KeychainAccess, SecureStorage } from '@aparajita/capacitor-secure-storage';
import type { SecureTokenStore } from './invitation-flow';

const DEVICE_TOKEN_KEY = 'tracked-device-token';
const REVOCATION_PENDING_KEY = 'tracked-revocation-pending';
const TRACKING_ENABLED_KEY = 'tracked-location-enabled';

export class SecureDeviceTokenStore implements SecureTokenStore {
  async save(deviceToken: string): Promise<void> {
    await SecureStorage.set(
      DEVICE_TOKEN_KEY,
      deviceToken,
      false,
      false,
      KeychainAccess.afterFirstUnlockThisDeviceOnly,
    );
  }

  async get(): Promise<string | null> {
    const value = await SecureStorage.get(DEVICE_TOKEN_KEY, false, false);
    return typeof value === 'string' ? value : null;
  }

  async remove(): Promise<void> {
    await SecureStorage.remove(DEVICE_TOKEN_KEY, false);
    await SecureStorage.remove(REVOCATION_PENDING_KEY, false);
    await SecureStorage.remove(TRACKING_ENABLED_KEY, false);
  }

  async isRevocationPending(): Promise<boolean> {
    return await SecureStorage.get(REVOCATION_PENDING_KEY, false, false) === true;
  }

  async setRevocationPending(pending: boolean): Promise<void> {
    if (pending) {
      await SecureStorage.set(
        REVOCATION_PENDING_KEY,
        true,
        false,
        false,
        KeychainAccess.afterFirstUnlockThisDeviceOnly,
      );
    } else {
      await SecureStorage.remove(REVOCATION_PENDING_KEY, false);
    }
  }

  async isTrackingEnabled(): Promise<boolean> {
    return await SecureStorage.get(TRACKING_ENABLED_KEY, false, false) === true;
  }

  async setTrackingEnabled(enabled: boolean): Promise<void> {
    if (enabled) {
      await SecureStorage.set(
        TRACKING_ENABLED_KEY,
        true,
        false,
        false,
        KeychainAccess.afterFirstUnlockThisDeviceOnly,
      );
    } else {
      await SecureStorage.remove(TRACKING_ENABLED_KEY, false);
    }
  }
}
