import { createBdd } from "playwright-bdd";
import { test } from "../src/fixtures/test";

const { Given, When } = createBdd(test);

Given(
  "会議室 {string} の毎週月曜 {string} から {string} が {int} 週分空いている",
  async ({ roomPage }, room: string, start: string, end: string, weeks: number) => {
    throw new Error("Pending implementation");
  },
);

When(
  "会議室 {string} を毎週月曜 {string} から {string} まで {int} 週分予約する",
  async ({ roomPage }, room: string, start: string, end: string, weeks: number) => {
    throw new Error("Pending implementation");
  },
);
