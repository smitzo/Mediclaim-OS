import type { ClaimReview } from "./api";
import { ClaimSection, claimSections, requiredFields } from "./claim-fields";
import { getRecord } from "./claim-format";

/** The sections of a claim while a person edits them. Never changed in place: see setPath. */
export type Draft = Record<ClaimSection, Record<string, unknown>>;
/** For each charge, the position of the extracted charge it came from; null when a person added it. */
export type ChargeSources = Array<number | null>;

/** Required fields are always present, so that a value the extraction missed can still be entered. */
export function createDraft(data: Record<string, unknown>): Draft {
  return Object.fromEntries(claimSections.map((section) => [section, {
    ...Object.fromEntries(requiredFields[section].map((name) => [name, name === "line_items" ? [] : null])), ...getRecord(data[section]),
  }])) as Draft;
}

export const chargesOf = (draft: Draft): unknown[] => Array.isArray(draft.itemized_bill.line_items) ? draft.itemized_bill.line_items : [];
export const withCharges = (draft: Draft, line_items: unknown[]): Draft => ({ ...draft, itemized_bill: { ...draft.itemized_bill, line_items } });

/** A copy with one value replaced. Everything beside the path is shared, not cloned. */
export function setPath<T>(data: T, path: string[], value: unknown): T {
  if (!path.length) return value as T;
  const [key, ...rest] = path;
  const copy = (Array.isArray(data) ? [...data] : { ...data }) as Record<string, unknown>;
  copy[key] = setPath(copy[key], rest, value);
  return copy as T;
}

/** Equal by content. Parts shared by both sides are not looked into. */
export function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object" || Array.isArray(left) !== Array.isArray(right)) return false;
  const [a, b] = [left as Record<string, unknown>, right as Record<string, unknown>];
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && sameValue(a[key], b[key]));
}

/** The fields that differ from the extraction, by section. A list is sent whole. */
export function corrections(original: Draft, draft: Draft): Record<string, Record<string, unknown>> {
  return Object.fromEntries(claimSections.flatMap((section) => {
    const changed = Object.entries(draft[section]).filter(([name, value]) => !sameValue(value, original[section][name]));
    return changed.length ? [[section, Object.fromEntries(changed)]] : [];
  }));
}

/**
 * Where each charge came from: as saved with the review. Reviews saved before that was kept are
 * matched by content, and a charge that matches nothing has no source rather than a guessed one.
 */
export function chargeSources(review: ClaimReview, original: Draft, draft: Draft): ChargeSources {
  const charges = chargesOf(draft);
  if (review.charge_sources?.length === charges.length) return review.charge_sources;
  const positions = new Map<string, number[]>();
  chargesOf(original).forEach((charge, index) => {
    const key = JSON.stringify(charge);
    positions.set(key, [...(positions.get(key) ?? []), index]);
  });
  return charges.map((charge) => positions.get(JSON.stringify(charge))?.shift() ?? null);
}
