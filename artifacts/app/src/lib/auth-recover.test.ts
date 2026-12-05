import { describe, it, expect } from "vitest";
import { isAuthError } from "./auth-recover";

describe("isAuthError", () => {
  it("spots expired/invalid logins", () => {
    expect(isAuthError({ code: "PGRST303", message: "JWT expired" })).toBe(true);
    expect(isAuthError({ code: "PGRST301", message: "x" })).toBe(true);
    expect(isAuthError({ message: "invalid JWT: unable to parse" })).toBe(true);
    expect(isAuthError({ status: 401 })).toBe(true);
  });
  it("leaves real network and data errors alone", () => {
    expect(isAuthError({ message: "TypeError: Failed to fetch" })).toBe(false);
    expect(isAuthError({ code: "42P01", message: "relation does not exist" })).toBe(false);
    expect(isAuthError(null)).toBe(false);
  });
});
