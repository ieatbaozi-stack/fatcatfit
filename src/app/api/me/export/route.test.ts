import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";
import { eq, is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { TEST_SECRET } from "@/lib/auth/testing";
import { exportKey } from "@/lib/auth/throttle";
import { createExportStream } from "@/lib/data/server/export";
import {
  EXPORT_EXCLUDED_COLUMNS,
  EXPORT_EXCLUDED_TABLES,
  EXPORT_EXTRA_COLUMNS,
  EXPORT_NO_USER_TABLES,
  EXPORT_TABLES,
} from "@/lib/data/server/export";
import { readyUser, req, seedBody, seedExercise, seedPlace, seedSession, signUpOnly, uuid, type TestUser } from "@/lib/data/server/test-helpers";

let t: TestDb;
vi.mock("@/db/client", () => ({ getDb: () => t.db }));

import { GET as exportGet } from "./route";
import { DELETE as meDelete } from "../route";
import { POST as consentPost } from "../../consent/route";
import { POST as onboardingPost } from "../../onboarding/route";

// R5 integration: GET /api/me/export (ADR 0010) — เกตตารางครบ · สิทธิ์ · ความลับ · รูป CSV · tombstone · rate limit · stream

const routes = { consent: consentPost, onboarding: onboardingPost };
const get = (u?: TestUser) => exportGet(req("GET", "/api/me/export", u?.c));
const dec = new TextDecoder("utf-8", { ignoreBOM: true });

async function zipOf(res: Response): Promise<Record<string, Uint8Array>> {
  expect(res.status).toBe(200);
  return unzipSync(new Uint8Array(await res.arrayBuffer()));
}
const text = (files: Record<string, Uint8Array>, name: string) => dec.decode(files[name]);

/** parser RFC 4180 ขั้นต่ำ (ครอบ " ได้ มี CRLF ในฟิลด์ได้) — คืนแถวรวมหัว */
function parseCsv(src: string): string[][] {
  expect(src.startsWith("﻿")).toBe(true);
  const s = src.slice(1);
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\r" && s[i + 1] === "\n") {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
      i++;
    } else cur += ch;
  }
  expect(cur === "" && row.length === 0).toBe(true); // ไฟล์จบด้วย CRLF
  return rows;
}
const table = (files: Record<string, Uint8Array>, name: string) => {
  const [head, ...rows] = parseCsv(text(files, `${name}.csv`));
  return { head, rows: rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))), raw: rows };
};

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = TEST_SECRET; // ก่อน getAuth() ครั้งแรก (instance จำ secret)
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

describe("auth + headers", () => {
  it("401 without login", async () => {
    const res = await get();
    expect(res.status).toBe(401);
  });

  it("200 zip with no-store, nosniff, attachment filename without email or name", async () => {
    const u = await readyUser(t, "export-headers@example.com", routes);
    const res = await get(u);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const cd = res.headers.get("content-disposition") ?? "";
    expect(cd).toMatch(/^attachment; filename="fatcatfit-export-\d{4}-\d{2}-\d{2}\.zip"$/);
    expect(cd).not.toContain("export-headers");
    const files = await zipOf(res);
    expect(Object.keys(files).sort()).toEqual([...EXPORT_TABLES.map((x) => `${x.name}.csv`), "README.txt"].sort());
  });

  it("works for a user who has not accepted the privacy notice (no requireConsent · E3)", async () => {
    const { c: session } = await signUpOnly(t, "export-noconsent@example.com");
    const res = await exportGet(req("GET", "/api/me/export", session));
    const files = await zipOf(res);
    expect(table(files, "user").rows).toHaveLength(1);
    expect(table(files, "consent_record").rows).toHaveLength(0);
  });
});

describe("cross-site requests (L1)", () => {
  it("sec-fetch-site: cross-site is rejected 403 before counting quota; same-origin / none still work", async () => {
    const u = await readyUser(t, "export-xsite@example.com", routes);
    const withSite = (site: string) => {
      const r = req("GET", "/api/me/export", u.c);
      r.headers.set("sec-fetch-site", site);
      return r;
    };
    for (let i = 0; i < 8; i++) {
      const res = await exportGet(withSite("cross-site"));
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe("bad_origin");
    }
    expect((await t.db.select().from(schema.authThrottle)).some((r) => r.key === exportKey(u.id))).toBe(false);
    for (const site of ["same-origin", "none"]) {
      const ok = await exportGet(withSite(site));
      expect(ok.status, site).toBe(200);
      await ok.body?.cancel();
    }
    // โควตายังเหลือ 3 จาก 5 (นับเฉพาะ 2 ครั้งที่ผ่าน)
    const row = (await t.db.select().from(schema.authThrottle)).find((r) => r.key === exportKey(u.id));
    expect(row?.count).toBe(2);
  });
  it("cross-site without a session is still 403 (no quota row, no user lookup needed)", async () => {
    const r = req("GET", "/api/me/export");
    r.headers.set("sec-fetch-site", "cross-site");
    expect((await exportGet(r)).status).toBe(403);
  });
});

describe("automatic gate: every table/column is exported or explicitly excluded (ADR 0010 ข้อ 2)", () => {
  const tables = Object.values(schema).filter((x) => is(x, PgTable)) as unknown as PgTable[];

  it("every schema table with user_id / owner_user_id is in the ZIP or in EXPORT_EXCLUDED_TABLES (with a reason)", () => {
    const exported = new Set(EXPORT_TABLES.map((x) => getTableConfig(x.table).name));
    let checked = 0;
    for (const tbl of tables) {
      const cfg = getTableConfig(tbl);
      if (!cfg.columns.some((c) => c.name === "user_id" || c.name === "owner_user_id")) continue;
      checked++;
      const ok = exported.has(cfg.name) || (EXPORT_EXCLUDED_TABLES[cfg.name] ?? "").length > 0;
      expect(ok, `table ${cfg.name} has a user column but is neither exported nor excluded`).toBe(true);
    }
    expect(checked).toBeGreaterThanOrEqual(12);
  });

  it("every schema table is classified exactly once: exported · excluded (has user_id) · no-user", () => {
    const exported = new Set(EXPORT_TABLES.map((x) => getTableConfig(x.table).name));
    for (const tbl of tables) {
      const name = getTableConfig(tbl).name;
      const n = [exported.has(name), name in EXPORT_EXCLUDED_TABLES, name in EXPORT_NO_USER_TABLES].filter(Boolean).length;
      expect(n, `table ${name}`).toBe(1);
    }
    // รายการตัดออกต้องชี้ไปที่ตารางที่มีจริง และมีเหตุผล
    const names = new Set(tables.map((x) => getTableConfig(x).name));
    for (const [k, why] of [...Object.entries(EXPORT_EXCLUDED_TABLES), ...Object.entries(EXPORT_NO_USER_TABLES)]) {
      expect(names.has(k), k).toBe(true);
      expect(why.length).toBeGreaterThan(5);
    }
  });

  it("every column of an exported table is in the header or in EXPORT_EXCLUDED_COLUMNS (and never both)", () => {
    for (const spec of EXPORT_TABLES) {
      const cfg = getTableConfig(spec.table);
      const dbCols = cfg.columns.map((c) => c.name);
      const excluded = Object.keys(EXPORT_EXCLUDED_COLUMNS[spec.name] ?? {});
      for (const c of dbCols) {
        const inHead = spec.columns.includes(c);
        const inEx = excluded.includes(c);
        expect(inHead || inEx, `${spec.name}.${c} neither exported nor excluded`).toBe(true);
        expect(inHead && inEx, `${spec.name}.${c} both exported and excluded`).toBe(false);
      }
      for (const c of [...spec.columns, ...excluded]) expect(dbCols, `${spec.name}.${c} not a real column`).toContain(c);
      for (const [c, why] of Object.entries(EXPORT_EXCLUDED_COLUMNS[spec.name] ?? {})) expect(why.length, `${spec.name}.${c}`).toBeGreaterThan(3);
      expect(spec.extra ?? []).toEqual(EXPORT_EXTRA_COLUMNS[spec.name] ?? []);
    }
  });

  it("secrets never appear in any header", () => {
    const forbidden = ["token", "access_token", "refresh_token", "id_token", "password", "ip_address", "user_agent", "scope", "code_hash"];
    for (const spec of EXPORT_TABLES) for (const h of [...spec.columns, ...(spec.extra ?? [])]) expect(forbidden, `${spec.name}.${h}`).not.toContain(h);
    expect(EXPORT_TABLES.find((x) => x.name === "account")?.columns).toEqual(["provider_id", "created_at"]);
  });
});

describe("content, isolation and secrets", () => {
  let a: TestUser;
  let b: TestUser;
  let files: Record<string, Uint8Array>;
  const B_STRINGS = ["ZZB-secret-exercise", "ZZB-secret-place", "ZZB-secret-note", "ZZB-secret-template"];
  const bIds: string[] = [];

  const exUsedDeleted = { id: uuid() };
  const exUnusedDeleted = { id: uuid() };
  const exOnlyDeletedRef = { id: uuid() };
  const placeUsedDeleted: { id?: string } = {};
  const placeUnusedDeleted: { id?: string } = {};
  let exFormula: string;
  let deletedSessionId: string;
  let sessionToken = "";
  let sessionIp = "";

  beforeAll(async () => {
    a = await readyUser(t, "export-a@example.com", routes);
    b = await readyUser(t, "export-b@example.com", routes);
    const now = new Date();

    // ---- A ----
    exFormula = await seedExercise(t, a.id, { name: '=HYPERLINK("http://evil","x")' });
    await seedExercise(t, a.id, { id: exUsedDeleted.id, name: "Deleted but in history", deleted: true });
    await seedExercise(t, a.id, { id: exUnusedDeleted.id, name: "Deleted unused", deleted: true });
    await seedExercise(t, a.id, { id: exOnlyDeletedRef.id, name: "Deleted only used by deleted rows", deleted: true });
    placeUsedDeleted.id = await seedPlace(t, a.id, "Old gym (deleted, used)", true);
    placeUnusedDeleted.id = await seedPlace(t, a.id, "Never used (deleted)", true);

    await seedSession(t, a, {
      localDate: "2026-11-02",
      exercises: [
        { exerciseId: exFormula, name: '=HYPERLINK("http://evil","x")', sets: [{ weightKg: 100.5, weightInput: 221.56, weightUnit: "lb", reps: 5 }, { kind: "warmup", weightKg: 20, reps: 10 }, { weightKg: 77, reps: 7, deleted: true }] },
        { exerciseId: exUsedDeleted.id, name: "Deleted but in history", sets: [{ weightKg: 10, reps: 10 }] },
        { exerciseId: exOnlyDeletedRef.id, name: "x", deleted: true, sets: [{ weightKg: 10, reps: 10 }] },
      ],
    });
    await seedSession(t, { id: a.id, placeId: placeUsedDeleted.id }, { localDate: "2026-11-03", exercises: [{ exerciseId: exFormula, sets: [{ weightKg: 60, reps: 8 }] }] });
    deletedSessionId = await seedSession(t, a, { localDate: "2026-11-04", deleted: true, exercises: [{ exerciseId: exFormula, sets: [{ weightKg: 55.55, reps: 5 }] }] });
    await seedBody(t, a.id, { localDate: "2026-11-02", weightKg: 80.25, bodyFatPct: 21.5, visceralFat: 7, neckM: 0.385 });
    await seedBody(t, a.id, { localDate: "2026-11-05", weightKg: 99, deleted: true });
    await t.db.insert(schema.workoutTemplate).values({ id: uuid(), userId: a.id, name: "Push, day", createdAt: now, updatedAt: now, clientUpdatedAt: now });
    const [tpl] = await t.db.select().from(schema.workoutTemplate).where(eq(schema.workoutTemplate.userId, a.id));
    await t.db.insert(schema.templateExercise).values({ id: uuid(), userId: a.id, templateId: tpl.id, exerciseId: exFormula, position: 0, setCount: 3, createdAt: now, updatedAt: now, clientUpdatedAt: now });
    await t.db.insert(schema.userExercisePref).values({ id: uuid(), userId: a.id, exerciseId: exFormula, weightUnit: "lb", note: "-note starting with minus", createdAt: now, updatedAt: now, clientUpdatedAt: now });
    await t.db.insert(schema.account).values({
      id: uuid(),
      accountId: "SECRET-ACCOUNT-ID",
      providerId: "google",
      userId: a.id,
      accessToken: "SECRET-ACCESS-TOKEN",
      refreshToken: "SECRET-REFRESH-TOKEN",
      idToken: "SECRET-ID-TOKEN",
      password: "SECRET-PASSWORD-HASH",
      scope: "SECRET-SCOPE",
      createdAt: now,
      updatedAt: now,
    });
    const [sess] = await t.db.select().from(schema.session).where(eq(schema.session.userId, a.id));
    sessionToken = sess.token;
    sessionIp = sess.ipAddress ?? "";

    // ---- B (ต้องไม่โผล่ใน ZIP ของ A) ----
    const bex = await seedExercise(t, b.id, { name: B_STRINGS[0] });
    const bplace = await seedPlace(t, b.id, B_STRINGS[1]);
    const bs = await seedSession(t, { id: b.id, placeId: bplace }, { localDate: "2026-11-02", exercises: [{ exerciseId: bex, name: B_STRINGS[0], sets: [{ weightKg: 321.5, reps: 3 }] }] });
    const bbody = await seedBody(t, b.id, { localDate: "2026-11-02", weightKg: 66.6, neckM: 0.5 });
    await t.db.insert(schema.workoutTemplate).values({ id: uuid(), userId: b.id, name: B_STRINGS[3], createdAt: now, updatedAt: now, clientUpdatedAt: now });
    await t.db.insert(schema.userExercisePref).values({ id: uuid(), userId: b.id, exerciseId: bex, note: B_STRINGS[2], createdAt: now, updatedAt: now, clientUpdatedAt: now });
    bIds.push(b.id, b.placeId, bex, bplace, bs, bbody);
    const bSets = await t.db.select().from(schema.setRecord).where(eq(schema.setRecord.userId, b.id));
    bIds.push(...bSets.map((s) => s.id));

    files = await zipOf(await get(a));
  });

  it("A's ZIP has none of B's ids, strings or email", () => {
    const all = Object.keys(files).map((k) => text(files, k)).join("\n");
    for (const needle of [...B_STRINGS, ...bIds, "export-b@example.com", "66.6", "321.5"]) expect(all, needle).not.toContain(needle);
    // และของ A อยู่ครบ
    expect(all).toContain("export-a@example.com");
    expect(table(files, "user").rows).toHaveLength(1);
  });

  it("contains no secrets: tokens, passwords, scope, provider account id, session token or IP", () => {
    const all = Object.keys(files).map((k) => text(files, k)).join("\n");
    for (const needle of ["SECRET-ACCESS-TOKEN", "SECRET-REFRESH-TOKEN", "SECRET-ID-TOKEN", "SECRET-PASSWORD-HASH", "SECRET-SCOPE", "SECRET-ACCOUNT-ID", sessionToken]) {
      expect(all, needle).not.toContain(needle);
    }
    expect(sessionToken.length).toBeGreaterThan(10);
    if (sessionIp) expect(all).not.toContain(sessionIp);
    const acc = table(files, "account");
    expect(acc.head).toEqual(["provider_id", "created_at"]);
    expect(acc.rows.some((r) => r.provider_id === "google")).toBe(true);
    for (const f of ["session.csv", "app_admin.csv", "verification.csv", "invite_code.csv"]) expect(files[f]).toBeUndefined();
  });

  it("every CSV: BOM + CRLF + same field count per row; header = DB column names", () => {
    for (const spec of EXPORT_TABLES) {
      const raw = files[`${spec.name}.csv`];
      expect([...raw.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const rows = parseCsv(text(files, `${spec.name}.csv`));
      expect(rows[0]).toEqual([...spec.columns, ...(spec.extra ?? [])]);
      for (const r of rows) expect(r.length, spec.name).toBe(rows[0].length);
      const body = text(files, `${spec.name}.csv`);
      expect(/[^\r]\n/.test(body.replace(/"(?:[^"]|"")*"/g, '""')), `${spec.name} has bare LF outside quotes`).toBe(false);
    }
  });

  it("formula-looking text is neutralised with a leading apostrophe (also for names starting with '-')", () => {
    const ex = table(files, "exercise").rows.find((r) => r.id === exFormula);
    expect(ex?.name).toBe(`'=HYPERLINK("http://evil","x")`);
    expect(table(files, "session_exercise").rows.some((r) => r.exercise_name === `'=HYPERLINK("http://evil","x")`)).toBe(true);
    expect(table(files, "user_exercise_pref").rows[0].note).toBe("'-note starting with minus");
    expect(table(files, "workout_template").rows[0].name).toBe("Push, day"); // มี , → ครอบ " เท่านั้น
    // ไม่มีเซลล์ใดในข้อความขึ้นต้นด้วยตัวกระตุ้นสูตรโดยไม่มี '
    for (const spec of EXPORT_TABLES) {
      for (const row of table(files, spec.name).raw) for (const cell of row) expect(/^[=+@\t\r\n＝＋＠]/.test(cell) || /^[-－]/.test(cell) && !/^-?\d/.test(cell), `${spec.name}: ${cell}`).toBe(false);
    }
  });

  it("units: SI + input + unit columns and UTC instants; local_date kept", () => {
    const sets = table(files, "set_record").rows;
    const lb = sets.find((r) => r.weight_unit === "lb");
    expect(lb).toMatchObject({ weight_kg: "100.5", weight_input: "221.56", weight_unit: "lb", reps: "5", set_kind: "normal" });
    expect(lb?.completed_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const ws = table(files, "workout_session").rows[0];
    expect(ws.started_at).toMatch(/Z$/);
    expect(ws.local_date).toMatch(/^2026-11-0\d$/);
    expect(ws.time_zone).toBe("Asia/Bangkok");
  });

  it("set_record has helper columns (session_id, local_date, exercise_id, exercise_name) at the end", () => {
    const { head, rows } = table(files, "set_record");
    expect(head.slice(-4)).toEqual(["session_id", "local_date", "exercise_id", "exercise_name"]);
    const r = rows.find((x) => x.weight_unit === "lb");
    expect(r?.local_date).toBe("2026-11-02");
    expect(r?.exercise_id).toBe(exFormula);
    expect(r?.exercise_name).toBe(`'=HYPERLINK("http://evil","x")`);
    const sessions = new Set(table(files, "workout_session").rows.map((x) => x.id));
    for (const x of rows) expect(sessions.has(x.session_id)).toBe(true);
  });

  it("tombstones (E4): deleted rows are omitted, except places/exercises still referenced (with deleted_at)", () => {
    const sessions = table(files, "workout_session").rows.map((r) => r.id);
    expect(sessions).not.toContain(deletedSessionId);
    expect(sessions).toHaveLength(2);
    // เซ็ตที่ลบ (77×7) และของเซสชันที่ลบ (55.55) ไม่ถูกส่ง
    const kgs = table(files, "set_record").rows.map((r) => r.weight_kg);
    expect(kgs).not.toContain("77");
    expect(kgs).not.toContain("55.55");
    expect(kgs).toContain("20"); // warmup ยังส่ง (เป็นข้อมูลผู้ใช้)
    const exs = table(files, "exercise");
    expect(exs.head).toContain("deleted_at");
    const byId = new Map(exs.rows.map((r) => [r.id, r]));
    expect(byId.get(exUsedDeleted.id)?.deleted_at).toMatch(/Z$/); // ยังถูกอ้างจากประวัติ
    expect(byId.has(exUnusedDeleted.id)).toBe(false);
    expect(byId.has(exOnlyDeletedRef.id)).toBe(false); // อ้างโดยแถวที่ลบเท่านั้น
    expect(byId.get(exFormula)?.deleted_at).toBe("");
    const pls = new Map(table(files, "place").rows.map((r) => [r.id, r]));
    expect(pls.get(placeUsedDeleted.id as string)?.deleted_at).toMatch(/Z$/);
    expect(pls.has(placeUnusedDeleted.id as string)).toBe(false);
    expect(pls.get(a.placeId)?.deleted_at).toBe("");
    // ตารางอื่นไม่มีคอลัมน์ deleted_at และไม่มีแถวที่ลบ
    expect(table(files, "body_entry").head).not.toContain("deleted_at");
    expect(table(files, "body_entry").rows.map((r) => r.weight_kg)).not.toContain("99");
  });

  it("body entries include neck measurement (R4.1 D2) and visceral fat", () => {
    const entry = table(files, "body_entry").rows.find((r) => r.weight_kg === "80.25");
    expect(entry).toMatchObject({ body_fat_pct: "21.5", visceral_fat: "7", weight_unit: "kg" });
    const m = table(files, "body_measurement").rows;
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ site: "neck", value_m: "0.385", value_input: "38.5", value_unit: "cm", body_entry_id: entry?.id });
  });

  it("profile goals are a pipe list; consent record present; template and pref exported", () => {
    expect(table(files, "profile").rows[0]).toMatchObject({ goals: "fitter", weight_unit: "kg" });
    expect(table(files, "consent_record").rows).toHaveLength(1);
    expect(table(files, "template_exercise").rows).toHaveLength(1);
    expect(table(files, "user_exercise_pref").rows).toHaveLength(1);
  });

  it("README.txt (TH+EN, BOM) lists every file and its row count equals the CSV", () => {
    const readme = text(files, "README.txt");
    expect(readme.startsWith("﻿")).toBe(true);
    expect(readme).toContain("== ภาษาไทย ==");
    expect(readme).toContain("== English ==");
    expect(readme).toMatch(/Exported at \(UTC\): \d{4}-\d{2}-\d{2}T/);
    expect(readme).not.toContain("export-a@example.com");
    for (const spec of EXPORT_TABLES) {
      const n = table(files, spec.name).rows.length;
      expect(readme, spec.name).toContain(`${spec.name}.csv  (${n})`);
    }
  });
});

describe("rate limit, cleanup and streaming", () => {
  it("6th request in an hour gets 429 with Retry-After; first 5 succeed; other users unaffected", async () => {
    const u = await readyUser(t, "export-rate@example.com", routes);
    const other = await readyUser(t, "export-rate-other@example.com", routes);
    for (let i = 0; i < 5; i++) {
      const res = await get(u);
      expect(res.status, `request ${i + 1}`).toBe(200);
      await res.body?.cancel();
    }
    const blocked = await get(u);
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).code).toBe("too_many_requests");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(blocked.headers.get("cache-control")).toContain("no-store");
    const ok = await get(other);
    expect(ok.status).toBe(200);
    await ok.body?.cancel();
  });

  it("deleting the account clears the export throttle key; other users' keys remain", async () => {
    const u = await readyUser(t, "export-del@example.com", routes);
    const keep = await readyUser(t, "export-keep@example.com", routes);
    await (await get(u)).arrayBuffer();
    await (await get(keep)).arrayBuffer();
    const keys = async () => (await t.db.select().from(schema.authThrottle)).map((r) => r.key);
    expect(await keys()).toContain(exportKey(u.id));
    expect((await meDelete(req("DELETE", "/api/me", u.c))).status).toBe(200);
    const after = await keys();
    expect(after).not.toContain(exportKey(u.id));
    expect(after).toContain(exportKey(keep.id));
  });

  it("small batches give the same files as one big batch (keyset pagination across batches)", async () => {
    const u = await readyUser(t, "export-batch@example.com", routes);
    const ex = await seedExercise(t, u.id, { name: "Batch ex" });
    for (let i = 0; i < 12; i++) {
      await seedSession(t, u, { localDate: `2026-10-${String(i + 1).padStart(2, "0")}`, exercises: [{ exerciseId: ex, sets: Array.from({ length: 7 }, (_, k) => ({ weightKg: 50 + k, reps: 5 + k })) }] });
    }
    const read = async (batchRows: number) => {
      const chunks: Uint8Array[] = [];
      const reader = createExportStream(t.db as never, u.id, new Date("2026-12-07T00:00:00.000Z"), { batchRows }).getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      return unzipSync(Uint8Array.from(chunks.flatMap((c) => [...c])));
    };
    const small = await read(5);
    const big = await read(5000);
    expect(Object.keys(small).sort()).toEqual(Object.keys(big).sort());
    for (const k of Object.keys(big)) expect(dec.decode(small[k]), k).toBe(dec.decode(big[k]));
    expect(parseCsv(dec.decode(big["set_record.csv"])).length - 1).toBe(84);
    expect(parseCsv(dec.decode(big["workout_session.csv"])).length - 1).toBe(12);
  });

  it("a reader that stops reading without cancelling is dropped after the stall timeout (transaction released)", async () => {
    const u = await readyUser(t, "export-stall@example.com", routes);
    const ex = await seedExercise(t, u.id, { name: "Stall ex" });
    for (let i = 0; i < 6; i++) await seedSession(t, u, { localDate: `2026-08-${String(i + 1).padStart(2, "0")}`, exercises: [{ exerciseId: ex, sets: [{ weightKg: 50, reps: 5 }] }] });
    const stream = createExportStream(t.db as never, u.id, new Date(), { batchRows: 1, stallMs: 50 });
    const reader = stream.getReader();
    await reader.read(); // อ่านครั้งเดียวแล้วนิ่ง
    await new Promise((r) => setTimeout(r, 400));
    const rows = await t.db.select().from(schema.user).where(eq(schema.user.id, u.id)); // ต้องไม่ค้างรอ transaction
    expect(rows).toHaveLength(1);
    await expect(
      (async () => {
        for (;;) if ((await reader.read()).done) return;
      })(),
    ).rejects.toThrow();
  });

  it("cancelling the stream mid-way ends the read-only transaction (database stays usable)", async () => {
    const u = await readyUser(t, "export-cancel@example.com", routes);
    const ex = await seedExercise(t, u.id, { name: "Cancel ex" });
    for (let i = 0; i < 10; i++) await seedSession(t, u, { localDate: `2026-09-${String(i + 1).padStart(2, "0")}`, exercises: [{ exerciseId: ex, sets: [{ weightKg: 50, reps: 5 }] }] });
    const stream = createExportStream(t.db as never, u.id, new Date(), { batchRows: 1 });
    const reader = stream.getReader();
    await reader.read();
    await reader.cancel();
    // transaction ต้องปล่อยแล้ว: คำสั่งถัดไปทำได้ทันที
    const rows = await t.db.select().from(schema.user).where(eq(schema.user.id, u.id));
    expect(rows).toHaveLength(1);
  });
});
