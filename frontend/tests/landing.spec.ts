import { expect, test } from "@playwright/test";

test("landing page presents the product and leads into the demo", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Stop retyping claims\.\s*Start reviewing\s*them\./);
  const preview = page.getByRole("img", { name: /Product preview/ });
  await expect(preview).toBeVisible();
  await expect(page.getByText("₹48,500").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "What gets flagged" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Patient and policy" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Open workspace" }).first()).toHaveAttribute("href", "/workspace");
  await page.getByRole("main").getByRole("link", { name: "Try a sample claim" }).first().click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByRole("heading", { name: "Sample claim", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("landing page fits narrow screens and honours reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const animation = await page.getByRole("heading", { level: 1 }).evaluate((element) => getComputedStyle(element).animationName);
  expect(animation).toBe("none");
});

test("landing intro video loads with a poster and stays paused under reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const section = page.getByRole("region", { name: "Watch the sample claim" });
  const video = section.locator("video");
  await video.scrollIntoViewIfNeeded();
  await expect(video).toHaveAttribute("poster", "/media/intro.jpg");
  await expect(video).toHaveAttribute("preload", "metadata");
  expect(await video.evaluate((element: HTMLVideoElement) => element.muted && element.controls && element.playsInline)).toBe(true);
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(1);
  expect(await video.evaluate((element: HTMLVideoElement) => element.duration)).toBeGreaterThan(15);
  await page.waitForTimeout(500);
  expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  const poster = await page.request.get("/media/intro.jpg");
  expect(poster.ok()).toBe(true);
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
  await page.getByRole("button", { name: "Show extracted values" }).click();
  await expect(page.getByRole("button", { name: "Export JSON" })).toBeVisible();
  expect(violations).toEqual([]);
});
