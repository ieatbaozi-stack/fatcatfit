import { describe, expect, it } from "vitest";
import { CSV_BOM, csvField, csvRow, formatNumber } from "./export-csv";

describe("csvField (RFC 4180 + OWASP formula guard)", () => {
  it("text is always quoted; numbers, booleans, dates and null are not", () => {
    expect(csvField("hello")).toBe('"hello"');
    expect(csvField("สวัสดี")).toBe('"สวัสดี"');
    expect(csvField("")).toBe('""');
    expect(csvField(null)).toBe("");
    expect(csvField(undefined)).toBe("");
    expect(csvField(true)).toBe("true");
    expect(csvField(false)).toBe("false");
  });
  it("quoting protects commas, semicolons, quotes, CR and LF; inner quotes are doubled", () => {
    expect(csvField("a,b")).toBe('"a,b"');
    // locale ที่ใช้ ; เป็นตัวคั่น จะไม่แยก `abc;=1+1` เป็นเซลล์ใหม่ที่ขึ้นต้นด้วย =
    expect(csvField("abc;=1+1")).toBe('"abc;=1+1"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField("line1\nline2")).toBe('"line1\nline2"');
    expect(csvField("line1\r\nline2")).toBe('"line1\r\nline2"');
    expect(csvField("a\rb")).toBe('"a\rb"');
  });
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx", "\nx", "＝1", "＋1", "－1", "＠x", '=HYPERLINK("http://x","y")', "-"])(
    "text starting with a formula trigger gets a leading apostrophe and is quoted: %j",
    (v) => {
      const out = csvField(v);
      expect(out.startsWith(`"'`)).toBe(true);
      expect(out.slice(2)).toBe(`${v.replace(/"/g, '""')}"`);
    },
  );
  it("formula characters not at the start are left alone (but still quoted)", () => {
    expect(csvField("a=1")).toBe('"a=1"');
    expect(csvField("x-y")).toBe('"x-y"');
    expect(csvField("1-2")).toBe('"1-2"');
  });
  it("numbers are never guarded (even negative) and keep a clean decimal form", () => {
    expect(csvField(-5)).toBe("-5");
    expect(csvField(99.79032140000001)).toBe("99.790321");
    expect(csvField(100)).toBe("100");
    expect(csvField(0.1 + 0.2)).toBe("0.3");
    expect(csvField(1e-9)).toBe("0");
    expect(csvField(123456789.123456789)).toBe("123456789.123457");
    expect(formatNumber(NaN)).toBe("");
    expect(formatNumber(Infinity)).toBe("");
  });
  it("dates are UTC ISO 8601; arrays are pipe separated and quoted", () => {
    expect(csvField(new Date("2026-12-07T01:02:03.456Z"))).toBe("2026-12-07T01:02:03.456Z");
    expect(csvField(["fitter", "stronger"])).toBe('"fitter|stronger"');
    expect(csvField(["=x"])).toBe("\"'=x\"");
  });
  it("rows end with CRLF and the BOM is U+FEFF", () => {
    expect(csvRow(["a", 1, null, "b,c"])).toBe('"a",1,,"b,c"\r\n');
    expect(CSV_BOM).toBe("﻿");
    expect(new TextEncoder().encode(CSV_BOM)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
  });
});
