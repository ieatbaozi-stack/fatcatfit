import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import th from "../../../messages/th.json";
import type { RejectedGroup } from "@/lib/offline/rejected";
import { copyText, describeRejected, type Translate } from "./rejected-format";

function translator(msgs: Record<string, unknown>): Translate {
  return (key, values) => {
    let cur: unknown = msgs;
    for (const part of key.split(".")) {
      cur = cur && typeof cur === "object" ? (cur as Record<string, unknown>)[part] : undefined;
    }
    let text = typeof cur === "string" ? cur : key;
    if (values) {
      for (const [k, v] of Object.entries(values)) {
        text = text.replaceAll(`{${k}}`, String(v));
      }
    }
    return text;
  };
}

const tTh = translator(th as unknown as Record<string, unknown>);
const tEn = translator(en as unknown as Record<string, unknown>);

describe("rejected-format R4 entities & clipboard privacy", () => {
  const secretTemplateId = "11111111-2222-4333-8444-555555555555";
  const secretEntryId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

  const groups: RejectedGroup[] = [
    {
      item: {
        op_id: "op-1",
        entity: "workout_template",
        id: secretTemplateId,
        action: "upsert",
        data: { name: "Secret Private Push Routine" },
        client_updated_at: "2026-12-02T01:00:00.000Z",
        code: "limit_reached",
        rejected_at: 1,
        display: { template_name: "Secret Private Push Routine", intent: "create" },
      },
      children: [],
      opIds: ["op-1"],
      reason: "limit_reached",
    },
    {
      item: {
        op_id: "op-2",
        entity: "template_exercise",
        id: "22222222-3333-4444-8555-666666666666",
        action: "upsert",
        data: { template_id: secretTemplateId, exercise_id: "ex-1", position: 0, set_count: 5 },
        client_updated_at: "2026-12-02T01:01:00.000Z",
        code: "parent_missing",
        rejected_at: 2,
        display: {
          template_name: "Secret Private Push Routine",
          exercise_name: "Bench Press",
          exercise_name_th: "เบนช์เพรส",
          intent: "create",
        },
      },
      children: [],
      opIds: ["op-2"],
      reason: "parent_missing",
    },
    {
      item: {
        op_id: "op-3",
        entity: "body_entry",
        id: secretEntryId,
        action: "upsert",
        data: {
          measured_at: "2026-12-02T01:02:00.000Z",
          local_date: "2026-12-02",
          weight_input: 88.75,
          weight_unit: "kg",
          body_fat_pct: 24.3,
          muscle_input: 31.4,
        },
        client_updated_at: "2026-12-02T01:02:00.000Z",
        code: "invalid",
        rejected_at: 3,
        display: { body_date: "2026-12-02", intent: "create" },
      },
      children: [],
      opIds: ["op-3"],
      reason: "invalid",
    },
    {
      item: {
        op_id: "op-4",
        entity: "body_measurement",
        id: "99999999-8888-4777-8666-555555555555",
        action: "upsert",
        data: {
          body_entry_id: secretEntryId,
          site: "waist",
          value_input: 91.25,
          value_unit: "cm",
        },
        client_updated_at: "2026-12-02T01:03:00.000Z",
        code: "invalid",
        rejected_at: 4,
        display: { body_date: "2026-12-02", body_site: "waist", intent: "edit" },
      },
      children: [],
      opIds: ["op-4"],
      reason: "invalid",
    },
  ];

  it("describes all 4 R4 entities cleanly in TH and EN without leaking numbers, template text, or UUIDs", () => {
    for (const [locale, t] of [
      ["th", tTh],
      ["en", tEn],
    ] as const) {
      const rows = groups.map((g) => describeRejected(g, t, locale));
      expect(rows[0].kind).toBe(locale === "th" ? "เทมเพลต" : "Template");
      expect(rows[1].kind).toBe(locale === "th" ? "ท่าในเทมเพลต" : "Template exercise");
      expect(rows[2].kind).toBe(locale === "th" ? "บันทึกร่างกาย" : "Body entry");
      expect(rows[3].kind).toBe(locale === "th" ? "สัดส่วนร่างกาย" : "Body measurement");

      const copied = copyText(groups, t, locale, "0.10.0");
      // Never leak template text, body composition/measurement numbers, or UUIDs
      expect(copied).not.toContain("Secret Private Push Routine");
      expect(copied).not.toContain("88.75");
      expect(copied).not.toContain("24.3");
      expect(copied).not.toContain("31.4");
      expect(copied).not.toContain("91.25");
      expect(copied).not.toContain(secretTemplateId);
      expect(copied).not.toContain(secretEntryId);
      expect(copied).not.toContain("22222222");
      expect(copied).not.toContain("99999999");
    }
  });
});
