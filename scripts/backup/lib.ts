// ส่วนกลางของสคริปต์สำรอง/กู้คืนฐานข้อมูล (ops-release · R6 D1-D3)
// หลักการ: ข้อมูลดิบจาก pg_dump ไหลเป็นสตรีมเข้าตัวเข้ารหัสแล้วลงดิสก์เป็นไฟล์ .age เท่านั้น (ไม่มีไฟล์ดิบ)
// ข้อความผิดพลาดทุกข้อผ่าน redact() ก่อนออกจอ — log ของ repo สาธารณะใครก็อ่านได้
// เข้ารหัสด้วย npm `age-encryption` (ของผู้เขียน age) — ไฟล์ที่ได้เป็นรูปแบบ age มาตรฐาน ถอดด้วย age CLI ได้: age -d -i key.txt file.age > dump

import { readFileSync } from "node:fs";
import path from "node:path";
import * as age from "age-encryption";

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupError";
  }
}

// ---------------------------------------------------------------- age recipient (public key)

/** age X25519 recipient = "age1" + 58 ตัวอักษรชุด bech32 (ไม่มี 1 b i o) */
const RECIPIENT_RE = /^age1[02-9ac-hj-np-z]{58}$/;

export const RECIPIENT_FILE = path.resolve(import.meta.dirname, "age-recipient.txt");

export function parseRecipient(text: string): string {
  // ไฟล์มีบรรทัดอธิบายขึ้นต้น # ได้ — เอาบรรทัดแรกที่ไม่ใช่ความเห็น
  const line = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("#"));
  if (!line) {
    throw new BackupError("ยังไม่มี age public key: ใส่ค่า age1... ใน scripts/backup/age-recipient.txt (ขั้นตอนใน docs/OPERATIONS.md หัวข้อสำรองข้อมูล)");
  }
  if (!RECIPIENT_RE.test(line)) {
    throw new BackupError(
      "age public key ไม่ถูกต้อง (ต้องขึ้นต้น age1 ยาว 62 ตัวอักษร) — ถ้ายังเป็นค่า placeholder ให้ boss สร้างกุญแจตาม docs/OPERATIONS.md แล้วใส่ public key (ห้ามใส่ private key AGE-SECRET-KEY)",
    );
  }
  return line;
}

/** env BACKUP_AGE_RECIPIENT ใช้ก่อน (ซ้อมกู้ด้วยกุญแจทดสอบ) ไม่มีก็อ่านไฟล์ใน repo */
export function loadRecipient(env: Record<string, string | undefined>): string {
  const fromEnv = env.BACKUP_AGE_RECIPIENT?.trim();
  if (fromEnv) return parseRecipient(fromEnv);
  return parseRecipient(readFileSync(RECIPIENT_FILE, "utf8"));
}

// ---------------------------------------------------------------- เข้ารหัส / ถอดรหัส (สตรีม)

export type ByteStream = ReadableStream<Uint8Array>;

/** ครอบสตรีมของ pg_dump: ต้องขึ้นต้น "PGDMP" (รูปแบบ custom) และไม่ว่าง — กัน dump ที่ล้มกลางทางถูกเข้ารหัสเป็นไฟล์ "สำเร็จ" */
export function guardDump(): TransformStream<Uint8Array, Uint8Array> {
  const head: number[] = [];
  const MAGIC = [0x50, 0x47, 0x44, 0x4d, 0x50]; // PGDMP
  let checked = false;
  return new TransformStream({
    transform(chunk, controller) {
      for (let i = 0; head.length < MAGIC.length && i < chunk.length; i++) head.push(chunk[i]!);
      if (!checked && head.length === MAGIC.length) {
        checked = true;
        if (!MAGIC.every((b, i) => head[i] === b)) throw new BackupError("ผลของ pg_dump ไม่ใช่รูปแบบ custom (-Fc) — ไม่เขียนไฟล์สำรอง");
      }
      controller.enqueue(chunk);
    },
    flush() {
      if (head.length < MAGIC.length || !MAGIC.every((b, i) => head[i] === b)) {
        throw new BackupError("pg_dump ไม่ได้ส่งข้อมูล (ว่างหรือสั้นเกินไป) — ไม่เขียนไฟล์สำรอง");
      }
    },
  });
}

export async function encryptStream(plain: ByteStream, recipient: string): Promise<ByteStream> {
  const e = new age.Encrypter();
  e.addRecipient(recipient);
  return e.encrypt(plain);
}

export async function decryptStream(cipher: ByteStream, identity: string): Promise<ByteStream> {
  const d = new age.Decrypter();
  d.addIdentity(identity);
  return d.decrypt(cipher);
}

export function parseIdentity(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith("AGE-SECRET-KEY-1"));
  if (!line) throw new BackupError("ไฟล์กุญแจไม่มีบรรทัด AGE-SECRET-KEY-1... (ต้องเป็นไฟล์ private key ที่สร้างจาก age-keygen)");
  return line;
}

const AGE_HEADER = "age-encryption.org/v1\n";

/** ไฟล์ .age มาตรฐานขึ้นต้นด้วยบรรทัดนี้ */
export function looksLikeAge(bytes: Uint8Array): boolean {
  return Buffer.from(bytes.subarray(0, AGE_HEADER.length)).toString("latin1") === AGE_HEADER;
}

export async function collect(stream: ByteStream): Promise<Buffer> {
  const parts: Buffer[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(Buffer.from(value));
  }
  return Buffer.concat(parts);
}

// ---------------------------------------------------------------- รุ่น Postgres

/** server_version_num เช่น 180001 → 18 · 140012 → 14 (รุ่น 10+ ใช้ 2 หลักแรกของเลข 6 หลัก) */
export function majorFromVersionNum(n: number): number {
  if (!Number.isInteger(n) || n < 100000) throw new BackupError(`server_version_num ผิดรูปแบบ: ${n}`);
  return Math.floor(n / 10000);
}

/** ข้อความจาก `pg_dump --version` เช่น "pg_dump (PostgreSQL) 18.1 (Ubuntu 18.1-1.pgdg24.04+1)" */
export function majorFromClientVersion(text: string): number {
  const m = /\(PostgreSQL\)\s+(\d+)(?:\.\d+)*/.exec(text);
  if (!m) throw new BackupError("อ่านรุ่นของ pg_dump ไม่ได้");
  return Number(m[1]);
}

/** ไม่ตรง = ล้ม (R6 contract ข้อ 4): dump ด้วย client คนละรุ่นกับฐานเสี่ยงได้ไฟล์ที่กู้ไม่ได้หรือ pg_dump ปฏิเสธเอง */
export function assertSameMajor(server: number, client: number): void {
  if (server !== client) {
    throw new BackupError(`รุ่น Postgres ไม่ตรงกัน: ฐานคือ ${server} แต่ pg_dump คือ ${client} — ติดตั้ง postgresql-client-${server} แล้วชี้ PG_BIN_DIR ไปที่ bin ของรุ่นนั้น`);
  }
}

// ---------------------------------------------------------------- ไม่ให้ความลับหลุดลง log

/**
 * ลบ connection string และชิ้นส่วนของมัน (รหัสผ่าน ชื่อผู้ใช้ โฮสต์) ออกจากข้อความ
 * secrets = ค่าเต็ม เช่น URL จาก env · ฟังก์ชันแยก URL เป็นชิ้นให้เอง (ข้อความจาก pg/libpq มักมีเฉพาะโฮสต์)
 */
export function redact(text: string, secrets: Array<string | undefined>): string {
  const needles = new Set<string>();
  for (const s of secrets) {
    if (!s) continue;
    needles.add(s);
    try {
      const u = new URL(s);
      for (const part of [u.password, decodeURIComponent(u.password), u.username, u.hostname]) if (part && part.length >= 3) needles.add(part);
    } catch {
      // ไม่ใช่ URL — ใช้ทั้งก้อนอย่างเดียว
    }
  }
  let out = text;
  for (const n of [...needles].sort((a, b) => b.length - a.length)) out = out.split(n).join("***");
  // เผื่อ URL ที่ไม่ได้ส่งมาในรายการ secrets
  return out.replace(/postgres(?:ql)?:\/\/\S+/gi, "postgres://***");
}

export function failureMessage(err: unknown, secrets: Array<string | undefined>): string {
  const msg = err instanceof Error ? err.message : String(err);
  return redact(msg, secrets);
}
