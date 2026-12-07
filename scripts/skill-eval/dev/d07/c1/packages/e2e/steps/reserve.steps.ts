import { createBdd } from "playwright-bdd";
import { test } from "../src/fixtures/test";

const { Given, When, Then } = createBdd(test);

Given("貸出中の本がある", async () => {
  throw new Error("Pending implementation");
});

Given("貸出中の本をすでに予約している", async () => {
  throw new Error("Pending implementation");
});

When("その本を予約する", async () => {
  throw new Error("Pending implementation");
});

Then("予約が完了する", async () => {
  throw new Error("Pending implementation");
});
