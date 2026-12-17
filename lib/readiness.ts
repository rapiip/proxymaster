import { pool } from "./db";

export async function readiness() {
  const result = await pool.query<{ online: boolean; heartbeat: Date | null }>(
    "select coalesce(heartbeat > now() - interval '30 seconds',false) as online,heartbeat from settings where id=1",
  );
  return {
    configured: result.rowCount === 1,
    workerOnline: result.rows[0]?.online ?? false,
    lastSuccessfulTick: result.rows[0]?.heartbeat ?? null,
  };
}
