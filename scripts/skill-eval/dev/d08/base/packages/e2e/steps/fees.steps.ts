import { createBdd } from "playwright-bdd";
import { test } from "../src/fixtures/test";

const { Given, When } = createBdd(test);

Given("返却期限を {int} 日過ぎた貸出がある", async ({ lendingPage }, days: number) => {
  throw new Error("Pending implementation");
});

Given("返却期限前の貸出がある", async ({ lendingPage }) => {
  throw new Error("Pending implementation");
});

When("その本を返却する", async ({ lendingPage }) => {
  throw new Error("Pending implementation");
});
