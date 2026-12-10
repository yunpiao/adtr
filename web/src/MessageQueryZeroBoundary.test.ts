import { expect, it } from "vitest";
import { ApiError } from "./api";
import { defaultMessageQuery, messageQueryBody } from "./message-query";

const end = "0001-01-02T00:00:00Z";

it.each([
  "0001-01-01T00:00",
  "0001-01-01T00:00:00Z",
  "0001-01-01T00:00:00.0Z",
  "0001-01-01T00:00:00.000000000Z",
])("does not send Go's zero-time sentinel as the explicit bound %s", (start) => {
  expect(() => messageQueryBody({ ...defaultMessageQuery(), start, end }))
    .toThrow(new ApiError("invalid_message_time"));
});

it("keeps explicitly nonzero nanoseconds distinct from omitted bounds", () => {
  const start = "0001-01-01T00:00:00.000000001Z";
  expect(messageQueryBody({ ...defaultMessageQuery(), start, end }))
    .toMatchObject({ start, end });
  const defaults = messageQueryBody(defaultMessageQuery());
  expect(defaults).not.toHaveProperty("start");
  expect(defaults).not.toHaveProperty("end");
});
