import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import tls from "node:tls";
import https from "node:https";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { probe } from "../lib/network";
import { settings } from "../lib/schema";
import { seal } from "../lib/db";
async function listen(s: net.Server) {
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  return (s.address() as net.AddressInfo).port;
}
test("real CONNECT, TLS and SOCKS handshakes against isolated fixtures", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mpm-tls-")),
    key = path.join(dir, "key.pem"),
    cert = path.join(dir, "cert.pem");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  execFileSync(
    process.env.OPENSSL || "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=check.test",
      "-addext",
      "subjectAltName=DNS:check.test,DNS:proxy.test",
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "pipe" },
  );
  const creds = { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
  process.env.CHECK_URLS = "https://check.test/";
  process.env.MASTER_KEY = randomBytes(32).toString("hex");
  const server = https.createServer(creds, (req, res) => {
    if (req.url === "/redirect") {
      res.writeHead(302, { location: "http://127.0.0.1/" });
      res.end();
      return;
    }
    if (req.url === "/large") {
      res.end("a".repeat(70000));
      return;
    }
    if (req.url === "/private") {
      res.end("127.0.0.1");
      return;
    }
    res.writeHead(200);
    res.end('{"ip":"8.8.8.8"}');
  });
  const dest = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const conf = settings.parse({
    url: process.env.CHECK_URLS,
    provider: "off",
    connect: 2,
    timeout: 3,
  });
  for (const protocol of [
    "http",
    "https",
    "socks4",
    "socks4a",
    "socks5",
    "denied",
    "timeout",
    "invalid",
    "redirect",
    "large",
    "private",
    "certificate",
    "provider",
  ])
    await t.test(protocol, async () => {
      const handler = (socket: net.Socket) => {
        socket.on("error", () => {});
        const tunnel = () => {
          const upstream = net.connect(dest, "127.0.0.1");
          socket.pipe(upstream).pipe(socket);
          socket.on("close", () => upstream.destroy());
        };
        socket.once("data", (buf: Buffer) => {
          if (protocol === "timeout") return;
          if (protocol === "invalid") {
            socket.end("HTTP/1.1 200 OK\\r\\n\\r\\n");
            return;
          }
          if (protocol === "socks5") {
            socket.write(Buffer.from([5, 2]));
            socket.once("data", (auth: Buffer) => {
              if (!auth.includes(Buffer.from("secret")))
                return socket.destroy();
              socket.write(Buffer.from([1, 0]));
              socket.once("data", () => {
                socket.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 80]));
                tunnel();
              });
            });
            return;
          }
          if (protocol.startsWith("socks4")) {
            socket.write(Buffer.from([0, 90, 0, 0, 0, 0, 0, 0]));
            tunnel();
            return;
          }
          const text = buf.toString();
          if (
            protocol === "denied" ||
            !text.includes(Buffer.from("user:secret").toString("base64"))
          )
            return socket.end(
              "HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n",
            );
          if (!text.startsWith("CONNECT 8.8.8.8:443 ")) return socket.destroy();
          socket.write("HTTP/1.1 200 Connection established\r\n\r\n");
          tunnel();
        });
      };
      const proxy =
          protocol === "https"
            ? tls.createServer(creds, handler)
            : net.createServer(handler),
        port = await listen(proxy);
      try {
        const url =
          "https://check.test/" +
          (["redirect", "large", "private"].includes(protocol) ? protocol : "");
        process.env.CHECK_URLS = url;
        process.env.GEO_URLS = "";
        const r = await probe(
          { ...conf, url, provider: protocol === "provider" ? "ipwho" : "off" },
          "",
          AbortSignal.timeout(6000),
          {
            host: "proxy.test",
            protocol: ["https", "socks4", "socks4a", "socks5"].includes(
              protocol,
            )
              ? protocol
              : "http",
            port,
            identity: "fixture",
            secret: seal(
              {
                username: "user",
                password: protocol.startsWith("socks4") ? "" : "secret",
              },
              "fixture",
            ),
          },
          async (host) => (host === "proxy.test" ? "127.0.0.1" : "8.8.8.8"),
          protocol === "certificate" ? undefined : creds.cert,
        );
        if (protocol === "provider") assert.ok(r.geo.warning);
        if (
          [
            "denied",
            "timeout",
            "invalid",
            "redirect",
            "large",
            "private",
            "certificate",
          ].includes(protocol)
        ) {
          assert.equal(r.ok, false);
          if (protocol === "denied") assert.match(r.error!, /407/);
          if (protocol === "timeout") assert.match(r.error!, /timeout/);
        } else {
          assert.equal(r.ok, true, JSON.stringify(r));
          assert.equal(r.ip, "8.8.8.8");
          assert.equal(r.http, 200);
          assert.ok(r.total !== null);
        }
      } finally {
        proxy.close();
      }
    });
});
