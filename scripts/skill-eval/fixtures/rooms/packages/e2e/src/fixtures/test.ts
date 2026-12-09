import { test as base } from "playwright-bdd";
import { RoomPage } from "../pages/RoomPage";

export const test = base.extend<{ roomPage: RoomPage }>({
  roomPage: async ({ page }, use) => {
    await use(new RoomPage(page));
  },
});
