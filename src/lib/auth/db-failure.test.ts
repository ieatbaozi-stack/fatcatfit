import { afterAll, beforeAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { call, makeAuth } from "./testing";
import { safeAuthHandler } from "./safe-handler";
import { safeLog } from "./create-auth";
import type { AppDb } from "@/db/types";

// R6 D9: ฐานข้อมูลล้มระหว่างคำขอ auth → 500 กลางๆ และ console ไม่มีข้อมูลส่วนตัว

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

const EMAIL = "leak-probe@example.com";
const TOKEN = "tok-secret-9f8e7d6c";
const QUERY_METHODS = new Set(["select", "insert", "update", "delete", "execute", "transaction", "query"]);

/** db ที่ทุก query ล้มด้วย error หน้าตาเหมือน DrizzleQueryError (message มี SQL + params) */
function failingDb(db: AppDb, okQueries = 0): AppDb {
  let n = 0;
  return new Proxy(db as object, {
    get(target, prop, recv) {
      if (typeof prop === "string" && QUERY_METHODS.has(prop)) {
        if (n++ < okQueries) return Reflect.get(target, prop, recv);
        return () => {
          const e = new Error(`Failed query: select "id" from "rate_limit" where "key" = $1\nparams: ${EMAIL},${TOKEN},203.0.113.9`);
          e.name = "DrizzleQueryError";
          (e as Error & { cause?: unknown }).cause = new Error(`relation "rate_limit" does not exist ${EMAIL}`);
          throw e;
        };
      }
      return Reflect.get(target, prop, recv);
    },
  }) as AppDb;
}

let spies: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  spies = (["error", "warn", "info", "log", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => spies.forEach((s) => s.mockRestore()));

function consoleText() {
  return JSON.stringify(spies.flatMap((s) => (s.mock.calls as unknown[][]).map((c) => c.map((a) => (a instanceof Error ? `${a.name}:${a.message}:${String(a.cause)}` : typeof a === "object" ? JSON.stringify(a) : String(a))))));
}

function expectClean() {
  const out = consoleText();
  for (const bad of [EMAIL, TOKEN, "203.0.113.9", "params", "Failed query", "select ", "rate_limit"]) expect(out).not.toContain(bad);
}

describe("D9: ฐานข้อมูลล้ม → 500 กลางๆ ไม่ log ข้อมูลส่วนตัว", () => {
  const cases: Array<[string, string, unknown, string?]> = [
    ["sign-in/email-otp", "/sign-in/email-otp", { email: EMAIL, otp: "123456" }],
    ["send-verification-otp", "/email-otp/send-verification-otp", { email: EMAIL, type: "sign-in" }],
    ["sign-in/social", "/sign-in/social", { provider: "google", idToken: { token: TOKEN } }],
    ["callback/google", "/callback/google?code=" + TOKEN + "&state=" + TOKEN, undefined],
    ["get-session", "/get-session", undefined],
  ];

  for (const [name, path, body] of cases) {
    it(`${name}: ทุก query ล้ม (รวม rate_limit) → 500 {code: server_error}`, async () => {
      const { auth } = makeAuth(failingDb(t.db));
      const res = await safeAuthHandler((r) => auth.handler(r), new Request("http://localhost:3000/api/auth" + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": "203.0.113.9", cookie: `better-auth.session_token=${TOKEN}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      }));
      expect(res.status).toBe(500);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ code: "server_error" });
      expect(text).not.toContain(EMAIL);
      expectClean();
    });
  }

  it("ไม่ผ่าน safeAuthHandler (auth.handler ตรงๆ): ไลบรารีเองก็ไม่ console.error ทั้ง object", async () => {
    const { auth } = makeAuth(failingDb(t.db));
    await call(auth, "/sign-in/email-otp", { body: { email: EMAIL, otp: "123456" } }).catch(() => undefined);
    expectClean();
  });

  it("ฐานล้มกลางทาง (query แรกๆ ผ่าน เช่น rate limit แล้วล้มที่ query ถัดไป): ไม่มี SERVER_ERROR/params ใน console ทุกจุดที่ล้ม", async () => {
    for (const ok of [1, 2, 3, 4, 5, 6]) {
      for (const [path, body] of [
        ["/sign-in/email-otp", { email: EMAIL, otp: "123456" }],
        ["/email-otp/send-verification-otp", { email: EMAIL, type: "sign-in" }],
      ] as const) {
        const { auth } = makeAuth(failingDb(t.db, ok));
        const res = await safeAuthHandler((r) => auth.handler(r), new Request("http://localhost:3000/api/auth" + path, {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": `198.51.100.${ok}` },
          body: JSON.stringify(body),
        }));
        expect(res.status, `${path} ok=${ok}`).toBeLessThan(600);
        expect(await res.text()).not.toContain(EMAIL);
        expectClean();
        expect(consoleText()).not.toContain("SERVER_ERROR");
      }
    }
  });

  it("safeAuthHandler: log แค่ชื่อชนิด ไม่ log message/cause", async () => {
    const res = await safeAuthHandler(async () => {
      throw Object.assign(new Error(`params: ${EMAIL}`), { name: "DrizzleQueryError", code: "57P01" });
    }, new Request("http://localhost:3000/x"));
    expect(res.status).toBe(500);
    expect(consoleText()).toContain("DrizzleQueryError 57P01");
    expectClean();
  });

  it("APIError ปกติไม่เปลี่ยนพฤติกรรม: OTP ผิดบนฐานปกติได้ 4xx ไม่ใช่ 500", async () => {
    const { auth } = makeAuth(t.db);
    const res = await safeAuthHandler((r) => auth.handler(r), new Request("http://localhost:3000/api/auth/sign-in/email-otp", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": "198.51.100.77" },
      body: JSON.stringify({ email: "nobody@example.com", otp: "000000" }),
    }));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it("safeLog: ข้อความที่เหมือน error ฐานข้อมูลถูกแทนด้วยข้อความกลาง", () => {
    safeLog("error", `Failed query: select "x" from "user" params: ${EMAIL}`);
    safeLog("error", `relation "x" does not exist`);
    expect(consoleText()).not.toContain("select");
    expect(consoleText()).not.toContain(EMAIL);
    expect(consoleText()).toContain("database error");
  });
});
