import net from "node:net";
import tls from "node:tls";
import http from "node:http";
import { once } from "node:events";
import { SocksClient } from "socks";
import { Problem, check, open } from "./db";
import { bracket, type Auth } from "./inventory";
import type { Settings } from "./schema";
import type { Endpoint, Timing } from "./network";

const elapsed = (start: number) => Math.round(performance.now() - start);
async function secure(
  socket: net.Socket,
  host: string,
  signal: AbortSignal,
  ca?: Buffer,
) {
  const wrapped = tls.connect({
    socket,
    servername: net.isIP(host) ? undefined : host,
    host,
    ca,
    rejectUnauthorized: true,
    checkServerIdentity: (_, cert) => tls.checkServerIdentity(host, cert),
    minVersion: "TLSv1.2",
  });
  wrapped.on("error", () => {});
  await once(wrapped, "secureConnect", { signal });
  return wrapped;
}
async function connectTunnel(
  socket: net.Socket,
  target: string,
  auth: Auth | undefined,
  signal: AbortSignal,
  t: Timing,
) {
  const authority = bracket(target) + ":443";
  const headers: Record<string, string> = { Host: authority };
  if (auth)
    headers["Proxy-Authorization"] =
      "Basic " +
      Buffer.from(auth.username + ":" + auth.password).toString("base64");
  const req = http.request({
    method: "CONNECT",
    path: authority,
    headers,
    createConnection: () => socket,
    signal,
    maxHeaderSize: 16384,
  });
  const connected = once(req, "connect", { signal });
  req.on("error", () => {});
  req.end();
  const [res, , head] = await connected;
  if (res.statusCode !== 200) {
    t.http = res.statusCode;
    throw new Problem(
      res.statusCode === 407
        ? "Proxy authentication rejected (407)"
        : "CONNECT rejected (" + res.statusCode + ")",
    );
  }
  check(!head.length, "Unexpected tunnel data");
}
// SOCKS4A uses a NUL-terminated domain field. Send the validated numeric target
// in that field to prevent a second, untrusted resolution of the destination.
async function socks4a(
  socket: net.Socket,
  target: string,
  user: string,
  signal: AbortSignal,
) {
  check(net.isIPv4(target), "SOCKS4A requires an IPv4 target");
  socket.write(
    Buffer.concat([
      Buffer.from([4, 1, 1, 187, 0, 0, 0, 1]),
      Buffer.from(user + "\0" + target + "\0"),
    ]),
  );
  const reply = Buffer.alloc(8);
  let n = 0;
  while (n < 8) {
    const [chunk] = await once(socket, "data", { signal });
    check(n + chunk.length <= 8, "Unexpected SOCKS4A response");
    n += chunk.copy(reply, n);
  }
  check(reply[0] === 0 && reply[1] === 90, "SOCKS4A connection rejected");
}
async function get(
  socket: tls.TLSSocket,
  u: URL,
  t: Timing,
  start: number,
  signal: AbortSignal,
) {
  // The socket is already authenticated to the original host. Supplying it
  // directly prevents fallback to the system resolver or an environment proxy.
  const req = http.request({
    hostname: u.hostname,
    path: u.pathname + u.search,
    headers: {
      Host: u.host,
      Connection: "close",
      Accept: "application/json, text/plain",
    },
    createConnection: () => socket,
    signal,
    maxHeaderSize: 16384,
  });
  socket.once("data", () => {
    t.ttfb = elapsed(start);
  });
  const pending = once(req, "response", { signal });
  req.on("error", () => {});
  req.end();
  const [response] = (await pending) as [http.IncomingMessage];
  t.http = response.statusCode ?? null;
  check(
    t.http && t.http >= 200 && t.http < 300,
    "Unexpected HTTP status " + t.http,
  );
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    check(size <= 65536, "Response exceeds size limit");
    chunks.push(chunk);
  }
  check(response.complete, "Truncated response");
  const raw = Buffer.concat(chunks).toString().trim();
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}
export async function transport(
  u: URL,
  s: Settings,
  t: Timing,
  outer: AbortSignal,
  p: Endpoint | undefined,
  resolve: (host: string, proxy?: boolean) => Promise<string>,
  ca?: Buffer,
) {
  const start = performance.now(),
    timer = new AbortController(),
    signal = AbortSignal.any([outer, timer.signal]);
  let phase = "DNS",
    socket: net.Socket | undefined;
  const connectTimeout = setTimeout(() => timer.abort(), s.connect * 1000),
    deadline = setTimeout(() => timer.abort(), s.timeout * 1000);
  const abort = () => socket?.destroy();
  signal.addEventListener("abort", abort, { once: true });
  try {
    const [target, hop] = await Promise.all([
      resolve(u.hostname),
      p ? resolve(p.host, true) : undefined,
    ]);
    signal.throwIfAborted();
    t.dns = "Resolved and pinned";
    phase = "TCP connection";
    const before = performance.now();
    socket = net.connect({ host: hop || target, port: p?.port || 443 });
    socket.on("error", () => {});
    await once(socket, "connect", { signal });
    t.tcp = elapsed(before);
    if (p) {
      const auth = p.secret ? open<Auth>(p.secret, p.identity) : undefined;
      if (p.protocol === "https") {
        phase = "Proxy TLS verification";
        socket = await secure(socket, p.host, signal, ca);
      }
      phase = "Proxy negotiation or authentication";
      if (["http", "https"].includes(p.protocol))
        await connectTunnel(socket, target, auth, signal, t);
      else if (p.protocol === "socks4a")
        await socks4a(socket, target, auth?.username || "", signal);
      else {
        check(
          p.protocol === "socks5" || p.protocol === "socks4",
          "Unsupported protocol",
        );
        check(
          p.protocol !== "socks4" || net.isIPv4(target),
          "SOCKS4 requires an IPv4 target",
        );
        if (auth)
          check(
            Buffer.byteLength(auth.username) <= 255 &&
              Buffer.byteLength(auth.password) <= 255,
            "SOCKS credentials exceed 255 bytes",
          );
        const result = await SocksClient.createConnection({
          command: "connect",
          proxy: {
            host: hop!,
            port: p.port,
            type: p.protocol === "socks5" ? 5 : 4,
            userId: auth?.username,
            password: auth?.password,
          },
          destination: { host: target, port: 443 },
          existing_socket: socket,
          timeout: s.connect * 1000,
        });
        socket = result.socket;
      }
    }
    phase = "Target TLS verification";
    const handshake = performance.now();
    const encrypted = await secure(socket, u.hostname, signal, ca);
    socket = encrypted;
    t.tls = elapsed(handshake);
    t.latency = elapsed(start);
    clearTimeout(connectTimeout);
    phase = "HTTP request";
    return await get(encrypted, u, t, start, signal);
  } catch (e) {
    if (phase === "DNS") t.dns = "Failed or blocked";
    if (signal.aborted)
      throw new Problem(
        outer.aborted ? "Request cancelled" : phase + " timeout",
      );
    if (e instanceof Problem) throw e;
    throw new Problem(phase + " failed");
  } finally {
    t.total = elapsed(start);
    clearTimeout(connectTimeout);
    clearTimeout(deadline);
    signal.removeEventListener("abort", abort);
    socket?.destroy();
  }
}
