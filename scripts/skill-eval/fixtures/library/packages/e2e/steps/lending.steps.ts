import { createBdd } from "playwright-bdd";
import { test } from "../src/fixtures/test";

const { Given, When, Then } = createBdd(test);

Given("利用者が本を {int} 冊借りている", async ({ lendingPage }, count: number) => {
  await lendingPage.seedLoans(count);
});

Given("今日は {string} である", async ({ lendingPage }, isoDate: string) => {
  await lendingPage.setToday(isoDate);
});

Given("利用者が {int} 回延長した貸出がある", async ({ lendingPage }, times: number) => {
  await lendingPage.seedExtendedLoan(times);
});

When("本を {int} 冊借りる", async ({ lendingPage }, count: number) => {
  await lendingPage.borrow(count);
});

When("その貸出を延長する", async ({ lendingPage }) => {
  await lendingPage.extendSelectedLoan();
});

Then("貸出が完了する", async ({ lendingPage }) => {
  await lendingPage.expectLoanCompleted();
});

Then("{string} と表示される", async ({ lendingPage }, text: string) => {
  await lendingPage.expectMessage(text);
});
