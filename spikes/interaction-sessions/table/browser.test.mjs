import assert from "node:assert/strict";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { rows } from "./fixture.js";
import { ssrHtml, startServer } from "./server.mjs";

test("the Omnishell document renders the core row model and releases it on disposal", async () => {
  assert.match(ssrHtml, /Item 01/);
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(server.url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.spike);
    assert.equal(await page.evaluate(() => spike.retained), true);
    await expect(page.locator("tbody tr")).toHaveCount(5);
    await page.locator("#next-page").click();
    await expect(page.locator("#page-state")).toHaveText("Page 2 of 9");
    await page.locator("#name-filter").fill("Item 41");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    const selected = page.locator("button[data-row-id=row-41]");
    await expect(selected).toHaveAttribute("aria-pressed", "false");
    await selected.click();
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    await page.evaluate(next => spike.replace(next), rows().map(row => row.id === "row-41" ? { ...row, name: "Item 41 retained" } : row));
    await expect(page.locator("tbody tr .name")).toHaveText("Item 41 retained");
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    await page.locator("#name-filter").fill("absent");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody tr")).toHaveText("No rows match this filter.");
    await page.evaluate(() => spike.dispose());
    assert.equal(await page.evaluate(() => spike.fixture.subscribers()), 0);
    assert.equal(await page.evaluate(() => spike.fixture.commits.length), 4);
    await page.locator("#sort-rank").click();
    assert.equal(await page.evaluate(() => spike.fixture.commits.length), 4);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
});
