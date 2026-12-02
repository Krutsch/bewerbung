import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const path of ["/index.html", "/de/"]) {
  test.describe(path, () => {
    test("keeps contact details visible at narrow widths", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const rows = await page.locator(".footer p").evaluateAll((elements) =>
        elements.map((element) => ({
          width: element.clientWidth,
          contentWidth: element.scrollWidth,
          childWidth: element.lastElementChild.clientWidth,
          childContentWidth: element.lastElementChild.scrollWidth,
        })),
      );
      for (const row of rows) {
        expect(row.contentWidth).toBeLessThanOrEqual(row.width);
        expect(row.childContentWidth).toBeLessThanOrEqual(row.childWidth);
      }
      await expect(page.locator(".material-icons")).toHaveCount(3);
      for (const icon of await page.locator(".material-icons").all()) {
        await expect(icon).toHaveAttribute("aria-hidden", "true");
      }
    });

    test("reflows enlarged text with increased spacing", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(path);
      const overflow = await page.evaluate(async () => {
        await document.fonts.ready;
        document.documentElement.style.fontSize = "32px";
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(
          "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }",
        );
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        return [...document.querySelectorAll("h1, h2, h3, p, li, a")]
          .flatMap((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return [...range.getClientRects()];
          })
          .filter((rect) => rect.left < -1 || rect.right > innerWidth + 1)
          .map((rect) => ({ left: rect.left, right: rect.right }));
      });
      expect(overflow).toEqual([]);
    });

    test("preserves links in forced colors and limits motion", async ({
      page,
    }) => {
      await page.emulateMedia({
        forcedColors: "active",
        reducedMotion: "no-preference",
      });
      await page.goto(path);
      await expect(page.locator(".link").first()).toHaveCSS(
        "text-decoration-line",
        "underline",
      );
      for (const selector of [".spin-container", ".shape", ".bd"]) {
        await expect(page.locator(selector)).toHaveCSS(
          "animation-iteration-count",
          "1",
        );
        await expect(page.locator(selector)).toHaveCSS(
          "animation-duration",
          "4s",
        );
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(page.locator(".spin-container")).toHaveCSS(
        "transform",
        "none",
      );
    });

    test("passes automated accessibility checks and runs under CSP", async ({
      page,
    }) => {
      const violations = [];
      page.on("console", (message) => {
        if (message.text().includes("Content Security Policy")) {
          violations.push(message.text());
        }
      });
      await page.goto(path);
      await page.locator("footer").scrollIntoViewIfNeeded();
      await expect(page.locator("body")).toHaveClass(/zoom/);
      expect(violations).toEqual([]);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations).toEqual([]);
    });
  });
}
