import { timingSafeEqual } from "node:crypto";

export function passwordOk(header: string | undefined): boolean {
  const expected = process.env.APP_PASSWORD || "";
  if (!expected) return true;
  const got = header || "";
  const left = Buffer.from(got);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
