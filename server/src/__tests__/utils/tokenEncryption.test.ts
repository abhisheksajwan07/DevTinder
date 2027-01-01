import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptOAuthToken,
  encryptOAuthToken,
} from "../../utils/tokenEncryption.js";
import { AppError } from "../../utils/AppError.js";

function encryptWithDifferentKey(plaintext: string): string {
  const otherKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", otherKey, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

describe("tokenEncryption", () => {
  it("round-trips encrypted tokens with the current key", () => {
    const token = "gho_example_token_123456";
    const encrypted = encryptOAuthToken(token);

    expect(encrypted).not.toBe(token);
    expect(decryptOAuthToken(encrypted)).toBe(token);
  });

  it("throws OAUTH_TOKEN_DECRYPT_FAILED when encrypted with a different key", () => {
    const encryptedWithOldKey = encryptWithDifferentKey("gho_old_azure_token");

    try {
      decryptOAuthToken(encryptedWithOldKey);
      expect.unreachable("Expected decryptOAuthToken to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe("OAUTH_TOKEN_DECRYPT_FAILED");
      expect((err as AppError).statusCode).toBe(401);
    }
  });

  it("throws OAUTH_TOKEN_DECRYPT_FAILED for malformed three-part strings", () => {
    expect(() => decryptOAuthToken("iv::data")).toThrow(AppError);
    expect(() => decryptOAuthToken("nothex:nothex:nothex")).toThrow(AppError);
  });

  it("passes legacy plaintext tokens through unchanged", () => {
    expect(decryptOAuthToken("gho_legacy_plaintext")).toBe(
      "gho_legacy_plaintext",
    );
  });
});
