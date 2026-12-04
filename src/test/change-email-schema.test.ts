import { describe, expect, it } from "vitest";
import { changeEmailSchema } from "@/lib/account-schema";

describe("changeEmailSchema", () => {
  const schema = changeEmailSchema("admin@example.test");

  it("normalizes the new email to lowercase", () => {
    const parsed = schema.parse({ email: "  New@Example.TEST ", currentPassword: "pw" });
    expect(parsed.email).toBe("new@example.test");
  });

  it.each([
    ["an invalid email", { email: "nope", currentPassword: "pw" }],
    ["the current email", { email: "ADMIN@example.test", currentPassword: "pw" }],
    ["a missing password", { email: "new@example.test", currentPassword: "" }],
  ])("rejects %s", (_name, values) => {
    expect(schema.safeParse(values).success).toBe(false);
  });
});
