import assert from "node:assert/strict";
import { describe, test } from "node:test";
import worker from "../src/index.js";
import { makeReferralCode } from "../src/referral.js";

const SECRET = "test-referral-secret";

function memoryKv() {
  const store = new Map();
  return {
    store,
    async get(key, type) {
      if (!store.has(key)) return null;
      const value = store.get(key);
      return type === "json" ? JSON.parse(value) : value;
    },
    async put(key, value) {
      store.set(key, String(value));
    },
  };
}

const testEnv = (extra = {}) => ({
  WAITLIST: memoryKv(),
  ASSETS: { async fetch() { return new Response("asset"); } },
  ...extra,
});

async function call(env, path, { method = "GET", body, host = "firmnetwork.app" } = {}) {
  const response = await worker.fetch(
    new Request(`https://${host}${path}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env
  );
  return { status: response.status, body: await response.json() };
}

const signup = (env, email, ref, host) => call(env, "/api/waitlist", { method: "POST", body: { email, ref }, host });

describe("waitlist referrals", { concurrency: 1 }, () => {
  test("off without REFERRAL_SECRET: no code, no credit, endpoint 404", async () => {
    const env = testEnv();
    const a = await signup(env, "a@example.com");
    assert.deepEqual(a.body, { ok: true, already: false, position: 1 });
    await signup(env, "b@example.com", "1");
    assert.equal([...env.WAITLIST.store.keys()].some((k) => k.includes(":refs:")), false);
    const r = await call(env, "/api/waitlist/referrals?code=AAAAAAAAAAAAAAAAAAAAAA");
    assert.equal(r.status, 404);
  });

  test("signup returns an opaque code; signups with it credit the referrer", async () => {
    const env = testEnv({ REFERRAL_SECRET: SECRET });
    const a = await signup(env, "a@example.com");
    assert.equal(a.body.position, 1);
    assert.equal(a.body.referrals, 0);
    assert.match(a.body.refCode, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(a.body.refCode, await makeReferralCode(SECRET, "network", 1));

    const b = await signup(env, "b@example.com", a.body.refCode);
    assert.equal(b.body.position, 2);
    assert.notEqual(b.body.refCode, a.body.refCode);
    await signup(env, "c@example.com", a.body.refCode);
    assert.equal((await env.WAITLIST.get("network:email:b@example.com", "json")).referredBy, 1);

    const r = await call(env, `/api/waitlist/referrals?code=${a.body.refCode}`);
    assert.deepEqual(r, { status: 200, body: { ok: true, referrals: 2 } });

    // Repeat signups don't credit again; returning users get the same code and their count.
    const again = await signup(env, "b@example.com", a.body.refCode);
    assert.equal(again.body.already, true);
    assert.equal(again.body.refCode, b.body.refCode);
    const back = await signup(env, "a@example.com");
    assert.deepEqual(back.body, { ok: true, already: true, position: 1, refCode: a.body.refCode, referrals: 2 });
  });

  test("raw positions, forged, and cross-site codes earn no credit", async () => {
    const env = testEnv({ REFERRAL_SECRET: SECRET });
    const a = await signup(env, "a@example.com");
    await signup(env, "b@example.com", "1");
    await signup(env, "c@example.com", await makeReferralCode("wrong-secret", "network", 1));
    await signup(env, "d@example.com", a.body.refCode, "firmwallet.app");
    assert.equal(env.WAITLIST.store.get("network:refs:1"), undefined);
    assert.equal(env.WAITLIST.store.get("wallet:refs:1"), undefined);
    assert.equal((await env.WAITLIST.get("network:email:b@example.com", "json")).ref, "1");

    const wrongSite = await call(env, `/api/waitlist/referrals?code=${a.body.refCode}`, { host: "firmwallet.app" });
    assert.equal(wrongSite.status, 404);
    assert.equal((await call(env, "/api/waitlist/referrals?code=not-a-code")).status, 400);
    assert.equal((await call(env, "/api/waitlist/referrals")).status, 400);
  });

  test("a tampered code mapping is rejected by the HMAC check", async () => {
    const env = testEnv({ REFERRAL_SECRET: SECRET });
    const a = await signup(env, "a@example.com");
    await signup(env, "b@example.com");
    env.WAITLIST.store.set(`network:refcode:${a.body.refCode}`, "2");
    await signup(env, "c@example.com", a.body.refCode);
    assert.equal(env.WAITLIST.store.get("network:refs:2"), undefined);
    assert.equal(env.WAITLIST.store.get("network:refs:1"), undefined);
  });

  test("there is no lookup by email", async () => {
    const env = testEnv({ REFERRAL_SECRET: SECRET });
    await signup(env, "a@example.com");
    assert.equal((await call(env, "/api/waitlist/me?email=a@example.com")).status, 404);
  });
});
