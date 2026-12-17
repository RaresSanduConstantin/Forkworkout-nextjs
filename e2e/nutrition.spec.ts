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

test("new PDF recipes preserve variants, preparation steps, and source caveats", async ({ page }, testInfo) => {
  await page.goto("/nutrition");
  await page.getByRole("tab", { name: "Suggested Recipes", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search recipes or ingredients" });
  await expect(page.getByRole("status").filter({ hasText: "597 recipes" })).toBeVisible();
  await search.fill("salata de vinete");
  await expect(page.getByRole("button", { name: "View recipe SALATĂ DE VINETE", exact: true })).toHaveCount(2);
  await expect(page.getByText("Cu iaurt", { exact: true })).toBeVisible();
  await expect(page.getByText("Fără iaurt", { exact: true })).toBeVisible();
  await search.fill("ovaz cu chia");
  await page.getByRole("button", { name: "View recipe OVĂZ CU CHIA", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("200ml lapte de ovăz (sau migdale)");
  await expect(dialog).toContainText("minimum 4 ore");
  await expect(dialog).toContainText("The book gives one recipe time");
  expect(await dialog.getByRole("img").evaluate(async (node) => {
    await (node as HTMLImageElement).decode(); return (node as HTMLImageElement).naturalWidth > 0;
  })).toBe(true);
  await testInfo.attach("new-pdf-recipe-detail", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  await dialog.getByRole("button", { name: "Back to recipes", exact: true }).click();
  await search.fill("oua umplute light");
  await page.getByRole("button", { name: "View recipe OUĂ UMPLUTE LIGHT", exact: true }).click();
  await expect(dialog).toContainText("numărul de ouă");
  await expect(dialog).toContainText("VARIANTĂ 1: UMPLUTURĂ CU TON ȘI IAURT");
  await expect(dialog).toContainText("VARIANTĂ 2: UMPLUTURĂ CU HUMMUS SI IAURT");
});
