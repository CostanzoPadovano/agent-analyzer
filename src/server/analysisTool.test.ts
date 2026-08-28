import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AnalysisRunDetails } from "../shared/contracts.js";
import { createAnalysisTool, type AnalysisRuntimeState } from "./analysisTool.js";

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function runtime(): Promise<AnalysisRuntimeState> {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "pi-analysis-test-"));
  temporaryRoots.push(workspace);
  return {
    workspace,
    outputRoot: path.join(workspace, "runs"),
    environments: [{ id: "system", name: "Sistema", kind: "system", available: true }],
    selectedEnvironment: "system",
    setSelectedEnvironment() {},
  };
}

describe("run_analysis", () => {
  it("captures the final Python value as a JSON artifact", async () => {
    const tool = createAnalysisTool(await runtime());
    const result = await tool.execute(
      "test-python",
      { language: "python", code: '[{"sample": "A", "value": 7}]', title: "Python capture" },
      undefined,
      undefined,
      {} as never,
    );
    const details = result.details as AnalysisRunDetails;
    expect(details.status).toBe("completed");
    expect(details.artifacts.some((artifact) => artifact.name === "result.json")).toBe(true);
  });

  it("publishes files written explicitly by shell analyses", async () => {
    const tool = createAnalysisTool(await runtime());
    const result = await tool.execute(
      "test-shell",
      { language: "shell", code: 'printf "group,value\\nA,1\\nB,2\\n" > "$PI_ANALYSIS_OUTPUT_DIR/summary.csv"' },
      undefined,
      undefined,
      {} as never,
    );
    const details = result.details as AnalysisRunDetails;
    expect(details.status).toBe("completed");
    expect(details.artifacts).toEqual(expect.arrayContaining([expect.objectContaining({ name: "summary.csv", kind: "table" })]));
  });
});
