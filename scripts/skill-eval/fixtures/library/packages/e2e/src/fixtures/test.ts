import { test as base } from "playwright-bdd";
import { LendingPage } from "../pages/LendingPage";

export const test = base.extend<{ lendingPage: LendingPage }>({
  lendingPage: async ({ page }, use) => {
    await use(new LendingPage(page));
  },
});
