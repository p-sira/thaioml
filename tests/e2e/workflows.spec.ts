import { test, expect } from "@playwright/test";

test.describe("Key Workflows", () => {
  test("Ask the Library chat workflow", async ({ page }) => {
    // Mock the /api/chat endpoint BEFORE navigating so the intercept is ready.
    // Use ** glob so it matches regardless of origin.
    await page.route("**/api/chat", async (route) => {
      const json = { answer: "This is a mocked response from the AI." };
      await route.fulfill({ json });
    });

    await page.goto("http://localhost:3000/chat");

    // Verify the UI loaded — the heading is an <h2> rendered client-side
    await expect(
      page.getByRole("heading", { name: "Ask the Library" }),
    ).toBeVisible({ timeout: 10000 });

    // Type a message
    const textarea = page.getByPlaceholder("Ask a medical question...");
    await textarea.fill("Hello, Library!");

    // Send the message — scope to main to avoid cookie banner and dev-tools buttons
    await page.getByRole("main").getByRole("button").click();

    // Verify the user message is displayed
    await expect(page.getByText("Hello, Library!")).toBeVisible();

    // Verify the mocked AI response is displayed
    await expect(
      page.getByText("This is a mocked response from the AI."),
    ).toBeVisible({ timeout: 10000 });
  });

  test("ThaiOML Studio route redirects unauthenticated users", async ({
    page,
  }) => {
    await page.goto("http://localhost:3000/studio");
    // Without authentication, users are redirected to sign-in
    await page.waitForURL((url) => url.pathname.includes("/sign-in"), {
      timeout: 10000,
    });
    expect(page.url()).toContain("/sign-in");
  });

  test("Homepage search displays matching library pages", async ({ page }) => {
    await page.goto("http://localhost:3000");

    const searchInput = page.getByRole("textbox", { name: "Search the medical library" });
    await searchInput.fill("privacy policy");
    await page.getByRole("button", { name: "Submit search" }).click();

    await expect(page).toHaveURL(/\/search\/?\?q=privacy[+%20]+policy$/);
    await expect(searchInput).toHaveValue("privacy policy");
    const result = page.getByRole("heading", { level: 3, name: "Privacy Policy" }).getByRole("link");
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
    await page.goto("http://localhost:3000");
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Search", exact: true }).click();
    await expect(page.getByText("Search articles and other library content.")).toBeVisible();
    expect(searchRequests).not.toContain("/search-index.json");
    searchRequests.length = 0;
    const searchInput = page.getByRole("textbox", { name: "Search the medical library" });
    await searchInput.fill("zzqjxvqwzjxzvqx");
    await searchInput.press("Enter");
    await expect(page.getByText(/No results found for/)).toBeVisible();

    await searchInput.fill("privacy policy");
    await searchInput.press("Enter");
    await expect(page.getByRole("heading", { level: 3, name: "Privacy Policy" })).toBeVisible();
    await page.goBack();
    await expect(searchInput).toHaveValue("zzqjxvqwzjxzvqx");
    await expect(page.getByText(/No results found for/)).toBeVisible();
    expect(searchRequests).toEqual(["/search-index.json"]);
  });
});
