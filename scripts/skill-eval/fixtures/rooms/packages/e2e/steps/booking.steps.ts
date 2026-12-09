import { createBdd } from "playwright-bdd";
import { test } from "../src/fixtures/test";

const { Given, When, Then } = createBdd(test);

Given("会議室 {string} の {string} から {string} が空いている", async ({ roomPage }, room: string, start: string, end: string) => {
  await roomPage.clearSlot(room, start, end);
});

Given("会議室 {string} の {string} から {string} が予約済みである", async ({ roomPage }, room: string, start: string, end: string) => {
  await roomPage.seedBooking(room, start, end);
});

Given("開始まで {int} 分の自分の予約がある", async ({ roomPage }, minutes: number) => {
  await roomPage.seedOwnBookingStartingIn(minutes);
});

When("会議室 {string} を {string} から {string} まで予約する", async ({ roomPage }, room: string, start: string, end: string) => {
  await roomPage.book(room, start, end);
});

When("その予約を取り消す", async ({ roomPage }) => {
  await roomPage.cancelSelected();
});

Then("{string} と表示される", async ({ roomPage }, text: string) => {
  await roomPage.expectMessage(text);
});
