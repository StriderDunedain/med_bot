// One encrypted document for this two-person bot. Never send during a CAS retry.
const enc = new TextEncoder();
function binary(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function decode(s: string) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
async function key(secret: string) {
  const raw = decode(secret);
  if (raw.length !== 32) throw Error("Invalid key");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
export async function seal(secret: string, v: number, data: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode("med-v1:" + v) },
    await key(secret),
    enc.encode(data),
  );
  return binary(iv) + "." + binary(new Uint8Array(buf));
}
export async function open(secret: string, v: number, data: string) {
  const [iv, body] = data.split(".");
  const buf = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: decode(iv),
      additionalData: enc.encode("med-v1:" + v),
    },
    await key(secret),
    decode(body),
  );
  return new TextDecoder().decode(buf);
}
export async function change<T, R>(
  db: D1Database,
  secret: string,
  fn: (data: T) => R,
) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await db
      .prepare("SELECT version,payload FROM vault WHERE id=1")
      .first<{ version: number; payload: string }>();
    const v = row?.version ?? 0;
    const before = row ? await open(secret, v, row.payload) : "{}";
    const data = JSON.parse(before);
    const result = fn(data);
    const after = JSON.stringify(data);
    if (after === before) return result;
    const payload = await seal(secret, v + 1, after);
    const query = row
      ? db
          .prepare(
            "UPDATE vault SET version=?,payload=? WHERE id=1 AND version=?",
          )
          .bind(v + 1, payload, v)
      : db.prepare("INSERT OR IGNORE INTO vault VALUES(1,1,?)").bind(payload);
    if ((await query.run()).meta.changes === 1) return result;
  }
  throw Error("Concurrent updates");
}
