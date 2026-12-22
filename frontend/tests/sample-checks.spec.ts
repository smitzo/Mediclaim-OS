import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { ReviewUpdate } from "../lib/api";
import { createSampleSource } from "../lib/claims-source";
import { approvalProblem, findProblems } from "../lib/sample-checks";

type Case = { name: string; data: Record<string, unknown>; findings: Array<[string, string[]]>; approval: string };
const { cases } = JSON.parse(readFileSync(path.join(__dirname, "../../evaluation/validation_cases.json"), "utf8")) as { cases: Case[] };

test.skip(({ isMobile }) => isMobile, "These rules do not depend on the screen.");

for (const { name, data, findings, approval } of cases) {
  test(`same answer as the API: ${name}`, () => {
    const found = findProblems(data);
    const sorted = (list: unknown[]) => list.map((item) => JSON.stringify(item)).sort();
    expect(sorted(found.map(({ code, fields }) => [code, fields]))).toEqual(sorted(findings));
    const outcome = !approvalProblem(found, [], "") ? "allowed" : !approvalProblem(found, found.map(({ id }) => id), "Checked.") ? "acknowledge" : "blocked";
    expect(outcome).toBe(approval);
  });
}

test("the demo refuses the reviews that the API refuses", async () => {
  const source = createSampleSource(new Date(2026, 11, 22, 12));
  const save = (jobId: string, version: number, update: Partial<ReviewUpdate>) => source.saveReview(jobId, {
    status: "approved", notes: "", corrected_data: {}, acknowledged_findings: [], expected_version: version, result_version: 1, ...update,
  });
  const job = "demo-mira-nair";
  const bill = (await source.result(job)).extracted_data.itemized_bill as { line_items: unknown[] };
  const add = (amount: string | null) => ({ itemized_bill: { ...bill, line_items: [...bill.line_items, { description: "Ambulance", amount }] } });
  await expect(save(job, 0, {})).rejects.toThrow("Correct the missing or conflicting values");
  await expect(save(job, 0, { status: "corrected" })).rejects.toThrow("Corrected status requires field corrections.");
  await expect(save(job, 0, { status: "corrected", corrected_data: add(null) })).rejects.toThrow("Corrections do not match the result schema.");
  expect((await save(job, 0, { corrected_data: add("1500") })).status).toBe("approved");
  await expect(save(job, 1, { status: "rejected" })).rejects.toThrow("Reopen a completed review");
});
