import { NextResponse } from "next/server";
import { readiness } from "../../../lib/readiness";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const state = await readiness();
    return NextResponse.json(
      { ok: state.configured, database: true, ...state },
      { status: state.configured ? 200 : 503, headers },
    );
  } catch {
    return NextResponse.json(
      { ok: false, database: false, configured: false, workerOnline: false, lastSuccessfulTick: null },
      { status: 503, headers },
    );
  }
}
