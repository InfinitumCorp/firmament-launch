// Referral codes. A code is the first 16 bytes of HMAC-SHA256(REFERRAL_SECRET, "<site>:<position>"),
// base64url (22 chars). It reveals nothing about the signup, cannot be forged without the secret,
// and is per site, so a firmnetwork.app code never credits on firmwallet.app.
//
// KV keys (per site):
//   <site>:refcode:<code>   -> referrer's position (written at signup, so lookups are one read)
//   <site>:refs:<position>  -> number of new signups that arrived with that referrer's code
//
// Referrals stay off (no code issued, nothing credited) until REFERRAL_SECRET is set.

const CODE = /^[A-Za-z0-9_-]{22}$/;
const encoder = new TextEncoder();

export function referralSecret(env) {
  const secret = typeof env?.REFERRAL_SECRET === "string" ? env.REFERRAL_SECRET.trim() : "";
  return secret || null;
}

function base64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function makeReferralCode(secret, site, position) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${site}:${position}`)));
  return base64url(mac.subarray(0, 16));
}

export const isReferralCode = (value) => typeof value === "string" && CODE.test(value);

// Issue (or re-issue) the code for a signup and make sure it resolves. Idempotent.
export async function issueReferralCode(kv, secret, site, position) {
  const code = await makeReferralCode(secret, site, position);
  const mapKey = `${site}:refcode:${code}`;
  if ((await kv.get(mapKey)) !== String(position)) await kv.put(mapKey, String(position));
  return code;
}

// Position behind a code, or null. The HMAC is re-checked so a tampered KV entry can't redirect credit.
export async function resolveReferralCode(kv, secret, site, code) {
  if (!isReferralCode(code)) return null;
  const position = Number(await kv.get(`${site}:refcode:${code}`));
  if (!Number.isInteger(position) || position < 1) return null;
  return (await makeReferralCode(secret, site, position)) === code ? position : null;
}

export async function referralCount(kv, site, position) {
  return Number((await kv.get(`${site}:refs:${position}`)) || 0);
}

export async function creditReferrer(kv, site, position) {
  const next = (await referralCount(kv, site, position)) + 1;
  await kv.put(`${site}:refs:${position}`, String(next));
  return next;
}
