import { test, expect } from "@playwright/test";

test.describe("Key Workflows", () => {
  test("Ask the Library offers standard search while paused", async ({ page }) => {
    await page.goto("/chat");
    await expect(page.getByRole("heading", { name: "Ask the Library" })).toBeVisible();
    const search = page.getByRole("main").getByRole("link", { name: "Search the library" });
    await expect(search).toHaveAttribute("href", "/search");
    await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
  });

  test("ThaiOML Studio route redirects unauthenticated users", async ({
    page,
  }) => {
    await page.goto("/studio");
    // Without authentication, users are redirected to sign-in
    await page.waitForURL((url) => url.pathname.includes("/sign-in"), {
      timeout: 10000,
    });
  });

  test("Homepage search displays matching library pages", async ({ page }) => {
    await page.goto("/");

    const searchInput = page.getByRole("textbox", { name: "Search the medical library" });
    await searchInput.fill("privacy policy");
    await page.getByRole("button", { name: "Submit search" }).click();

    await expect(page).toHaveURL(/\/search\/?\?q=privacy[+%20]+policy$/);
    await expect(searchInput).toHaveValue("privacy policy");
    const result = page.getByRole("heading", { level: 3, name: "Privacy Policy", exact: true }).getByRole("link");
    await expect(result).toHaveAttribute("href", "/privacy-policy");
    await result.click();
    await expect(page).toHaveURL(/\/privacy-policy\/?$/);
  });

  test("Navigation search supports empty and unmatched queries", async ({ page }) => {
    const searchRequests: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (/^\/(?:search\/?|search-index\.json|api\/search\/?)$/.test(path)) {
        searchRequests.push(path);
      }
    });
    await page.goto("/");
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Search", exact: true }).click();
    // The search route is not prefetched and can compile on its first visit
    // in the development server. Wait for navigation before checking its UI.
    await expect(page).toHaveURL(/\/search\/?$/, { timeout: 15_000 });
    await expect(page.getByText("Search articles and other library content.")).toBeVisible();
    expect(searchRequests).not.toContain("/search-index.json");
    searchRequests.length = 0;
    const searchInput = page.getByRole("textbox", { name: "Search the medical library" });
    await searchInput.fill("zzqjxvqwzjxzvqx");
    await searchInput.press("Enter");
    await expect(page.getByText(/No results found for/)).toBeVisible();

    await searchInput.fill("privacy policy");
    await searchInput.press("Enter");
    await expect(page.getByRole("heading", { level: 3, name: "Privacy Policy", exact: true })).toBeVisible();
    await page.goBack();
    await expect(searchInput).toHaveValue("zzqjxvqwzjxzvqx");
    await expect(page.getByText(/No results found for/)).toBeVisible();
    expect(searchRequests).toEqual(["/search-index.json"]);
  });
});
