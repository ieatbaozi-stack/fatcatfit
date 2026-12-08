import * as age from "age-encryption";
import { describe, expect, it } from "vitest";
import { BackupError, collect, decryptStream, encryptStream, guardDump, redact } from "./lib";
import { runRestore } from "./pg-tools";

// qa-test R6: กรณีขอบของสคริปต์สำรอง/กู้คืน (ไม่ต่อฐานจริง ไม่ใช้ binary ของ Postgres)

/** สตรีมที่ส่งเป็นก้อนเล็กๆ ตามที่กำหนด (pg_dump ส่ง stdout เป็นก้อนขนาดใดก็ได้) */
function chunked(parts: Uint8Array[]): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream({
    pull(c) {
      if (i < parts.length) c.enqueue(parts[i++]!);
      else c.close();
    },
  });
}
const enc = (s: string) => new TextEncoder().encode(s);

describe("guardDump: หัวไฟล์ PGDMP ที่ถูกแบ่งข้ามก้อน", () => {
  it("หัวไฟล์ถูกต้องแต่มาทีละไบต์ = ผ่าน และข้อมูลครบทุกไบต์", async () => {
    const out = await collect(chunked([enc("P"), enc("G"), enc("DM"), enc("P"), enc("rest-of-dump")]).pipeThrough(guardDump()));
    expect(out.toString()).toBe("PGDMPrest-of-dump");
  });
  it("หัวไฟล์ผิดที่แบ่งข้ามก้อน = ล้ม", async () => {
    await expect(collect(chunked([enc("PG"), enc("XXX"), enc("more")]).pipeThrough(guardDump()))).rejects.toThrow(BackupError);
  });
  it("สั้นกว่า 5 ไบต์ = ล้ม (dump ขาดกลางทาง)", async () => {
    await expect(collect(chunked([enc("PGD")]).pipeThrough(guardDump()))).rejects.toThrow(/ไม่ได้ส่งข้อมูล/);
  });
  it("dump ผิดรูปแบบที่ถูกส่งเข้าตัวเข้ารหัส = สตรีมผลลัพธ์ล้ม (ไม่ได้ไฟล์ .age ที่ดูเหมือนสำเร็จ)", async () => {
    const recipient = await age.identityToRecipient(await age.generateIdentity());
    const cipher = await encryptStream(chunked([enc("-- plain sql"), enc(" dump")]).pipeThrough(guardDump()), recipient);
    await expect(collect(cipher)).rejects.toThrow();
  });
});

describe("ถอดรหัสไฟล์ที่ถูกตัดท้าย", () => {
  it("ไฟล์ .age ที่ขาดท้าย = ถอดไม่สำเร็จ (ไม่คืนข้อมูลครึ่งๆ กลางๆ แบบเงียบ)", async () => {
    const identity = await age.generateIdentity();
    const recipient = await age.identityToRecipient(identity);
    const plain = Buffer.concat([Buffer.from("PGDMP"), Buffer.alloc(200_000, 3)]);
    const cipher = await collect(await encryptStream(new Blob([plain as BlobPart]).stream(), recipient));
    const cut = cipher.subarray(0, cipher.length - 1000);
    await expect(
      (async () => collect(await decryptStream(new Blob([cut as BlobPart]).stream(), identity)))(),
    ).rejects.toThrow();
  });
});

describe("runRestore: ปฏิเสธฐานปลายทางที่เป็นฐานจริงก่อนแตะ binary หรือเครือข่าย", () => {
  const prod = "postgresql://app:pw@ep-cool-name-123456.region.aws.example.tech/neondb?sslmode=require";
  const cases: Array<[string, string]> = [
    ["URL เดียวกัน", prod],
    ["คนละผู้ใช้/รหัสผ่าน/query", "postgresql://other:zzz@ep-cool-name-123456.region.aws.example.tech/neondb?sslmode=verify-full"],
    ["pooled ของ endpoint เดียวกัน", "postgresql://app:pw@ep-cool-name-123456-pooler.region.aws.example.tech/neondb"],
    ["โฮสต์ตัวพิมพ์ใหญ่", "postgresql://app:pw@EP-COOL-NAME-123456.region.aws.example.tech/neondb"],
  ];
  for (const [name, target] of cases) {
    it(name, async () => {
      await expect(
        runRestore({ file: new Uint8Array(), identity: "AGE-SECRET-KEY-1X", targetUrl: target, binDir: "/nonexistent", protectedUrls: [undefined, prod] }),
      ).rejects.toThrow(/ฐานเดียวกับฐานใช้งานจริง/);
    });
  }
});

describe("redact: รหัสผ่านที่มีอักขระพิเศษ (percent-encoded)", () => {
  it("ลบทั้งแบบเข้ารหัสและแบบถอดแล้ว", () => {
    const url = "postgresql://user1:p%40ss%2Fw0rd@host.example.tech/db";
    const out = redact("auth failed for p@ss/w0rd and p%40ss%2Fw0rd", [url]);
    expect(out).not.toContain("p@ss/w0rd");
    expect(out).not.toContain("p%40ss%2Fw0rd");
  });
});
