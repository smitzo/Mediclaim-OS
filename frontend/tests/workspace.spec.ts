import { expect, test, type Page, type Route } from "@playwright/test";
import { readFile } from "node:fs/promises";

type Job = { job_id: string; claim_id: string; filename: string; status: string; review_required?: boolean; [key: string]: unknown };
const base = { tenant_id: "tenant-test", created_at: "2026-12-20T10:00:00Z", updated_at: "2026-12-20T10:05:00Z", page_count: 3, file_size_bytes: 2048, retry_count: 0 };
const job = (id: number, status: string, more: Partial<Job> = {}): Job => ({ ...base, job_id: `job-${id}`, claim_id: `CLM-${id}`, filename: `claim-${id}.pdf`, status, ...more });
const stateOf = (item: Job) => item.status === "succeeded" && item.review_required ? "needs_review" : item.status;
const pdf = readFile("public/demo/sample-medical-claim.pdf");

/** A stand-in for the API that keeps claims in memory and records every request. */
async function mockApi(page: Page, { jobs = [] as Job[], role = "administrator", demo = false, signedIn = true } = {}) {
  const api = {
    jobs, signedIn, writes: [] as string[], lists: [] as URLSearchParams[], uploads: [] as string[], keys: [] as string[], zones: [] as string[],
    override: undefined as ((route: Route, path: string, method: string) => Promise<boolean>) | undefined,
    reviews: {} as Record<string, Record<string, unknown>>,
  };
  const session = { tenant_id: "tenant-test", company_name: "Test Claims", username: demo ? "demo" : "asha", role, demo, csrf_token: "token" };
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api", "");
    const method = request.method();
    const headers = { "Access-Control-Allow-Origin": new URL(page.url()).origin, "Access-Control-Allow-Credentials": "true", "Access-Control-Allow-Headers": "content-type,x-csrf-token,idempotency-key", "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE", "Access-Control-Expose-Headers": "X-Total-Count" };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    const json = (body: unknown, status = 200, more = {}) => route.fulfill({ status, json: body, headers: { ...headers, ...more } });
    if (method !== "GET") api.writes.push(`${method} ${path}`);
    if (api.override && await api.override(route, path, method)) return;
    if (path === "/auth/csrf") return json({ csrf_token: "token" });
    if (path === "/auth/sign-in") { api.signedIn = true; return json(session); }
    if (path === "/auth/sign-out") { api.signedIn = false; return json({ status: "signed_out" }); }
    if (!api.signedIn) return json({ detail: "Authentication required." }, 401);
    if (path === "/me") return json(session);
    if (path === "/limits") return json({ max_upload_bytes: 4194304, max_pdf_pages: 40, max_batch_files: 5 });
    if (path === "/claims/summary") {
      const states: Record<string, number> = {};
      api.jobs.forEach((item) => { states[stateOf(item)] = (states[stateOf(item)] ?? 0) + 1; });
      return json({ total: api.jobs.length, states });
    }
    if (path === "/claims/overview") {
      api.zones.push(url.searchParams.get("timezone") ?? "");
      return json({
        received: Array.from({ length: 14 }, (_, index) => ({ date: `2026-12-${String(index + 7).padStart(2, "0")}`, claims: index === 13 ? api.jobs.length : 0 })),
        review_reasons: api.jobs.some((item) => stateOf(item) === "needs_review") ? [{ code: "total_mismatch", claims: 1 }] : [],
        oldest_waiting: api.jobs.filter((item) => stateOf(item) === "needs_review").slice(0, 5),
      });
    }
    if (path === "/claims" && method === "GET") {
      api.lists.push(url.searchParams);
      const states = url.searchParams.getAll("state");
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const found = api.jobs.filter((item) => (!states.length || states.includes(stateOf(item))) && `${item.claim_id} ${item.filename}`.toLowerCase().includes(q));
      const offset = Number(url.searchParams.get("offset"));
      return json(found.slice(offset, offset + Number(url.searchParams.get("limit"))), 200, { "X-Total-Count": String(found.length) });
    }
    if (path === "/claims" && method === "POST") {
      const body = request.postDataBuffer()!.toString("latin1");
      const name = /filename="([^"]+)"/.exec(body)![1];
      api.keys.push(request.headers()["idempotency-key"]);
      if (name.includes("encrypted")) return json({ detail: "Uploaded file is not a valid supported PDF." }, 400);
      api.uploads.push(name);
      const created = job(100 + api.uploads.length, "queued", { claim_id: name.replace(".pdf", ""), filename: name });
      api.jobs.unshift(created);
      return json({ job: created }, 202);
    }
    const [, , id, action] = path.split("/");
    const target = api.jobs.find((item) => item.job_id === id);
    if (!target) return json({ detail: "Claim job not found." }, 404);
    if (method === "DELETE") { api.jobs.splice(api.jobs.indexOf(target), 1); return json({ status: "deleted" }); }
    if (action === "retry") { Object.assign(target, { status: "queued", retry_count: 1 }); return json(target, 202); }
    if (action === "document") return route.fulfill({ status: 200, body: await pdf, contentType: "application/pdf", headers });
    if (action === "result") return json({
      claim_id: target.claim_id, status: "needs_review", errors: [], page_classification: [{ page_number: 0, document_type: "claim_forms" }], processing_summary: {},
      extracted_data: { identity: { patient_name: "=HYPERLINK(\"http://x\")", policy_number: null }, itemized_bill: { currency: "INR", total_amount: "243200.25", line_items: [{ description: "Room", quantity: "2", unit_price: "100.00", amount: "200.00" }] } },
      field_evidence: { "itemized_bill.total_amount": { source_page: 3, supporting_text: "Total 2,43,200.25", verification: "text_match", method: "text", confidence: null } },
      validation_findings: [{ id: "f1", code: "required_field_missing", severity: "error", fields: ["identity.policy_number"], message: "Required field is missing." }],
    });
    if (action === "review" && method === "PUT") {
      const saved = { ...request.postDataJSON(), job_id: id, tenant_id: "tenant-test", version: 1, reviewer: "asha", validation_findings: [], updated_at: "2026-12-20T11:00:00Z" };
      api.reviews[id] = saved;
      target.review_required = saved.status === "needs_review";
      return json(saved);
    }
    if (action === "review") return json(api.reviews[id] ?? { job_id: id, tenant_id: "tenant-test", version: 0, result_version: 1, status: "needs_review", notes: "", corrected_data: {}, acknowledged_findings: [], updated_at: "" });
    return json(target);
  });
  return api;
}

const filter = (page: Page, name: string) => page.getByRole("group", { name: /Filter by status/ }).getByRole("button", { name });
const file = (name: string, size = 100) => ({ name, mimeType: "application/pdf", buffer: Buffer.alloc(size, "%PDF-") });

test("several status filters combine and search stays applied", async ({ page }) => {
  const api = await mockApi(page, { jobs: [job(1, "failed"), job(2, "partial"), job(3, "succeeded"), job(4, "succeeded", { review_required: true })] });
  await page.goto("/workspace#claims");
  await expect(page.getByRole("status").filter({ hasText: "1–4 of 4" })).toBeVisible();
  await filter(page, "Failed").click();
  await filter(page, "Needs review").click();
  await expect(filter(page, "Failed")).toHaveAttribute("aria-pressed", "true");
  await expect(filter(page, "Needs review")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("1–2 of 2")).toBeVisible();
  expect(api.lists.at(-1)!.getAll("state").sort()).toEqual(["failed", "needs_review"]);
  await page.getByRole("searchbox", { name: "Search claims" }).fill("clm-4");
  await expect(page.getByText("1–1 of 1")).toBeVisible();
  await expect(page.getByRole("rowheader", { name: /CLM-4/ })).toBeVisible();
  await filter(page, "All").click();
  await page.getByRole("searchbox", { name: "Search claims" }).fill("nothing");
  await expect(page.getByText("No claims match these filters.")).toBeVisible();
});

test("selection spans pages and exports CSV without formulas", async ({ page }) => {
  await mockApi(page, { jobs: Array.from({ length: 12 }, (_, index) => job(index + 1, index === 0 ? "failed" : "succeeded")) });
  await page.goto("/workspace#claims");
  const all = page.getByRole("checkbox", { name: "Select every claim on this page" });
  await page.getByRole("checkbox", { name: "Select claim CLM-2", exact: true }).check();
  expect(await all.evaluate((input: HTMLInputElement) => input.indeterminate)).toBe(true);
  await all.check();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("11–12 of 12")).toBeVisible();
  await page.getByRole("checkbox", { name: "Select claim CLM-11" }).check();
  const bar = page.getByRole("region", { name: "Actions for selected claims" });
  await expect(bar).toContainText("11 selected");
  const download = page.waitForEvent("download");
  await bar.getByRole("button", { name: "Export CSV (10)" }).click();
  const csv = await readFile((await (await download).path())!, "utf8");
  expect(csv.trim().split("\r\n")).toHaveLength(11);
  expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
  expect(csv).not.toMatch(/(^|,)"?=/m);
  expect(csv).toContain("243200.25");
  await bar.getByRole("button", { name: "Clear" }).click();
  await expect(bar).toHaveCount(0);
});

test("bulk delete asks first and names the claim that failed", async ({ page }) => {
  const api = await mockApi(page, { jobs: [job(1, "failed"), job(2, "succeeded"), job(3, "succeeded")] });
  api.override = async (route, path, method) => {
    if (method !== "DELETE" || path !== "/claims/job-2") return false;
    await route.fulfill({ status: 503, body: "<html>Bad gateway</html>", contentType: "text/html", headers: { "Access-Control-Allow-Origin": new URL(page.url()).origin, "Access-Control-Allow-Credentials": "true" } });
    return true;
  };
  await page.goto("/workspace#claims");
  await page.getByRole("checkbox", { name: "Select claim CLM-1" }).check();
  await page.getByRole("checkbox", { name: "Select claim CLM-2" }).check();
  await page.getByRole("button", { name: "Delete (2)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect(api.writes).toEqual([]);
  await page.getByRole("button", { name: "Delete (2)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete 2 claims" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "1 claim deleted." })).toContainText("CLM-2: The server is starting up or temporarily unavailable.");
  await expect(page.getByRole("rowheader", { name: /CLM-1/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Select claim CLM-2" })).toBeChecked();
});

test("roles hide actions the server would refuse", async ({ page }) => {
  await mockApi(page, { role: "reviewer", jobs: [job(1, "failed")] });
  await page.goto("/workspace#claims");
  await page.getByRole("checkbox", { name: "Select claim CLM-1" }).check();
  await expect(page.getByRole("button", { name: /^(Delete|Retry)/ })).toHaveCount(0);
  await page.goto("/workspace#upload");
  await expect(page.getByLabel("Claim PDFs")).toHaveCount(0);
});

test("refreshing while claims run keeps filters, selection and unsaved corrections", async ({ page }) => {
  const api = await mockApi(page, { jobs: [job(1, "succeeded", { review_required: true }), job(2, "processing")] });
  await page.goto("/workspace#claims");
  await filter(page, "Needs review").click();
  await page.getByRole("checkbox", { name: "Select claim CLM-1" }).check();
  await page.getByRole("button", { name: "Open claim CLM-1" }).click();
  await expect(page.getByTitle("Claim PDF, page 1")).toBeVisible();
  await page.getByLabel("Policy number", { exact: true }).fill("POL-77");
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();
  const before = api.lists.length;
  await expect.poll(() => api.lists.length, { timeout: 12000 }).toBeGreaterThan(before + 1);
  await expect(page.getByLabel("Policy number", { exact: true })).toHaveValue("POL-77");
  await page.getByRole("button", { name: "Back to claims" }).click();
  await expect(page.getByRole("dialog")).toContainText("Discard unsaved changes?");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByLabel("Decision").selectOption("corrected");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByText("Review saved.")).toBeVisible();
  expect(api.reviews["job-1"].corrected_data).toMatchObject({ identity: { policy_number: "POL-77" } });
  expect(Object.keys(api.reviews["job-1"].corrected_data as object)).toEqual(["identity"]);
  await page.getByRole("button", { name: "Back to claims" }).click();
  await expect(filter(page, "Needs review")).toHaveAttribute("aria-pressed", "true");
  await expect(filter(page, "Done")).toContainText("1");
  await expect(page.getByRole("region", { name: "Actions for selected claims" })).toContainText("1 selected");
});

test("an open claim shows its result when processing finishes", async ({ page }) => {
  const api = await mockApi(page, { jobs: [job(1, "processing")] });
  await page.goto("/workspace#claims");
  await page.getByRole("button", { name: "Open claim CLM-1" }).click();
  await expect(page.getByText("Reading the PDF.")).toBeVisible();
  api.jobs[0].status = "succeeded";
  await expect(page.getByText("₹2,43,200.25").first()).toBeVisible({ timeout: 10000 });
});

test("a slow result for one claim never replaces the claim opened after it", async ({ page }) => {
  const api = await mockApi(page, { jobs: [job(1, "succeeded"), job(2, "succeeded")] });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  api.override = async (_route, path) => { if (path === "/claims/job-1/result") await gate; return false; };
  await page.goto("/workspace#claims");
  await page.getByRole("button", { name: "Open claim CLM-1" }).click();
  await page.getByRole("button", { name: "Back to claims" }).click();
  await page.getByRole("button", { name: "Open claim CLM-2" }).click();
  await expect(page.getByRole("heading", { name: "Compare with the PDF" })).toBeVisible();
  release();
  await page.waitForTimeout(300);
  await expect(page.getByRole("heading", { name: "CLM-2" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "CLM-1" })).toHaveCount(0);
});

test("uploads send one request per file and explain each refusal", async ({ page }) => {
  const api = await mockApi(page);
  await page.goto("/workspace#upload");
  await expect(page.getByText("One PDF per claim, up to 4 MB and 40 pages.")).toBeVisible();
  await page.getByLabel("Claim PDFs").setInputFiles([file("good.pdf"), file("encrypted.pdf"), file("large.pdf", 4194305), file("notes.txt")]);
  const files = page.getByRole("list", { name: "Files to upload" });
  await expect(files.getByRole("listitem").filter({ hasText: "large.pdf" })).toContainText("Larger than the 4 MB limit.");
  await expect(files.getByRole("listitem").filter({ hasText: "notes.txt" })).toContainText("Not a PDF file.");
  await page.getByRole("button", { name: "Upload 2 claims" }).click();
  await expect(files.getByRole("listitem").filter({ hasText: "encrypted.pdf" })).toContainText("Uploaded file is not a valid supported PDF.");
  await expect(files.getByRole("listitem").filter({ hasText: "good.pdf" })).toContainText("Uploaded");
  expect(api.uploads).toEqual(["good.pdf"]);
  expect(new Set(api.keys).size).toBe(2);
  const refusedKey = api.keys[1];
  await files.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("button", { name: "Upload 1 claim" }).click();
  await expect.poll(() => api.keys.length).toBe(3);
  expect(api.keys).toContain(refusedKey);
  await page.getByRole("button", { name: "View claims" }).click();
  await expect(page.getByRole("rowheader", { name: /good/ })).toBeVisible();
});

test("signing in as demo shows the demo workspace and never writes", async ({ page }) => {
  const api = await mockApi(page, { demo: true, signedIn: false });
  await page.goto("/workspace");
  await expect(page.getByRole("link", { name: "Open the demo workspace" })).toHaveAttribute("href", "/demo");
  await page.getByLabel("Username").fill("demo");
  await page.getByLabel("Password").fill("demo");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("These claims are fictional.")).toBeVisible();
  await page.goto("/workspace#claims");
  await expect(page.getByText("1–10 of 24")).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Retry|Delete|Upload)/ })).toHaveCount(0);
  await filter(page, "Needs review").click();
  await filter(page, "Incomplete").click();
  await page.getByRole("checkbox", { name: "Select every claim on this page" }).check();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Export JSON/ }).click();
  expect(JSON.parse(await readFile((await (await download).path())!, "utf8")).length).toBeGreaterThan(5);
  expect(api.writes).toEqual(["POST /auth/sign-in"]);
  expect([...api.lists, ...api.zones]).toEqual([]);
});

test("the overview counts claims and leads to the ones that need work", async ({ page }) => {
  const api = await mockApi(page, { jobs: [job(1, "failed"), job(2, "succeeded"), job(3, "succeeded", { review_required: true })] });
  await page.goto("/workspace");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await expect(page.getByText("Charges do not match the total")).toBeVisible();
  await expect(page.getByRole("row", { name: "20 December 2026 3" })).toBeAttached();
  expect(api.zones[0]).toBeTruthy();
  await page.getByRole("button", { name: /^Incomplete or failed/ }).click();
  await expect(page).toHaveURL(/#claims\/partial,failed$/);
  await expect(page.getByText("1–1 of 1")).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Review claim CLM-3" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "CLM-3" })).toBeFocused();
});

test("an empty workspace offers the first upload", async ({ page }) => {
  await mockApi(page);
  await page.goto("/workspace");
  await expect(page.getByRole("heading", { name: "No claims yet" })).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "Upload claims" }).click();
  await expect(page.getByLabel("Claim PDFs")).toBeAttached();
  await expect(page.getByRole("heading", { level: 1, name: "Upload claims" })).toBeVisible();
});

test("links open a claim directly and Back asks before losing changes", async ({ page }) => {
  await mockApi(page, { jobs: [job(1, "succeeded", { review_required: true })] });
  await page.goto("/workspace#claims");
  await page.getByRole("button", { name: "Open claim CLM-1" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "CLM-1" })).toBeVisible();
  await page.getByLabel("Policy number", { exact: true }).fill("POL-9");
  await page.goBack();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/#claim\/job-1$/);
  await expect(page.getByLabel("Policy number", { exact: true })).toHaveValue("POL-9");
  await page.goBack();
  await page.getByRole("dialog").getByRole("button", { name: /Discard/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Claims" })).toBeVisible();
  await expect(page).toHaveURL(/#claims$/);
  await page.goto("/workspace#claim/missing");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Claim job not found.");
});

test("signing out clears the open claim from the address", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, { jobs: [job(1, "succeeded")] });
  await page.goto("/workspace#claim/job-1");
  await expect(page.getByRole("heading", { level: 1, name: "CLM-1" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to your workspace" })).toBeVisible();
  await expect(page).toHaveURL(/\/workspace$/);
});

test("the menu works on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, { jobs: [job(1, "failed"), job(2, "succeeded")] });
  await page.goto("/workspace");
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  await menu.getByRole("link", { name: /Failed/ }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByText("1–1 of 1")).toBeVisible();
});

test("sign-in explains a gateway error and refreshes a stale token once", async ({ page }) => {
  const api = await mockApi(page, { signedIn: false });
  let attempts = 0;
  api.override = async (route, path) => {
    if (path !== "/auth/sign-in") return false;
    attempts += 1;
    const headers = { "Access-Control-Allow-Origin": new URL(page.url()).origin, "Access-Control-Allow-Credentials": "true" };
    if (attempts === 1) { await route.fulfill({ status: 504, body: "<html>timeout</html>", contentType: "text/html", headers }); return true; }
    if (attempts === 2) { await route.fulfill({ status: 403, json: { detail: "Valid CSRF protection is required." }, headers }); return true; }
    return false;
  };
  await page.goto("/workspace");
  await page.getByLabel("Username").fill("asha");
  await page.getByLabel("Password").fill("password-123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("The server is starting up");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  expect(attempts).toBe(3);
});

test("workspace fits a 390 pixel screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, { jobs: [job(1, "succeeded", { review_required: true, claim_id: "CLM-2026-A-VERY-LONG-CLAIM-IDENTIFIER-000001" }), job(2, "failed")] });
  await page.goto("/workspace#claims");
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await page.getByRole("checkbox", { name: "Select every claim on this page" }).check();
  expect(await fits()).toBe(true);
  await page.getByRole("button", { name: /^Open claim CLM-2026/ }).click();
  await expect(page.getByRole("heading", { name: "Compare with the PDF" })).toBeVisible();
  expect(await fits()).toBe(true);
});
