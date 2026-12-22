import { expect, test } from "@playwright/test";
import type { ClaimReview } from "../lib/api";
import { chargeSources, corrections, createDraft, sameValue, setPath, withCharges } from "../lib/claim-draft";

const charge = (description: string, amount = "10.00") => ({ description, amount });
const [A, B, C] = ["A", "B", "C"].map((name) => charge(name));
const draft = (...line_items: unknown[]) => createDraft({ identity: { patient_name: "Synthetic" }, itemized_bill: { bill_number: "B-1", line_items } });
const review = (charge_sources?: Array<number | null> | null) => ({ charge_sources }) as ClaimReview;

test.describe("editing a claim", () => {
  test.skip(({ isMobile }) => isMobile, "These functions do not depend on the screen.");

  test("saved charge sources are used, even where contents changed", () => {
    expect(chargeSources(review([1, null]), draft(A, B), draft({ ...B, amount: "12.00" }, C))).toEqual([1, null]);
  });

  test("older reviews are matched by content and never guessed", () => {
    expect(chargeSources(review(), draft(A, B), draft(A, B))).toEqual([0, 1]);
    expect(chargeSources(review(null), draft(A, B), draft(B, C))).toEqual([1, null]);
    expect(chargeSources(review(), draft(A, A, B), draft(A, B, A, A))).toEqual([0, 2, 1, null]);
    expect(chargeSources(review(), draft(A, B), draft(A, { ...B, amount: "12.00" }))).toEqual([0, null]);
  });

  test("only changed fields are sent, and undoing a change sends nothing", () => {
    const original = draft(A, B);
    const edited = setPath(original, ["itemized_bill", "bill_number"], "B-2");
    expect(corrections(original, edited)).toEqual({ itemized_bill: { bill_number: "B-2" } });
    expect(corrections(original, setPath(edited, ["itemized_bill", "bill_number"], "B-1"))).toEqual({});
    expect(corrections(original, withCharges(original, [B]))).toEqual({ itemized_bill: { line_items: [B] } });
  });

  test("an edit copies only the path to the changed value", () => {
    const original = draft(A, B);
    const edited = setPath(original, ["itemized_bill", "line_items", "1", "amount"], "12.00");
    const lines = (value: typeof original) => value.itemized_bill.line_items as unknown[];
    expect(lines(edited)[1]).toEqual({ ...B, amount: "12.00" });
    expect(lines(original)[1]).toEqual(B);
    expect(lines(edited)[0]).toBe(lines(original)[0]);
    expect(edited.identity).toBe(original.identity);
    expect(sameValue(original, edited)).toBe(false);
    expect(sameValue(original, structuredClone(original))).toBe(true);
  });
});
