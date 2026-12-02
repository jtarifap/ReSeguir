import pg from 'pg';

// Pool único compartido por el servidor y los scripts (p. ej. cleanup).
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
