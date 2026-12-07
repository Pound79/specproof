import { createBdd } from "playwright-bdd";
import { test } from "../src/fixtures/test";

const { Given, When, Then } = createBdd(test);

Given("利用者が自分の貸出を {int} 件持っている", async ({ lendingPage }, count: number) => {
  await lendingPage.seedOwnLoans(count);
});

Given("別の利用者の貸出がある", async ({ lendingPage }) => {
  await lendingPage.seedOthersLoan();
});

Given("司書が自館の資料を選んでいる", async ({ lendingPage }) => {
  await lendingPage.selectOwnLibraryItem();
});

When("利用者の代わりに貸出を登録する", async ({ lendingPage }) => {
  await lendingPage.registerLoanForPatron();
});

Then("延長が完了する", async ({ lendingPage }) => {
  await lendingPage.expectExtensionCompleted();
});
