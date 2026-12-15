// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import SuggestedRecipes from "@/components/nutrition/SuggestedRecipes";

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(React.createElement(SuggestedRecipes)));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function edit(id: string, value: string) {
  const input = document.getElementById(id) as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { setter.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
  return input;
}
async function click(label: string) {
  const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.getAttribute("aria-label") === label || node.textContent?.trim() === label);
  expect(button, label).toBeDefined();
  await act(async () => button!.click());
  return button!;
}

describe("suggested recipe browser", () => {
  it("searches locally, dismisses the keyboard, and recovers from empty results", async () => {
    expect(container.querySelectorAll('[aria-label="Recipe results"] > [data-slot="card"]')).toHaveLength(12);
    const search = edit("suggested-recipe-search", "salmon mustard broccoli");
    expect(container.querySelector('[aria-label="Recipe results"]')?.textContent).toContain("Somon cu crustă");
    expect(container.querySelectorAll('[aria-label="Recipe results"] > [data-slot="card"]')).toHaveLength(1);
    act(() => search.focus());
    await act(async () => search.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(document.activeElement?.textContent).toBe("Done");
    expect(search.value).toBe("salmon mustard broccoli");
    edit("suggested-recipe-search", "zz-nothing-matches");
    expect(container.textContent).toContain("Let’s find another recipe");
    await click("Reset recipe filters");
    expect(search.value).toBe("");
    expect(container.querySelector('[aria-label="Recipe results"]')).not.toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("selects and removes English-searched ingredients, explicitly controls basics, and recovers from no ready recipes", async () => {
    await click("What’s in your kitchen?");
    edit("suggested-pantry-search", "chicken");
    await click("I have Pui");
    expect(container.querySelector('[aria-label="Ingredients you have"]')?.textContent).toContain("Pui");
    await click("I can make it");
    expect(container.textContent).toContain("No recipes use only these ingredients yet");
    await click("Reset recipe filters");
    expect(container.querySelector('[aria-label="Ingredients you have"]')?.textContent).toContain("Pui");
    const basics = await click("I have pantry basics");
    expect(basics.getAttribute("aria-pressed")).toBe("true");
    await click("Clear kitchen");
    expect(container.querySelector('[aria-label="Ingredients you have"]')).toBeNull();
    expect(basics.getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector('[aria-label="Recipe ingredient availability"]')).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("shows original steps and batch amounts with per-serving nutrients, then returns focus to the recipe", async () => {
    edit("suggested-recipe-search", "pui grecesc");
    const opener = await click("View recipe Pui grecesc cu lămâie, oregano, cartofi și măsline");
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Makes 4 servings");
    expect(dialog.textContent).toContain("680 g piept de pui, tăiat în bucăți mari");
    expect(dialog.textContent).toContain("458 kcal");
    expect(dialog.querySelector('[aria-label="Recipe preparation steps"] ol')?.children).toHaveLength(5);
    expect(dialog.querySelector("img")?.getAttribute("src")).toBe("/images/recipes/meal-plan-96.webp");
    await click("Back to recipes");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect((document.getElementById("suggested-recipe-search") as HTMLInputElement).value).toBe("pui grecesc");
    expect(localStorage.length).toBe(0);
  });
});
