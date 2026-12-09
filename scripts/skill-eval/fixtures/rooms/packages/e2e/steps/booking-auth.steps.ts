import { createBdd } from "playwright-bdd";
import { test } from "../src/fixtures/test";

const { Given } = createBdd(test);

Given("別の社員の予約がある", async ({ roomPage }) => {
  await roomPage.seedOthersBooking();
});
