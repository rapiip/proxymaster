// Explicit opt-in. This sends one HTTPS IP check through a single-use, authenticated
// CONNECT fixture. Only this machine and the pre-resolved public target are allowed.
import "dotenv/config";
import { networkInterfaces } from "node:os";
import { randomBytes } from "node:crypto";
import http from "node:http";
import net from "node:net";
import { once } from "node:events";
import assert from "node:assert/strict";
import { seal } from "../lib/db";
import { pin, probe } from "../lib/network";
import { settings } from "../lib/schema";
const host = Object.values(networkInterfaces())
  .flat()
  .find(
    (a) =>
      a?.family === "IPv4" &&
      !a.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address),
  )?.address;
assert.ok(host, "A private IPv4 network interface is required");
process.env.PRIVATE_PROXY_CIDRS = host + "/32";
process.env.MASTER_KEY = randomBytes(32).toString("hex");
process.env.CHECK_URLS = "https://api.ipify.org?format=json";
const target = await pin("api.ipify.org"),
  password = randomBytes(24).toString("hex");
const server = http.createServer((_, res) => {
  res.writeHead(403);
  res.end();
});
server.on("connect", (req, socket) => {
  socket.on("error", () => {});
  if (
    req.socket.remoteAddress !== host ||
    req.url !== target + ":443" ||
    req.headers["proxy-authorization"] !==
      "Basic " + Buffer.from("fixture:" + password).toString("base64")
  ) {
    socket.end(
      "HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n",
    );
    return;
  }
  const upstream = net.connect(443, target, () => {
    socket.write("HTTP/1.1 200 Connection established\r\n\r\n");
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("close", () => upstream.destroy());
});
server.listen(0, host);
await once(server, "listening");
try {
  const port = (server.address() as net.AddressInfo).port;
  for (const correct of [false, true]) {
    const secret = seal(
      { username: "fixture", password: correct ? password : "wrong" },
      "live",
    );
    const r = await probe(
      settings.parse({ provider: "off" }),
      "",
      AbortSignal.timeout(20000),
      { host, port, protocol: "http", identity: "live", secret },
      async (h, p) => (p ? pin(h, true) : target),
    );
    assert.equal(r.ok, correct, r.error || "Unexpected authentication result");
    if (correct) {
      assert.ok(r.ip);
      assert.equal(r.http, 200);
      assert.ok(r.tls != null && r.ttfb != null);
      console.log(
        "Verified public IP through authenticated CONNECT, HTTP 200, total",
        r.total,
        "ms",
      );
    } else assert.equal(r.http, 407);
  }
} finally {
  server.close();
}
