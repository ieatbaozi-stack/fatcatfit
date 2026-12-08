// ตัวเรียก pg_dump / pg_restore และคำสั่งอ่านฐาน (ops-release · R6 D1-D3)
// ใช้ binary ของ PostgreSQL client ที่ติดตั้งในเครื่อง/runner (PG_BIN_DIR) — repo นี้ไม่มี binary ใดๆ
// สตรีมตลอดทาง: pg_dump stdout → ตรวจหัวไฟล์ → เข้ารหัส age → ไฟล์ .age (ไฟล์ดิบไม่เคยอยู่บนดิสก์)

import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import pg from "pg";
import { BackupError, assertSameMajor, decryptStream, encryptStream, guardDump, majorFromClientVersion, majorFromVersionNum, redact, type ByteStream } from "./lib";

const EXE = process.platform === "win32" ? ".exe" : "";

export function binPath(name: "pg_dump" | "pg_restore", binDir: string | undefined): string {
  return binDir ? path.join(binDir, name + EXE) : name;
}

function run(cmd: string, args: string[]): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out, err }));
  });
}

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 20_000 });
  try {
    await client.connect();
    return await fn(client);
  } catch (e) {
    // ข้อความจาก pg/libpq อาจมีโฮสต์หรือ URL — ตัดก่อนโยนต่อ
    throw new BackupError(`เชื่อมต่อ/ถามฐานไม่สำเร็จ: ${redact(e instanceof Error ? e.message : String(e), [url])}`);
  } finally {
    await client.end().catch(() => {});
  }
}

export async function serverMajor(url: string): Promise<number> {
  return withClient(url, async (c) => {
    const r = await c.query<{ v: string }>("select current_setting('server_version_num') as v");
    return majorFromVersionNum(Number(r.rows[0]!.v));
  });
}

export async function clientMajor(tool: string): Promise<number> {
  let r;
  try {
    r = await run(tool, ["--version"]);
  } catch {
    throw new BackupError(`รัน ${path.basename(tool)} ไม่ได้ — ติดตั้ง PostgreSQL client หรือตั้ง PG_BIN_DIR ให้ชี้ไปที่โฟลเดอร์ bin`);
  }
  if (r.code !== 0) throw new BackupError(`${path.basename(tool)} --version ล้มเหลว`);
  return majorFromClientVersion(r.out);
}

function waitExit(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve) => child.once("close", (code) => resolve(code)));
}

function stderrOf(child: ChildProcess, secrets: string[]): () => string {
  let buf = "";
  child.stderr?.on("data", (d) => {
    if (buf.length < 4000) buf += d;
  });
  return () => redact(buf.trim().slice(0, 1500), secrets);
}

/** pg_dump → เข้ารหัส → outFile (เขียนเป็น .partial แล้วเปลี่ยนชื่อเมื่อสำเร็จเท่านั้น) · คืนขนาดไฟล์ไม่ได้ (ไม่อ่านเนื้อหา) */
export async function runBackup(opts: { url: string; outFile: string; recipient: string; binDir?: string }): Promise<void> {
  const dump = binPath("pg_dump", opts.binDir);
  assertSameMajor(await serverMajor(opts.url), await clientMajor(dump));

  const partial = `${opts.outFile}.partial`;
  // --no-owner/--no-acl: กู้ลงฐานที่มี role คนละชื่อได้ · ไม่ใช้ -v (ไม่พิมพ์รายชื่อตาราง)
  // connection string ไปทาง argv (pg_dump ไม่รับทาง env ในรูป URL) — อยู่ในเครื่องของ job เท่านั้น · GitHub กลบ secret ใน log
  const child = spawn(dump, ["-Fc", "--no-owner", "--no-acl", "--dbname", opts.url], { stdio: ["ignore", "pipe", "pipe"] });
  const errText = stderrOf(child, [opts.url]);
  const exited = waitExit(child);
  child.on("error", () => {});
  try {
    const plain = Readable.toWeb(child.stdout!) as unknown as ByteStream;
    const cipher = await encryptStream(plain.pipeThrough(guardDump()), opts.recipient);
    await cipher.pipeTo(Writable.toWeb(createWriteStream(partial, { mode: 0o600 })) as WritableStream<Uint8Array>);
    const code = await exited;
    if (code !== 0) throw new BackupError(`pg_dump ล้มเหลว (exit ${code}): ${errText()}`);
    await rename(partial, opts.outFile);
  } catch (e) {
    child.kill();
    await rm(partial, { force: true });
    if (e instanceof BackupError) throw e;
    throw new BackupError(`สำรองไม่สำเร็จ: ${redact(e instanceof Error ? e.message : String(e), [opts.url])} ${errText()}`.trim());
  }
}

export function sameDatabase(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    // Neon: โฮสต์ pooled ต่างจาก unpooled แค่ "-pooler" ท้ายชื่อ endpoint — ถือเป็นฐานเดียวกัน
    const host = (h: string) => h.toLowerCase().replace(/-pooler(?=\.)/, "");
    return host(x.hostname) === host(y.hostname) && (x.port || "5432") === (y.port || "5432") && x.pathname === y.pathname;
  } catch {
    return a === b;
  }
}

/** ฐานปลายทางต้องว่างจริง: ไม่มีตารางในสคีมาของผู้ใช้ (public, drizzle ฯลฯ) */
export async function assertTargetEmpty(url: string): Promise<void> {
  const n = await withClient(url, async (c) => {
    const r = await c.query<{ n: string }>(
      "select count(*)::text as n from information_schema.tables where table_schema not in ('pg_catalog','information_schema') and table_schema not like 'pg_toast%'",
    );
    return Number(r.rows[0]!.n);
  });
  if (n > 0) throw new BackupError(`ฐานปลายทางไม่ว่าง (มี ${n} ตาราง) — กู้ได้เฉพาะลงฐานว่างใหม่ ไม่เขียนทับของเดิม`);
}

/** ไฟล์ .age → ถอดรหัสเป็นสตรีม → pg_restore ลงฐานว่าง (ทั้งก้อนหรือไม่เลย: --single-transaction --exit-on-error) */
export async function runRestore(opts: {
  file: Uint8Array | ByteStream;
  identity: string;
  targetUrl: string;
  binDir?: string;
  protectedUrls?: Array<string | undefined>;
}): Promise<void> {
  for (const p of opts.protectedUrls ?? []) {
    if (p && sameDatabase(p, opts.targetUrl)) throw new BackupError("ฐานปลายทางเป็นฐานเดียวกับฐานใช้งานจริง/ฐานสำรอง (pooled กับ unpooled ของ endpoint เดียวกันนับเป็นฐานเดียวกัน) — ไม่กู้ทับ ให้สร้างฐานใหม่ว่างแล้วใช้ connection string ของฐานนั้น");
  }
  const restore = binPath("pg_restore", opts.binDir);
  await clientMajor(restore);
  await assertTargetEmpty(opts.targetUrl);

  const cipher: ByteStream = opts.file instanceof Uint8Array ? new Blob([opts.file as BlobPart]).stream() : opts.file;
  const plain = await decryptStream(cipher, opts.identity).catch(() => {
    throw new BackupError("ถอดรหัสไม่ได้ — กุญแจไม่ตรงกับไฟล์ หรือไฟล์เสียหาย");
  });

  const child = spawn(restore, ["--no-owner", "--no-acl", "--single-transaction", "--exit-on-error", "--dbname", opts.targetUrl], { stdio: ["pipe", "pipe", "pipe"] });
  const errText = stderrOf(child, [opts.targetUrl]);
  const exited = waitExit(child);
  child.on("error", () => {});
  child.stdin!.on("error", () => {}); // pg_restore ปิดก่อนอ่านครบ (เช่นล้ม) — ดูผลจาก exit code
  let streamFailed = false;
  try {
    await pipeline(Readable.fromWeb(plain as import("node:stream/web").ReadableStream<Uint8Array>), child.stdin!);
  } catch {
    // pg_restore ปิดก่อน (ล้ม) หรือถอดรหัสพังกลางไฟล์ — แยกด้วย exit code ด้านล่าง
    streamFailed = true;
    child.kill();
  }
  const code = await exited;
  if (code !== 0) throw new BackupError(`pg_restore ล้มเหลว (exit ${code}): ${errText()}`);
  if (streamFailed) throw new BackupError("ถอดรหัสไฟล์ระหว่างกู้ไม่สำเร็จ (ไฟล์เสียหาย) — ไม่มีข้อมูลถูกเขียน");
}

/** จำนวนแถวต่อตาราง (public + drizzle) — ใช้เทียบต้นทาง/ปลายทางหลังกู้ · ไม่อ่านเนื้อหาแถว */
export async function tableCounts(url: string): Promise<Record<string, number>> {
  return withClient(url, async (c) => {
    const tables = await c.query<{ s: string; t: string }>(
      "select table_schema as s, table_name as t from information_schema.tables where table_type = 'BASE TABLE' and table_schema in ('public','drizzle') order by 1, 2",
    );
    const out: Record<string, number> = {};
    for (const { s, t } of tables.rows) {
      const q = `select count(*)::text as n from "${s.replace(/"/g, '""')}"."${t.replace(/"/g, '""')}"`;
      out[`${s}.${t}`] = Number((await c.query<{ n: string }>(q)).rows[0]!.n);
    }
    return out;
  });
}

export function diffCounts(a: Record<string, number>, b: Record<string, number>): string[] {
  const diffs: string[] = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[k] !== b[k]) diffs.push(`${k}: ต้นทาง ${a[k] ?? "ไม่มี"} / ปลายทาง ${b[k] ?? "ไม่มี"}`);
  }
  return diffs;
}
