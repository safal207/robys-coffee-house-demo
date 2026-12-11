import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { validateTelegramInitData, createTelegramAuth } from "../telegram-auth.mjs";
const token = "123456:example_test_only_abcdefghijklmnopqrstuvwxyz";
const identityKey = "ab".repeat(32);
let now = 1800000000000;
function signed(id = 123, date = now / 1000, extra = {}) {
  const values = { auth_date: String(date), query_id: "query", user: JSON.stringify({ id }), ...extra };
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(Object.keys(values).sort().map(k => k + "=" + values[k]).join("\n")).digest("hex");
  return new URLSearchParams({ ...values, hash }).toString();
}
test("valid signed proof, including signature field, accepted", () => {
  assert.deepEqual(validateTelegramInitData(signed(123, now/1000, { signature: "test" }), token, now), { id: "123" });
});
test("tampering, duplicates, expiry, future date and wrong token rejected", () => {
  for (const raw of [signed().replace("123", "124"), signed() + "&user=x", signed(123, now/1000-301), signed(123, now/1000+31), signed(-1), "hash=x"]) {
    assert.equal(validateTelegramInitData(raw, token, now), null);
  }
  assert.equal(validateTelegramInitData(signed(), "wrong", now), null);
});
test("separate scoped session, expiry, tamper and stable per-user capability", () => {
  const auth = createTelegramAuth({ botToken: token, identityKey, now: () => now });
  const a = auth.login(signed(123)), b = auth.login(signed(456));
  const pa = auth.principal(a), pb = auth.principal(b);
  assert.ok(pa && pb && pa !== pb);
  assert.notEqual(auth.orderKey(pa), auth.orderKey(pb));
  assert.equal(auth.orderKey(pa).length, 43);
  assert.equal(auth.principal(a.slice(0, -2) + "xx"), null);
  now += 900001;
  assert.equal(auth.principal(a), null);
});
test("disabled by default and partial configuration fails closed", () => {
  assert.equal(createTelegramAuth(), null);
  assert.throws(() => createTelegramAuth({ botToken: token }));
});
