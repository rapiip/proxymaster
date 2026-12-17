import { pool } from "../lib/db";
import { readiness } from "../lib/readiness";

try {
  const { workerOnline } = await readiness();
  if (!workerOnline) process.exitCode = 1;
} catch {
  process.exitCode = 1;
} finally {
  await pool.end();
}
