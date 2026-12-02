import { pool } from '../src/db';
import { DEMO_PEOPLE, sha256 } from './demo-lib';

if (process.env.NODE_ENV === 'production') {
  console.error('[demo] NODE_ENV=production: el seed de demo no se ejecuta.');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('[demo] Falta DATABASE_URL.');
  process.exit(1);
}

const ownerEmail = process.env.DEMO_OWNER_EMAIL?.trim();

async function main() {
  const client = await pool.connect();
  try {
    const owners = (await client.query(
      ownerEmail
        ? 'select id, email from owners where email = $1'
        : 'select id, email from owners order by created_at',
      ownerEmail ? [ownerEmail] : undefined,
    )).rows;

    if (owners.length === 0) {
      throw new Error(ownerEmail
        ? `No existe el owner ${ownerEmail}.`
        : 'No hay ningún owner. Crea una cuenta en el panel primero.');
    }

    await client.query('begin');
    for (const person of DEMO_PEOPLE) {
      await client.query(
        `insert into tracked (id, display_name, device_token_hash)
         values ($1,$2,$3)
         on conflict (id) do update
           set display_name = excluded.display_name,
               device_token_hash = excluded.device_token_hash`,
        [person.id, person.displayName, sha256(person.deviceToken)],
      );

      // Solo se resetean las ubicaciones de las personas de demo.
      await client.query('delete from locations where tracked_id = $1', [person.id]);
      await client.query(
        `insert into locations (tracked_id, lat, lng, accuracy, battery, recorded_at)
         values ($1,$2,$3,$4,$5, now())`,
        [person.id, person.center.lat, person.center.lng, person.accuracy, person.battery],
      );

      for (const owner of owners) {
        await client.query(
          `insert into shares (owner_id, tracked_id, status)
           values ($1,$2,'active')
           on conflict (owner_id, tracked_id) do update
             set status = 'active', revoked_at = null`,
          [owner.id, person.id],
        );
      }
    }
    await client.query('commit');

    console.log(`[demo] Personas de demo listas para ${owners.length} owner(s): ${owners.map((o) => o.email).join(', ')}`);
    for (const person of DEMO_PEOPLE) {
      console.log(`[demo]   ${person.displayName} @ ${person.center.lat}, ${person.center.lng}`);
    }
    console.log('[demo] Siguiente paso: npm run demo:sim -w apps/server');
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[demo] Error:', (err as Error).message);
  process.exitCode = 1;
});
