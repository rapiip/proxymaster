import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

export function canonicalIp(value: unknown): string | null {
  if (typeof value !== "string" || value.includes("%") || !isIP(value))
    return null;
  return ipaddr.process(value).toString();
}

export function canonicalHost(value: string): string {
  return isIP(value) === 6 && !value.includes("%")
    ? ipaddr.parse(value).toString()
    : value;
}
