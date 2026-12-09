import { expect, it } from "vitest";
import { validOperationAccountKeyword } from "./operation-account-api";

it.each(["", " ", "%_;+", "例", "😀".repeat(50), "explicit\uFFFD", "\t"])(
  "preserves a valid literal keyword (%s)",
  (value) => expect(validOperationAccountKeyword(value)).toBe(true),
);

it.each(["\u0000", "a\uD800", "\uDFFFb", "😀".repeat(51), "x".repeat(51)])(
  "rejects malformed or overlong input before serialization (%s)",
  (value) => expect(validOperationAccountKeyword(value)).toBe(false),
);
