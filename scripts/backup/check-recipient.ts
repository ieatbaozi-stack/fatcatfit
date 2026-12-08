// ตรวจว่ามี age public key จริง (ไม่ใช่ placeholder) — workflow เรียกเป็นขั้นแรกเพื่อล้มเร็วก่อนติดตั้งอะไร
import { failureMessage, loadRecipient } from "./lib";

try {
  loadRecipient(process.env);
  console.log("age recipient ok");
} catch (e) {
  console.error(`backup blocked: ${failureMessage(e, [])}`);
  process.exit(1);
}
