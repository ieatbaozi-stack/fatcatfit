import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import * as age from "age-encryption";
import { describe, expect, it } from "vitest";
import {
  BackupError, assertSameMajor, collect, decryptStream, encryptStream, failureMessage, guardDump, loadRecipient, looksLikeAge,
  majorFromClientVersion, majorFromVersionNum, parseIdentity, parseRecipient, redact,
} from "./lib";
import { diffCounts, sameDatabase, serverMajor } from "./pg-tools";

const root = path.resolve(import.meta.dirname, "../..");
const bytesStream = (b: Uint8Array) => new Blob([b as BlobPart]).stream();
const fakeDump = (n: number) => Buffer.concat([Buffer.from("PGDMP"), Buffer.alloc(n, 7)]);

describe("เข้ารหัส/ถอดรหัสไฟล์สำรอง (age)", () => {
  it("เข้ารหัสแล้วถอดได้ไฟล์เดิมตรงทุกไบต์ และไฟล์ผลลัพธ์เป็นรูปแบบ age", async () => {
    const identity = await age.generateIdentity();
    const recipient = await age.identityToRecipient(identity);
    const plain = fakeDump(300_000);
    const cipher = await collect(await encryptStream(bytesStream(plain).pipeThrough(guardDump()), recipient));
    expect(looksLikeAge(cipher)).toBe(true);
    expect(cipher.includes(Buffer.from("PGDMP"))).toBe(false); // ไม่มีข้อความธรรมดาหลุด
    const back = await collect(await decryptStream(bytesStream(cipher), identity));
    expect(back.equals(plain)).toBe(true);
  });

  it("กุญแจอื่นถอดไม่ได้", async () => {
    const recipient = await age.identityToRecipient(await age.generateIdentity());
    const cipher = await collect(await encryptStream(bytesStream(fakeDump(1000)), recipient));
    await expect(decryptStream(bytesStream(cipher), await age.generateIdentity())).rejects.toThrow();
  });

  it("guardDump ปฏิเสธข้อมูลที่ไม่ใช่ pg_dump -Fc และสตรีมว่าง", async () => {
    await expect(collect(bytesStream(Buffer.from("-- plain sql dump")).pipeThrough(guardDump()))).rejects.toThrow(BackupError);
    await expect(collect(bytesStream(new Uint8Array()).pipeThrough(guardDump()))).rejects.toThrow(/ไม่ได้ส่งข้อมูล/);
    await expect(collect(bytesStream(fakeDump(10)).pipeThrough(guardDump()))).resolves.toBeDefined();
  });
});

describe("age public key", () => {
  it("รับ key จริง ปฏิเสธ placeholder และ private key", async () => {
    const r = await age.identityToRecipient(await age.generateIdentity());
    expect(parseRecipient(`# note\n${r}\n`)).toBe(r);
    expect(() => parseRecipient("age1REPLACE-WITH-REAL-PUBLIC-KEY")).toThrow(/ไม่ถูกต้อง/);
    expect(() => parseRecipient("# only comments")).toThrow(/ยังไม่มี/);
    expect(() => parseRecipient(await_identity)).toThrow(BackupError);
  });
  it("env BACKUP_AGE_RECIPIENT ใช้ก่อนไฟล์", async () => {
    const r = await age.identityToRecipient(await age.generateIdentity());
    expect(loadRecipient({ BACKUP_AGE_RECIPIENT: r })).toBe(r);
  });
  it("ไฟล์ใน repo เป็น placeholder หรือ public key ที่ถูกต้องเท่านั้น และไม่มี private key", () => {
    const text = readFileSync(path.join(root, "scripts/backup/age-recipient.txt"), "utf8");
    expect(text).not.toMatch(/AGE-SECRET-KEY-1/);
    const isPlaceholder = /REPLACE/.test(text);
    if (!isPlaceholder) expect(() => parseRecipient(text)).not.toThrow();
  });
  it("parseIdentity อ่านเฉพาะบรรทัด AGE-SECRET-KEY และไม่ยอมรับอย่างอื่น", () => {
    expect(parseIdentity("# created\nAGE-SECRET-KEY-1ABC\n")).toBe("AGE-SECRET-KEY-1ABC");
    expect(() => parseIdentity("age1xxxx")).toThrow(/AGE-SECRET-KEY-1/);
  });
});
const await_identity = "AGE-SECRET-KEY-1QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ";

describe("ตรวจรุ่น Postgres", () => {
  it("อ่านรุ่นจาก server_version_num และ pg_dump --version", () => {
    expect(majorFromVersionNum(180001)).toBe(18);
    expect(majorFromVersionNum(140012)).toBe(14);
    expect(() => majorFromVersionNum(90624)).toThrow();
    expect(majorFromClientVersion("pg_dump (PostgreSQL) 18.1 (Ubuntu 18.1-1.pgdg24.04+1)")).toBe(18);
    expect(majorFromClientVersion("pg_restore (PostgreSQL) 16.4")).toBe(16);
    expect(() => majorFromClientVersion("something else")).toThrow();
  });
  it("รุ่นไม่ตรง = ล้ม", () => {
    expect(() => assertSameMajor(18, 18)).not.toThrow();
    expect(() => assertSameMajor(18, 16)).toThrow(/ไม่ตรง/);
  });
});

describe("ไม่ log ความลับ", () => {
  const url = "postgresql://appuser:S3cr3t-Pw!@ep-quiet-host-123.example-region.aws.example.tech/db?sslmode=require";
  it("redact ลบ URL รหัสผ่าน ผู้ใช้ และโฮสต์", () => {
    const out = redact(`connect failed ${url} for ep-quiet-host-123.example-region.aws.example.tech user appuser pw S3cr3t-Pw!`, [url]);
    for (const s of ["S3cr3t", "appuser", "ep-quiet-host", "postgresql://appuser"]) expect(out).not.toContain(s);
  });
  it("redact ลบ URL ที่ไม่ได้อยู่ในรายการ secret ด้วย", () => {
    expect(redact("x postgres://u:p@h/db y", [])).toBe("x postgres://*** y");
  });
  it("ข้อผิดพลาดตอนต่อฐานไม่มีรหัสผ่านหรือโฮสต์", async () => {
    const u = "postgresql://appuser:S3cr3t-Pw@127.0.0.1:1/db";
    const err = await serverMajor(u).catch((e) => e as Error);
    const msg = failureMessage(err, [u]);
    expect(msg).toMatch(/เชื่อมต่อ/);
    for (const s of ["S3cr3t", "appuser", "127.0.0.1"]) expect(msg).not.toContain(s);
  });
  it("diffCounts ชี้ตารางที่ไม่ตรง", () => {
    expect(diffCounts({ "public.a": 1, "public.b": 2 }, { "public.a": 1, "public.b": 3, "public.c": 0 })).toHaveLength(2);
    expect(diffCounts({ x: 1 }, { x: 1 })).toEqual([]);
  });
});

describe("sameDatabase (กันกู้ทับฐานจริง)", () => {
  const a = "postgresql://u:p@ep-cool-name-123456.region.aws.example.tech/db?sslmode=require";
  it("pooled กับ unpooled ของ endpoint เดียวกันคือฐานเดียวกัน", () => {
    const b = "postgresql://u:p@ep-cool-name-123456-pooler.region.aws.example.tech/db?sslmode=require";
    expect(sameDatabase(a, b)).toBe(true);
    expect(sameDatabase(b, a)).toBe(true);
    expect(sameDatabase(a, a)).toBe(true);
  });
  it("ไม่ระบุ port กับระบุ :5432 คือฐานเดียวกัน", () => {
    expect(sameDatabase(a, "postgresql://u:p@ep-cool-name-123456.region.aws.example.tech:5432/db")).toBe(true);
  });
  it("คนละ endpoint หรือคนละชื่อฐานไม่ใช่ฐานเดียวกัน", () => {
    expect(sameDatabase(a, "postgresql://u:p@ep-other-name-654321.region.aws.example.tech/db")).toBe(false);
    expect(sameDatabase(a, "postgresql://u:p@ep-cool-name-123456.region.aws.example.tech/other")).toBe(false);
  });
});

describe("workflow backup.yml (ตรวจรูปแบบ)", () => {
  const dir = path.join(root, ".github/workflows");
  const yml = readFileSync(path.join(dir, "backup.yml"), "utf8");
  const code = yml.replace(/^\s*#.*$/gm, "");

  it("trigger เป็น schedule + workflow_dispatch เท่านั้น", () => {
    const on = /^on:\n((?:[ \t]+.*\n|\n)+)/m.exec(code)![1]!;
    const keys = [...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
    expect(keys).toEqual(["schedule", "workflow_dispatch"]);
  });
  it("ไม่มี workflow ไหนใช้ pull_request_target", () => {
    for (const f of readdirSync(dir)) expect(readFileSync(path.join(dir, f), "utf8").replace(/^\s*#.*$/gm, "")).not.toMatch(/pull_request_target/);
  });
  it("permissions น้อยสุด และไม่มีการข้ามความล้มเหลว", () => {
    expect(code).toMatch(/^permissions:\n {2}contents: read\n/m);
    expect(code.match(/^\s*permissions:/gm)).toHaveLength(1);
    expect(code).not.toMatch(/continue-on-error|set -x|ACTIONS_STEP_DEBUG|\bpull_request\b/);
  });
  it("action ทุกตัวปักด้วย commit SHA 40 ตัว", () => {
    const uses = [...code.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]!);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/);
  });
  it("upload เฉพาะ .age อายุ 30 วัน และ secret อยู่ในแค่ 2 ขั้น", () => {
    expect(code).toMatch(/path: \$\{\{ runner\.temp \}\}\/backup\/\*\.age/);
    expect(code).toMatch(/retention-days: 30/);
    expect(code.match(/secrets\.BACKUP_DATABASE_URL/g)).toHaveLength(2);
    expect(code).not.toMatch(/echo[^\n]*\$\{\{\s*secrets/);
  });
});
