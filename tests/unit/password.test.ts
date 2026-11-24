import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/server/security/password";

describe("password hashing", () => {
  it("stores a salted hash and verifies only the original password", async () => {
    const encoded = await hashPassword("correct horse battery staple");
    expect(encoded).toMatch(/^\$2[aby]\$/);
    expect(encoded).not.toContain("correct horse");
    await expect(verifyPassword("correct horse battery staple", encoded)).resolves.toBe(true);
    await expect(verifyPassword("incorrect password", encoded)).resolves.toBe(false);
  });

  it("rejects hashing passwords exceeding 72 bytes limit", async () => {
    const overlyLongPassword = "a".repeat(73);
    await expect(hashPassword(overlyLongPassword)).rejects.toThrow("72-byte input limit");
  });

  it("returns false when verifying invalid or truncated passwords", async () => {
    const encoded = await hashPassword("valid-password-123");
    await expect(verifyPassword("valid-password-123", "invalid-hash-prefix")).resolves.toBe(false);
    await expect(verifyPassword("a".repeat(75), encoded)).resolves.toBe(false);
  });
});
