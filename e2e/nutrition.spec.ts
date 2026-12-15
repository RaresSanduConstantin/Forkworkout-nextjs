import { expect, test } from "@playwright/test";

test("nutrition recipes can be browsed with a readable layout", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/nutrition");
  await page.getByRole("tab", { name: "Suggested Recipes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "A little inspiration for your plate" })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search recipes or ingredients" }).fill("pui grecesc");
  const opener = page.getByRole("button", { name: "View recipe Pui grecesc cu lămâie, oregano, cartofi și măsline", exact: true });
  await expect(opener).toBeVisible();
  const layout = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll<HTMLElement>('[aria-label="Nutrition sections"] [role="tab"]')];
    const panel = document.querySelector<HTMLElement>('[aria-label="Suggested recipes"]')!;
    return {
      overflow: document.documentElement.scrollWidth > innerWidth,
      tabsFit: tabs.every((tab) => {
        const box = tab.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(tab);
        const label = text.getBoundingClientRect();
        return box.height >= 44 && box.bottom <= panel.getBoundingClientRect().top && label.left >= box.left && label.right <= box.right;
      }),
    };
  });
  expect(layout).toEqual({ overflow: false, tabsFit: true });
  await testInfo.attach("nutrition-recipes", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Makes 4 servings");
  await expect(dialog).toContainText("680 g piept de pui");
  await expect(dialog).toContainText("458 kcal");
  const image = dialog.getByRole("img");
  await expect(image).toBeVisible();
  expect(await image.evaluate(async (node) => { await (node as HTMLImageElement).decode(); return (node as HTMLImageElement).naturalWidth > 0; })).toBe(true);
  await testInfo.attach("recipe-detail", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  await dialog.getByRole("button", { name: "Back to recipes", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  expect(errors).toEqual([]);
});
