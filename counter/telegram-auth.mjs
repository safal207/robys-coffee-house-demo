import { createHmac, timingSafeEqual } from "node:crypto";

const mac = (key, value, encoding) => createHmac("sha256", key).update(value).digest(encoding);
const same = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length &&
  timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
const principalPattern = /^[A-Za-z0-9_-]{43}$/;
const SESSION_MS = 15 * 60 * 1000;

// Telegram's HMAC scheme. Never accept initDataUnsafe as an identity.
export function validateTelegramInitData(raw, botToken, now = Date.now()) {
  if (typeof raw !== "string" || !raw.length || Buffer.byteLength(raw) > 4096 ||
      typeof botToken !== "string" || !botToken || /%(?![\da-f]{2})/i.test(raw)) return null;
  const fields = new Map();
  for (const [key, value] of new URLSearchParams(raw)) {
    if (!/^[a-z_]+$/.test(key) || fields.has(key) || /[\r\n\u0000\uFFFD]/.test(value)) return null;
    fields.set(key, value);
  }
  const supplied = fields.get("hash");
  if (!/^[a-f0-9]{64}$/.test(supplied ?? "")) return null;
  fields.delete("hash");
  const check = [...fields.keys()].sort().map(key => key + "=" + fields.get(key)).join("\n");
  const expected = mac(mac("WebAppData", botToken), check, "hex");
  if (!same(supplied, expected)) return null;
  const date = fields.get("auth_date");
  if (!/^\d{1,12}$/.test(date ?? "")) return null;
  const age = Math.floor(now / 1000) - Number(date);
  if (!Number.isFinite(age) || age < -30 || age > 300) return null;
  try {
    const user = JSON.parse(fields.get("user"));
    if (!Number.isSafeInteger(user?.id) || user.id <= 0 || user.is_bot === true) return null;
    return { id: String(user.id) };
  } catch { return null; }
}

export function createTelegramAuth({ botToken, identityKey, now = Date.now } = {}) {
  if (!botToken && !identityKey) return null;
  if (typeof botToken !== "string" || !/^\d+:[A-Za-z0-9_-]{20,}$/.test(botToken) ||
      typeof identityKey !== "string" || !/^[a-fA-F0-9]{64}$/.test(identityKey)) {
    throw new Error("Telegram requires bot token and independent 32-byte hex identity key");
  }
  const key = Buffer.from(identityKey, "hex");
  const sign = (payload) => mac(key, "telegram-session-v1:" + payload, "base64url");
  return {
    ttlSeconds: SESSION_MS / 1000,
    login(raw) {
      const user = validateTelegramInitData(raw, botToken, now());
      if (!user) return null;
      const principal = mac(key, "telegram-principal-v1:" + user.id, "base64url");
      const payload = principal + "." + (now() + SESSION_MS);
      return payload + "." + sign(payload);
    },
    principal(token) {
      if (typeof token !== "string" || token.length > 120) return null;
      const parts = token.split(".");
      if (parts.length !== 3) return null;
      const [principal, expiry, signature] = parts;
      if (!principalPattern.test(principal) || !/^\d{1,15}$/.test(expiry) ||
          !principalPattern.test(signature) || Number(expiry) <= now() ||
          Number(expiry) > now() + SESSION_MS) return null;
      return same(signature, sign(principal + "." + expiry)) ? principal : null;
    },
    orderKey(principal) {
      if (!principalPattern.test(principal ?? "")) throw new TypeError("Invalid Telegram principal");
      return mac(key, "telegram-order-capability-v1:" + principal, "base64url");
    }
  };
}
