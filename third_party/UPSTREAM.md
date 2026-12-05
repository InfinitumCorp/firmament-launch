# Vendored: inf512-v1 reference implementation

Source repo: `InfinitumCorp/infinitum-crypto`, branch `feat/inf512-v1`
Upstream commit SHA: `6d7b7751354059ee594cf3635e9cdf07780da371`

Copied byte-identical into `third_party/inf512-v1/`:

- `src/format.ts` — frozen envelope layout and header parser
- `src/node.ts` — Node crypto path (GCM, XTS+HMAC, HKDF, Argon2id, migration)
- `src/web.ts` — WebCrypto GCM path (Workers/browsers; no XTS there)
- `src/index.ts` — re-exports format + node
- `vectors/inf512-v1.json` — cross-language known-answer vectors (the contract)
- `README.md`, `SECURITY-ENCRYPTION.md` — upstream docs

The code is vendored **unmodified**. Envelope bytes are frozen; do not change
`src/format.ts`, the vectors, or either implementation when updating. To update,
re-copy from upstream at the new commit and refresh the SHA above.

This Worker (`src/`) imports only the WebCrypto path (`web.ts`) plus `format.ts`,
because Workers have no `node:crypto` XTS and this product encrypts small KV
records (GCM is correct here). `node.ts` is still vendored so other Infinitum
Node services share one copy of the reference, and so the vectors can be checked
against both implementations in tests.
