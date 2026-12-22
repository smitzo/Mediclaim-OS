import { expect, test } from "@playwright/test";

test("landing page presents the product and leads into the demo", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Stop retyping claims\.\s*Start reviewing\s*them\./);
  await expect(page.getByRole("img", { name: /Product preview/ })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Create a workspace" }).first()).toHaveAttribute("href", "/workspace#register");
  await page.getByRole("main").getByRole("link", { name: "Open the demo" }).first().click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the claim check runs in the page and opens a flagged claim in the demo", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Run the checks" }).click();
  await expect(page.getByRole("button", { name: "Run again" })).toBeVisible();
  await expect(page.getByText("4 of 6 claims need review.")).toBeAttached();
  await expect(page.getByRole("list", { name: "Checks for Mira Nair" })).toContainText("The charges add up to ₹35,820, the bill says ₹37,320");
  await page.getByRole("link", { name: "Review it in the demo" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "CLM-DEMO-1005" })).toBeVisible();
});

test("the dashboard on the landing page opens the same view in the demo", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("region", { name: "See what is waiting, and why" }).getByRole("button", { name: /^Needs review/ }).click();
  await expect(page).toHaveURL(/\/demo#claims\/needs_review$/);
  await expect(page.getByText("1–7 of 7")).toBeVisible();
});

test("landing page fits narrow screens and honours reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const animation = await page.getByRole("heading", { level: 1 }).evaluate((element) => getComputedStyle(element).animationName);
  expect(animation).toBe("none");
});

test("the product video loads with a poster and stays paused under reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const video = page.getByRole("region", { name: "Find the missing ₹1,500" }).locator("video");
  await video.scrollIntoViewIfNeeded();
  await expect(video).toHaveAttribute("poster", "/media/intro.jpg");
  expect(await video.evaluate((element: HTMLVideoElement) => element.muted && element.controls && element.playsInline)).toBe(true);
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(1);
  expect(await video.evaluate((element: HTMLVideoElement) => element.duration)).toBeGreaterThan(20);
  await page.waitForTimeout(500);
  expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  expect((await page.request.get("/media/intro.jpg")).ok()).toBe(true);
});

test("pages send security headers and load without policy violations", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (message) => { if (/Content Security Policy/i.test(message.text())) violations.push(message.text()); });
  const response = await page.goto("/");
  const headers = response!.headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["content-security-policy"]).toContain("object-src 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  await page.goto("/demo");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  expect(violations).toEqual([]);
});
