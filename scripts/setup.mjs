import fs from "node:fs";
import { randomBytes } from "node:crypto";
const pw = randomBytes(24).toString("hex");
fs.writeFileSync(
  ".env",
  fs
    .readFileSync(".env.example", "utf8")
    .replace("CHANGE", pw)
    .replace("POSTGRES_PASSWORD=", "POSTGRES_PASSWORD=" + pw)
    .replace(
      "APP_DB_PASSWORD=",
      "APP_DB_PASSWORD=" + randomBytes(24).toString("hex"),
    )
    .replace("MASTER_KEY=", "MASTER_KEY=" + randomBytes(32).toString("hex")),
  { flag: "wx", mode: 0o600 },
);
console.log("Created .env. Back up MASTER_KEY separately.");
