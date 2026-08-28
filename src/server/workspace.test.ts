import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveInside } from "./workspace.js";

describe("resolveInside", () => {
  const root = path.resolve("/tmp/pi-workspace-test");

  it("resolves a project-relative path", () => {
    expect(resolveInside(root, "data/sample.csv")).toBe(path.join(root, "data", "sample.csv"));
  });

  it("rejects parent traversal", () => {
    expect(() => resolveInside(root, "../../etc/passwd")).toThrow(/esce dal workspace/);
  });

  it("normalizes Windows separators", () => {
    expect(resolveInside(root, "data\\sample.csv")).toBe(path.join(root, "data", "sample.csv"));
  });
});
