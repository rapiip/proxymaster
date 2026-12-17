import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  pool,
  check,
  Problem,
  digest,
  verify,
  limit,
  log,
} from "../../../lib/db";
import { settings } from "../../../lib/schema";
import { dispatch } from "../../../lib/service";
import { maxRequestBytes } from "../../../lib/transfer-format";
export const runtime = "nodejs";
async function body(req: NextRequest) {
  check(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    "JSON required",
    415,
  );
  const reader = req.body?.getReader();
  check(reader, "Missing body");
  let size = 0;
  const parts = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxRequestBytes) {
      void reader.cancel().catch(() => {});
      throw new Problem("Split requests larger than 8 MiB", 413);
    }
    parts.push(value);
  }
  try {
    return z
      .record(z.string(), z.unknown())
      .parse(JSON.parse(Buffer.concat(parts).toString()));
  } catch {
    throw new Problem("Invalid JSON object");
  }
}
const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ action: string }> },
) {
  try {
    const origin = process.env.APP_ORIGIN;
    check(
      origin &&
        req.headers.get("origin") === origin &&
        req.headers.get("x-manager") === "1",
      "Origin rejected",
      403,
    );
    const { action } = await ctx.params,
      secure = origin.startsWith("https:"),
      cookie = secure ? "__Host-manager" : "manager",
      session = req.cookies.get(cookie)?.value ?? "";
    if (action === "login") {
      await limit("login", Number(process.env.LOGIN_LIMIT || 8), 60);
      const v = z
        .object({ name: z.string().max(150), password: z.string().max(256) })
        .parse(await body(req));
      const user = (
        await pool.query(
          "select u.id,u.hash,s.config from users u cross join settings s where name=$1",
          [v.name],
        )
      ).rows[0];
      if (!user || !(await verify(v.password, user.hash))) {
        await log(pool, "Login", "", null, "Denied");
        throw new Problem("Invalid credentials", 401);
      }
      const raw = randomBytes(32).toString("hex"),
        seconds = settings.parse(user.config).hours * 3600;
      // Serialize session creation with password resets after the slow hash check.
      const inserted = await pool.query(
        "insert into sessions select $1,id,now()+$3*interval '1 second' from users where id=$2 and hash=$4 for share",
        [digest(raw), user.id, seconds, user.hash],
      );
      check(inserted.rowCount, "Invalid credentials", 401);
      const r = json({ ok: true });
      r.cookies.set(cookie, raw, {
        httpOnly: true,
        secure,
        sameSite: "strict",
        path: "/",
        maxAge: seconds,
      });
      return r;
    }
    check(/^[a-f0-9]{64}$/.test(session), "Sign in required", 401);
    const token = digest(session);
    const user = (
      await pool.query(
        "select u.name,u.hash,s.config,s.secret,s.geo_revision from sessions join users u on uid=u.id cross join settings s where token=$1 and expires>now()",
        [token],
      )
    ).rows[0];
    check(user, "Sign in required", 401);
    await limit(token, 300, 60);
    if (action === "logout")
      await pool.query("delete from sessions where token=$1", [token]);
    const out =
      action === "logout"
        ? undefined
        : await dispatch(
            action,
            await body(req),
            settings.parse(user.config),
            user,
            token,
          );
    if (out instanceof Response) return out;
    const response = json(out ?? { ok: true });
    if (action === "logout" || action === "password" || action === "restore")
      response.cookies.set(cookie, "", {
        path: "/",
        secure,
        httpOnly: true,
        sameSite: "strict",
        maxAge: 0,
      });
    return response;
  } catch (e) {
    if (e instanceof Problem) return json({ error: e.message, code: "request_rejected" }, e.status);
    if (e instanceof z.ZodError)
      return json(
        {
          code: "invalid_input",
          error: e.issues
            .map((i) => i.path.join(".") + " " + i.message)
            .join(", ")
            .slice(0, 500),
        },
        400,
      );
    const code = String((e as { code?: string }).code);
    if (code === "23505" || code === "23503")
      return json(
        {
          code: "conflicting_record",
          error:
            "Duplicate entry or missing related record. Refresh and check your selection.",
        },
        409,
      );
    console.error(
      "Request failed",
      /^[A-Z0-9_]{3,25}$/.test(code) ? code : "internal",
    );
    return json(
      {
        code: "service_unavailable",
        error:
          "Service unavailable. Check database, migration and worker configuration.",
      },
      503,
    );
  }
}
