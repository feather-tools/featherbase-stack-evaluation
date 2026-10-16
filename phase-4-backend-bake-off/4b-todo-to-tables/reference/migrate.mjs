// Throwaway reference used only to validate the acceptance suite.
import postgres from 'postgres';

const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
await sql`CREATE TABLE IF NOT EXISTS todo (id bigserial PRIMARY KEY, title text NOT NULL)`;
await sql.end();
