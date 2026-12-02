import { DEMO_PEOPLE, nextPoint, type DemoCenter } from './demo-lib';

const API_URL = process.env.DEMO_API_URL ?? `http://localhost:${process.env.PORT ?? 3000}`;
const INTERVAL_MS = Number(process.env.DEMO_INTERVAL_MS ?? 6000);

interface State extends DemoCenter { battery: number }

const state = new Map<string, State>(
  DEMO_PEOPLE.map((p) => [p.id, { ...p.center, battery: p.battery }]),
);

let running = false;

async function tick() {
  if (running) return;
  running = true;
  for (const person of DEMO_PEOPLE) {
    const current = state.get(person.id)!;
    const next = nextPoint(person.center, current);
    current.lat = next.lat;
    current.lng = next.lng;
    current.battery = current.battery <= 5 ? 100 : current.battery - 1;

    const body = {
      points: [{
        lat: next.lat,
        lng: next.lng,
        accuracy: person.accuracy,
        battery: current.battery,
        recordedAt: new Date().toISOString(),
      }],
    };

    try {
      const res = await fetch(`${API_URL}/locations`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${person.deviceToken}`,
        },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        console.log(`[demo] ${person.displayName} -> ${next.lat}, ${next.lng}`);
      } else {
        console.warn(`[demo] ${person.displayName}: ${res.status} ${await res.text()}`);
      }
    } catch (err) {
      console.warn(`[demo] ${person.displayName}: ${(err as Error).message}`);
    }
  }
  running = false;
}

console.log(`[demo] Simulador cada ${INTERVAL_MS} ms contra ${API_URL}`);
void tick();
setInterval(() => { void tick(); }, INTERVAL_MS);
