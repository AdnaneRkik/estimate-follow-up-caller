// Retell signs every request: "v={timestamp},d={hmac of body + timestamp}".
const MAX_AGE_MS = 5 * 60 * 1000;

export async function sign(body, key, timestamp) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body + timestamp));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function isFromRetell(body, header, key, now = Date.now()) {
  const m = /^v=(\d+),d=([0-9a-f]{64})$/.exec(header || "");
  if (!m || !key || Math.abs(now - Number(m[1])) > MAX_AGE_MS) return false;
  return sameText(await sign(body, key, m[1]), m[2]);
}
