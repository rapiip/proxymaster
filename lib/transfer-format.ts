export const maxTransferRecords = 50000;
export const maxRequestBytes = 8 * 1024 * 1024;
export const exportFormats = ["txt", "csv", "json", "jsonl"] as const;
export const exportTemplates = ["host", "legacy", "url", "auth"] as const;
export const exportModes = ["omit", "masked", "include"] as const;
export type ExportOptions = {
  format: (typeof exportFormats)[number];
  template: (typeof exportTemplates)[number];
  mode: (typeof exportModes)[number];
};
export type Auth = { username: string; password: string };
export type ExportRow = {
  name?: string;
  protocol: string;
  host: string;
  port: number;
  provider?: string;
  country?: string;
  code?: string;
  kind?: string;
  authenticated?: boolean;
  auth?: Auth;
};
export type ImportIssue = {
  row: number;
  status: "invalid" | "duplicate";
  reason: string;
};

export const bracket = (host: string) =>
  host.includes(":") ? "[" + host + "]" : host;

export function serializeCsv(columns: string[], rows: (string | number)[][]) {
  const quote = (value: string | number) => {
    const s = String(value);
    return (
      '"' + (/^\s*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"'
    );
  };
  return [columns.join(","), ...rows.map((r) => r.map(quote).join(","))].join(
    "\r\n",
  );
}

export function renderImportIssues(issues: ImportIssue[]) {
  return serializeCsv(
    ["record", "status", "reason"],
    issues.map(({ row, status, reason }) => [row, status, reason]),
  );
}

export function formatExport(rows: ExportRow[], options: ExportOptions) {
  const data = rows.map((r) => {
    const auth =
      options.mode === "masked" && (r.authenticated || r.auth)
        ? { username: "***", password: "***" }
        : options.mode === "include"
          ? r.auth
          : undefined;
    const hostPort = bracket(r.host) + ":" + r.port;
    const prefix = auth
      ? encodeURIComponent(auth.username) +
        ":" +
        encodeURIComponent(auth.password) +
        "@"
      : "";
    const proxy =
      options.template === "host"
        ? hostPort
        : options.template === "legacy"
          ? hostPort + (auth ? ":" + auth.username + ":" + auth.password : "")
          : r.protocol +
            "://" +
            (options.template === "auth" ? prefix : "") +
            hostPort;
    return {
      name: r.name,
      protocol: r.protocol,
      host: r.host,
      port: r.port,
      provider: r.provider,
      country: r.country,
      code: r.code,
      kind: r.kind || "Unknown",
      ...(options.template === "legacy" || options.template === "auth"
        ? auth
        : {}),
      proxy,
    };
  });
  if (options.format === "json") return JSON.stringify(data, null, 2);
  if (options.format === "jsonl")
    return data.map((row) => JSON.stringify(row)).join("\n");
  if (options.format === "txt") return data.map((row) => row.proxy).join("\n");
  const columns = [...new Set(data.flatMap((row) => Object.keys(row)))];
  return serializeCsv(
    columns,
    data.map((row) =>
      columns.map((key) => String(Reflect.get(row, key) ?? "")),
    ),
  );
}

export function exportSample(options: ExportOptions) {
  return formatExport(
    [
      {
        name: "US-Edge-01",
        protocol: "http",
        host: "203.0.113.10",
        port: 8080,
        provider: "Example network",
        country: "United States",
        code: "US",
        kind: "Datacenter",
        auth: { username: "example-user", password: "example-password" },
      },
    ],
    options,
  );
}
