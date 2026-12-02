import { pool } from './db';

// Borra ubicaciones más antiguas que LOCATION_RETENTION_DAYS (por defecto 30).
// Uso:  npm run cleanup        (en apps/server)
//       npm run cleanup -- --dry-run
// Pensado para ejecutarse desde un cron / Task Scheduler.

const rawDays = Number(process.env.LOCATION_RETENTION_DAYS ?? 30);
const days = Number.isFinite(rawDays) && rawDays > 0 ? rawDays : 30;

const rawBatch = Number(process.env.LOCATION_CLEANUP_BATCH ?? 10000);
const batchSize = Number.isInteger(rawBatch) && rawBatch > 0 ? rawBatch : 10000;

const dryRun = process.argv.includes('--dry-run');
const cutoff = new Date(Date.now() - days * 24 * 3600 * 1000);

async function main() {
  console.log(`Retención: ${days} días (corte ${cutoff.toISOString()})`);
  if (dryRun) {
    const { rows } = await pool.query(
      'select count(*)::int as n from locations where recorded_at < $1', [cutoff]);
    console.log(`[dry-run] Se borrarían ${rows[0].n} ubicaciones.`);
    return;
  }

  let total = 0;
  for (;;) {
    const res = await pool.query(
      `delete from locations
        where id in (
          select id from locations
           where recorded_at < $1
           order by recorded_at
           limit $2)`, [cutoff, batchSize]);
    const n = res.rowCount ?? 0;
    total += n;
    if (n === 0) break;
    console.log(`  borradas ${n} (acumulado ${total})`);
  }
  console.log(`Listo: ${total} ubicaciones borradas.`);
}

main()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error('Error en cleanup:', err);
    await pool.end();
    process.exit(1);
  });
