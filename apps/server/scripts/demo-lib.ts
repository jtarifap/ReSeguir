import { createHash } from 'node:crypto';

export interface DemoCenter { lat: number; lng: number }

export interface DemoPerson {
  id: string;
  displayName: string;
  deviceToken: string;
  center: DemoCenter;
  accuracy: number;
  battery: number;
}

// IDs y tokens fijos: el seed es idempotente y solo toca estas filas.
export const DEMO_PEOPLE: DemoPerson[] = [
  {
    id: 'd0000000-0000-4000-8000-000000000001',
    displayName: 'Demo Barcelona',
    deviceToken: 'demo-barcelona-device-token',
    center: { lat: 41.3874, lng: 2.1686 },
    accuracy: 12,
    battery: 87,
  },
  {
    id: 'd0000000-0000-4000-8000-000000000002',
    displayName: 'Demo Tordera',
    deviceToken: 'demo-tordera-device-token',
    center: { lat: 41.7006, lng: 2.7175 },
    accuracy: 18,
    battery: 64,
  },
];

export const DEMO_MAX_OFFSET_DEG = 0.01;

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

// Paseo aleatorio de pocos metros, acotado a ~1 km del centro de la ciudad.
export function nextPoint(center: DemoCenter, current?: DemoCenter): DemoCenter {
  const base = current ?? center;
  const maxDelta = 0.00045;
  let lat = base.lat + (Math.random() * 2 - 1) * maxDelta;
  let lng = base.lng + (Math.random() * 2 - 1) * maxDelta;
  if (Math.abs(lat - center.lat) > DEMO_MAX_OFFSET_DEG) {
    lat = center.lat + Math.sign(lat - center.lat) * DEMO_MAX_OFFSET_DEG;
  }
  if (Math.abs(lng - center.lng) > DEMO_MAX_OFFSET_DEG) {
    lng = center.lng + Math.sign(lng - center.lng) * DEMO_MAX_OFFSET_DEG;
  }
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}
