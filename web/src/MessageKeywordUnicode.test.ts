import { expect, it } from "vitest";
import { defaultMessageQuery, messageQueryBody } from "./message-query";

it.each(["\uD800", "\uDFFF", "a\uD800b", "\uDFFF\uD800", "🙂\uD800"])(
  "rejects a keyword with an isolated surrogate (%s)",
  (keyword) => {
    try {
      messageQueryBody({ ...defaultMessageQuery(), keyword });
    } catch (error) {
      expect((error as { code: string }).code).toBe("invalid_message_keyword");
      return;
    }
    throw new Error("expected the keyword to be rejected before serialization");
  },
);

it.each(["", "e\u0301", "中文", "🙂", "\uFFFD", "\uD800\uDFFF", " \t%_ "])(
  "retains every scalar in a valid literal keyword (%s)",
  (keyword) => {
    expect(messageQueryBody({ ...defaultMessageQuery(), keyword }).keyword).toBe(keyword);
  },
);
