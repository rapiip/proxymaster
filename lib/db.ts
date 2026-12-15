import "dotenv/config";
import pg from "pg";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHmac,
  scrypt,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 3500,
  statement_timeout: 30000,
});
pool.on("error", () => console.error("Database connection interrupted"));
export type DB = Pick<pg.PoolClient, "query">;
export async function tx<T>(fn: (c: DB) => Promise<T>) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function check(ok: unknown, msg: string, status = 400): asserts ok {
  if (!ok) throw new Problem(msg, status);
}
function key() {
  const s = process.env.MASTER_KEY || "";
  if (!/^[a-f0-9]{64}$/i.test(s)) throw Error("Invalid master key");
  return Buffer.from(s, "hex");
}
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export const fingerprint = (s: string) =>
  createHmac("sha256", key()).update(s).digest("hex");
export function seal(value: unknown, context: string) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(context));
  return Buffer.concat([
    iv,
    c.update(JSON.stringify(value)),
    c.final(),
    c.getAuthTag(),
  ]).toString("base64");
}
export function open<T>(s: string, context: string): T {
  const b = Buffer.from(s, "base64"),
    d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAAD(Buffer.from(context));
  d.setAuthTag(b.subarray(-16));
  return JSON.parse(
    Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString(),
  );
}
export async function hash(
  password: string,
  salt = randomBytes(16).toString("hex"),
) {
  const b = (await promisify(scrypt)(password, salt, 64)) as Buffer;
  return salt + "." + b.toString("hex");
}
export async function verify(password: string, h: string) {
  const parts = h.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const a = Buffer.from(await hash(password, parts[0])),
    b = Buffer.from(h);
  return a.length === b.length && timingSafeEqual(a, b);
}
export async function log(
  c: DB,
  event: string,
  details = "",
  pid: string | null = null,
  result = "OK",
) {
  await c.query(
    "insert into events(event,details,pid,result) values($1,$2,$3,$4)",
    [event, details, pid, result],
  );
}
export async function limit(bucket: string, max: number, seconds: number) {
  const r = await pool.query(
    "insert into limits values($1,1,now()+$2*interval '1 second') on conflict(bucket) do update set hits=case when limits.expires<=now() then 1 else limits.hits+1 end,expires=case when limits.expires<=now() then excluded.expires else limits.expires end returning hits",
    [bucket, seconds],
  );
  check(r.rows[0].hits <= max, "Too many requests. Try later.", 429);
}
