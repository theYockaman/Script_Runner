import { describe, expect, it } from "vitest";
import { href, parseRoute } from "../src/shell/router.js";

describe("parseRoute", () => {
  it("matches the home route with or without a slash", () => {
    expect(parseRoute("")).toEqual({ name: "home", params: {} });
    expect(parseRoute("#/")).toEqual({ name: "home", params: {} });
  });

  it("matches static and param routes", () => {
    expect(parseRoute("#/scripts")).toEqual({ name: "scripts", params: {} });
    expect(parseRoute("#/scripts/")).toEqual({ name: "scripts", params: {} });
    expect(parseRoute("#/scripts/42")).toEqual({ name: "script", params: { id: "42" } });
  });

  it("returns null for unknown paths", () => {
    expect(parseRoute("#/nope")).toBeNull();
    expect(parseRoute("#/scripts/1/extra")).toBeNull();
  });
});

describe("href", () => {
  it("fills params and round-trips through parseRoute", () => {
    expect(href("home")).toBe("#/");
    expect(href("script", { id: "a b" })).toBe("#/scripts/a%20b");
    expect(parseRoute(href("script", { id: "a b" }))).toEqual({ name: "script", params: { id: "a b" } });
  });
});
