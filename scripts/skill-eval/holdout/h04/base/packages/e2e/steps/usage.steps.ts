import { createBdd } from "playwright-bdd";
import { test } from "../src/fixtures/test";

const { Given, When } = createBdd(test);

Given(
  "会議室 {string} に今日の予約が {int} 件、明日の予約が {int} 件ある",
  async ({ roomPage }, room: string, today: number, tomorrow: number) => {
    throw new Error("Pending implementation");
  },
);

Given("会議室 {string} に今日の予約が {int} 件ある", async ({ roomPage }, room: string, today: number) => {
  throw new Error("Pending implementation");
});

When("会議室 {string} を選ぶ", async ({ roomPage }, room: string) => {
  throw new Error("Pending implementation");
});
