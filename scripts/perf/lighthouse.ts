// เกต Lighthouse (R6 D8): build production แยกโฟลเดอร์ → หลังบ้านจำลอง (PGlite) → next start พอร์ต PERF_PORT (ค่าเริ่ม 3100)
// → สร้างผู้ใช้ทดสอบผ่านด่านจริง (โค้ดเชิญ → OTP จากเมลปลอม → ยินยอม → แบบสอบถาม) + ข้อมูลตัวอย่างผ่าน /api/sync/push → lhci autorun
// ไม่ต่ออินเทอร์เน็ต ไม่แตะฐานจริง · ใช้พอร์ตและโฟลเดอร์ build คนละชุดกับ e2e จึงรันขนานกันได้ · อ่าน tests/e2e/support อย่างเดียว
//   npm run perf:lighthouse            (build ใหม่)
//   npm run perf:lighthouse -- --skip-build   (ใช้ build เดิมใน .next-perf)
// ถ้า lhci หา Chrome ไม่เจอ ตั้ง CHROME_PATH

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { onboardingPayload } from "../../tests/e2e/support/auth";
import { E2E_CTRL_PORT, E2E_PG_PORT, E2E_SMTP_PORT, PERF_PORT } from "./ports";

const root = path.resolve(import.meta.dirname, "../..");
const DIST = ".next-perf";
const BASE = `http://localhost:${PERF_PORT}`;
const CTRL = `http://127.0.0.1:${E2E_CTRL_PORT}`;
const children: ChildProcess[] = [];
const generated = path.join(root, DIST, "perf-backend.mts");

const node = process.execPath;
const nextBin = path.join(root, "node_modules/next/dist/bin/next");
const tsxCli = path.join(root, "node_modules/tsx/dist/cli.mjs");
const lhciCli = path.join(root, "node_modules/@lhci/cli/src/cli.js");

function kill(child: ChildProcess) {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

function runSync(label: string, args: string[], env: NodeJS.ProcessEnv) {
  const r = spawnSync(node, args, { cwd: root, env, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${label} ล้มเหลว (exit ${r.status})`);
}

async function waitFor(url: string, ms: number, proc?: ChildProcess) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      if ((await fetch(url)).status < 500) return;
    } catch {
      // ยังไม่ขึ้น
    }
    if (proc && proc.exitCode !== null) throw new Error(`โปรเซสที่รอ ${url} จบก่อนพร้อม (exit ${proc.exitCode})`);
    if (Date.now() > end) throw new Error(`รอ ${url} ไม่ขึ้นภายใน ${ms / 1000}s`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** หลังบ้านของ e2e ใช้พอร์ตตายตัว → สร้างสำเนาที่ชี้พอร์ตของเกตนี้ (แปลงเฉพาะ path ของ import) ไว้ใน .next-perf แล้วลบทิ้ง */
function writeBackendCopy() {
  const src = readFileSync(path.join(root, "tests/e2e/support/backend.ts"), "utf8");
  const out = src
    .replaceAll('"../../../src/', '"../src/')
    .replaceAll('"../../../scripts/', '"../scripts/')
    .replace('"./ports"', '"../scripts/perf/ports"');
  if (out === src) throw new Error("แปลงสำเนาหลังบ้านไม่สำเร็จ (โครงไฟล์ backend.ts เปลี่ยน?)");
  writeFileSync(generated, out);
}

async function ctrl<T>(p: string, body?: unknown): Promise<T> {
  const res = await fetch(`${CTRL}${p}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(`ctrl ${p}: ${json.error ?? res.status}`);
  return json;
}

type Jar = Map<string, string>;
function remember(jar: Jar, res: Response) {
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(";");
    const i = pair!.indexOf("=");
    jar.set(pair!.slice(0, i).trim(), pair!.slice(i + 1).trim());
  }
}

/** เหมือน signUp() ของ tests/e2e/support/auth.ts (ผ่านด่านจริงทุกขั้น) แต่ใช้ fetch และพอร์ตของเกตนี้ */
async function seedUser(): Promise<string> {
  const email = `perf-${Date.now().toString(36)}@example.com`;
  const jar: Jar = new Map();
  const headers = (extra: Record<string, string> = {}) => ({
    "content-type": "application/json",
    origin: BASE,
    "x-forwarded-for": "10.77.0.1",
    cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
    ...extra,
  });
  const post = async (p: string, body: unknown) => {
    const res = await fetch(`${BASE}${p}`, { method: "POST", headers: headers(), body: JSON.stringify(body) });
    remember(jar, res);
    if (!res.ok) throw new Error(`POST ${p} → ${res.status} ${(await res.text()).slice(0, 300)}`);
    return res;
  };
  const get = async (p: string) => {
    const res = await fetch(`${BASE}${p}`, { headers: headers() });
    if (!res.ok) throw new Error(`GET ${p} → ${res.status}`);
    return res.json() as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  const { display } = await ctrl<{ display: string }>("/invite", {});
  await post("/api/invite/check", { code: display });
  const since = Date.now();
  await post("/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });
  let otp: string | undefined;
  for (let i = 0; i < 30 && !otp; i++) {
    const mails = await ctrl<{ text: string; at: number }[]>(`/mail?to=${encodeURIComponent(email)}`);
    otp = /\b(\d{6})\b/.exec(mails.filter((m) => m.at >= since).at(-1)?.text ?? "")?.[1];
    if (!otp) await new Promise((r) => setTimeout(r, 300));
  }
  if (!otp) throw new Error("ไม่ได้รับเมล OTP");
  await post("/api/auth/sign-in/email-otp", { email, otp });
  const me = await get("/api/me");
  await post("/api/consent", { noticeVersion: me.noticeVersion, locale: "th" });
  await post("/api/onboarding", onboardingPayload("th"));

  // ข้อมูลตัวอย่าง: น้ำหนัก 12 สัปดาห์ + 12 เซสชัน (2 ท่า) ให้หน้า /progress มีกราฟจริง · ผ่าน /api/sync/push เหมือนแอป
  const boot = await get("/api/bootstrap");
  const placeId = (boot.places as { id: string; archived_at: string | null }[]).find((p) => !p.archived_at)!.id;
  const ex = await ctrl<{ rows: { id: string }[] }>("/sql", {
    sql: "select id from exercise where owner_user_id is null and source_ref in ('Barbell_Bench_Press_-_Medium_Grip','Barbell_Squat') order by source_ref",
    params: [],
  });
  if (ex.rows.length !== 2) throw new Error("ไม่พบท่าตัวอย่างในคลัง");
  const DAY = 86_400_000;
  const bkk = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);
  const ops: unknown[] = [];
  const op = (entity: string, id: string, data: unknown, at: number) => ({ op_id: randomUUID(), entity, id, action: "upsert", data, client_updated_at: new Date(at).toISOString() });
  for (let w = 1; w <= 12; w++) {
    const day = bkk(Date.now() - w * 7 * DAY);
    ops.push(op("body_entry", randomUUID(), { measured_at: `${day}T03:00:00.000Z`, local_date: day, weight_input: 70 - w * 0.2, weight_unit: "kg", body_fat_pct: null, muscle_input: null }, Date.now()));
    const start = Date.parse(`${day}T03:00:00.000Z`);
    const sid = randomUUID();
    ops.push(op("workout_session", sid, { place_id: placeId, started_at: new Date(start).toISOString(), ended_at: new Date(start + 45 * 60_000).toISOString(), local_date: day, time_zone: "Asia/Bangkok" }, Date.now()));
    ex.rows.forEach((e, pos) => {
      const seId = randomUUID();
      ops.push(op("session_exercise", seId, { session_id: sid, exercise_id: e.id, position: pos }, Date.now()));
      for (let i = 0; i < 3; i++) {
        ops.push(
          op("set_record", randomUUID(), {
            session_exercise_id: seId, position: i, set_kind: "normal", completed_at: new Date(start + (i + 1) * 60_000).toISOString(),
            weight_input: 40 + (12 - w) * 1.25, weight_unit: "kg", reps: 8, duration_s: null, distance_input: null, distance_unit: null, speed_input: null, speed_unit: null, incline_pct: null,
          }, Date.now()),
        );
      }
    });
  }
  // ขีดจำกัดของ API = 100 ops ต่อครั้ง (PUSH_LIMITS.maxOps) — ส่งทีละ 40 (เรียงตามลำดับพ่อก่อนลูกอยู่แล้ว)
  for (let i = 0; i < ops.length; i += 40) {
    const res = await post("/api/sync/push", { v: 1, ops: ops.slice(i, i + 40) });
    const results = ((await res.json()) as { results: { status: string }[] }).results;
    if (!results.every((r) => r.status === "applied")) throw new Error("ข้อมูลตัวอย่างบางรายการถูกปฏิเสธ");
  }

  jar.set("NEXT_LOCALE", "th");
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function main() {
  const skipBuild = process.argv.includes("--skip-build");
  const env: NodeJS.ProcessEnv = { ...process.env, NEXT_DIST_DIR: DIST, NEXT_TELEMETRY_DISABLED: "1" };

  if (!skipBuild || !existsSync(path.join(root, DIST, "BUILD_ID"))) {
    console.log("== build production →", DIST);
    runSync("next build", [nextBin, "build"], env);
  }

  console.log("== เริ่มหลังบ้านจำลอง + next start :" + PERF_PORT);
  writeBackendCopy();
  const backend = spawn(node, [tsxCli, generated], { cwd: root, env, stdio: ["ignore", "ignore", "inherit"] });
  children.push(backend);
  await waitFor(`${CTRL}/ready`, 90_000, backend);

  const appEnv: NodeJS.ProcessEnv = {
    ...env,
    DATABASE_URL: `postgresql://e2e:e2e@127.0.0.1:${E2E_PG_PORT}/postgres?sslmode=disable`,
    BETTER_AUTH_SECRET: "e2e-only-secret-not-used-anywhere-else-000",
    BETTER_AUTH_URL: BASE,
    EMAIL_TRANSPORT: "smtp",
    EMAIL_FROM: "Fat Cat Fit <noreply@example.com>",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(E2E_SMTP_PORT),
    SMTP_USER: "e2e",
    SMTP_PASS: "e2e",
    PRIVACY_CONTROLLER_NAME: "Example Controller",
    PRIVACY_CONTACT_EMAIL: "privacy@example.com",
    OTP_DAILY_CAP: "5000",
  };
  const app = spawn(node, [nextBin, "start", "-p", String(PERF_PORT)], { cwd: root, env: appEnv, stdio: ["ignore", "ignore", "inherit"] });
  children.push(app);
  await waitFor(`${BASE}/manifest.webmanifest`, 120_000, app);

  console.log("== สร้างผู้ใช้ทดสอบ + ข้อมูลตัวอย่าง");
  const cookie = await seedUser();

  console.log("== lhci autorun (3 หน้า × 3 รอบ)");
  const lh = spawnSync(node, [lhciCli, "autorun", "--config=lighthouserc.cjs"], {
    cwd: root,
    env: { ...env, PERF_PORT: String(PERF_PORT), LHCI_COOKIE: cookie },
    stdio: "inherit",
  });
  process.exitCode = lh.status ?? 1;
}

main()
  .catch((e) => {
    console.error(`perf:lighthouse ล้มเหลว: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const c of children) kill(c);
    await rm(generated, { force: true });
  });
