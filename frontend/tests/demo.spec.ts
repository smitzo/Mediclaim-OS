import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("the demo opens on a full dashboard without an account or API request", async ({ page }) => {
  const errors: string[] = [], requests: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.url()); });
  await page.goto("/demo");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await expect(page.getByText("These claims are fictional.")).toBeVisible();
  await expect(page.getByRole("table", { name: "Claims received per day" }).getByRole("row")).toHaveCount(15);
  await page.getByRole("button", { name: /^Needs review/ }).click();
  await expect(page.getByText("1–7 of 7")).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Retry|Delete|Upload)/ })).toHaveCount(0);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test("a visitor finds a missed charge on the page, adds it and approves the claim", async ({ page }) => {
  await page.goto("/demo#claim/demo-mira-nair");
  await page.getByRole("button", { name: "3. Hospital bill" }).click();
  await expect(page.getByRole("region", { name: "Hospital bill, page 3" })).toContainText("Ambulance");
  await page.getByLabel("Decision").selectOption("approved");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByText("Correct the missing or conflicting values before approving.")).toBeVisible();
  await page.getByRole("button", { name: "Add charge" }).click();
  await page.getByLabel("Charge 8: description", { exact: true }).fill("Ambulance");
  await page.getByLabel("Charge 8: amount", { exact: true }).fill("1500");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByText("Review saved.")).toBeVisible();
  await page.getByRole("button", { name: "Back to claims" }).click();
  await page.goto("/demo#claims/needs_review");
  await expect(page.getByText("1–6 of 6")).toBeVisible();
  await page.reload();
  await expect(page.getByText("1–7 of 7")).toBeVisible();
});

test("selecting a field highlights it on its page", async ({ page }) => {
  await page.goto("/demo#claim/demo-ishaan-kapoor");
  await page.getByLabel("Admission date", { exact: true }).focus();
  const sheet = page.getByRole("region", { name: "Discharge summary, page 2" });
  await expect(sheet.locator("dl > div").filter({ hasText: "Admission date" })).toHaveClass(/bg-brand-200/);
});

test("the claim with a real PDF shows its page images and exports", async ({ page }) => {
  await page.goto("/demo#claim/demo-aarya-mehta-pdf");
  const image = page.getByRole("img", { name: /of the fictional claim/ });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "JSON" }).click();
  expect(await readFile((await (await download).path())!, "utf8")).toContain("Aarya Mehta");
});

test("every demo claim opens and fits a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await page.goto("/demo");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.goto("/demo#claims");
  for (let number = 0; number < 3; number += 1) {
    await expect(page.getByText(new RegExp(`^${number * 10 + 1}–`))).toBeVisible();
    const buttons = page.getByRole("button", { name: /^Open claim/ });
    for (let index = 0; index < await buttons.count(); index += 1) {
      await buttons.nth(index).click();
      await expect(page.getByRole("heading", { level: 1, name: /^CLM-DEMO/ })).toBeVisible();
      expect(await fits()).toBe(true);
      await page.getByRole("button", { name: "Back to claims" }).click();
    }
    if (number < 2) await page.getByRole("button", { name: "Next" }).click();
  }
});

test("the demo leads to registration and back to the landing page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/**", (route) => route.fulfill({ status: 401, json: { detail: "Authentication required." } }));
  await page.goto("/demo");
  await page.getByRole("button", { name: "Exit" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Stop retyping claims.");
  await page.goto("/demo");
  await page.getByRole("link", { name: "Create a workspace" }).click();
  await expect(page.getByLabel("Company name")).toBeVisible();
});

test("a replaced charge keeps every other charge on its own evidence after saving", async ({ page }) => {
  await page.goto("/demo#claim/demo-mira-nair");
  const first = page.getByLabel("Charge 1: description", { exact: true });
  await expect(first).toHaveValue("Registration and admission");
  await page.getByRole("button", { name: "Remove charge 1", exact: true }).click();
  await page.getByRole("button", { name: "Add charge" }).click();
  await page.getByLabel("Charge 7: description", { exact: true }).fill("Ambulance");
  await page.getByLabel("Charge 7: amount", { exact: true }).fill("1500");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByText("Review saved.")).toBeVisible();

  const check = async () => {
    await expect(first).toHaveValue("Ward bed and nursing");
    await page.getByRole("button", { name: "Show page 3 for Charge 1: description" }).click();
    await expect(page.getByText("Charge 2: description: Ward bed and nursing")).toBeVisible();
    await expect(page.getByRole("button", { name: "Show page 3 for Charge 7: amount" })).toHaveCount(0);
  };
  await check();
  await page.getByRole("button", { name: "Back to claims" }).click();
  await page.goBack();
  await check();
});
