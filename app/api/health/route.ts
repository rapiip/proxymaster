import { NextResponse } from "next/server";
import { pool } from "../../../lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const r = await pool.query(
      "select coalesce(heartbeat>now()-interval '30 seconds',false) as online from settings where id=1",
    );
    const workerOnline = Boolean(r.rows[0]?.online);
    return NextResponse.json(
      { ok: true, database: true, workerOnline },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { ok: false, database: false, workerOnline: false },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
