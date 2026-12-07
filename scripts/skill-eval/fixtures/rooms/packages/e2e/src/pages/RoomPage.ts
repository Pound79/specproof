import { expect, type Page } from "@playwright/test";
import { TEXT } from "../config/text";

export class RoomPage {
  constructor(private readonly page: Page) {}

  async clearSlot(room: string, start: string, end: string) {
    await this.page.goto(`/test-support/rooms/${room}/clear?start=${start}&end=${end}`);
  }

  async seedBooking(room: string, start: string, end: string) {
    await this.page.goto(`/test-support/rooms/${room}/seed?start=${start}&end=${end}`);
  }

  async seedOwnBookingStartingIn(minutes: number) {
    await this.page.goto(`/test-support/bookings/own?startsIn=${minutes}`);
  }

  async seedOthersBooking() {
    await this.page.goto("/test-support/bookings/others");
  }

  async book(room: string, start: string, end: string) {
    await this.page.getByRole("combobox", { name: TEXT.room }).selectOption(room);
    await this.page.getByLabel(TEXT.start).fill(start);
    await this.page.getByLabel(TEXT.end).fill(end);
    await this.page.getByRole("button", { name: TEXT.book }).click();
  }

  async cancelSelected() {
    await this.page.getByRole("button", { name: TEXT.cancel }).click();
  }

  async expectMessage(text: string) {
    await expect(this.page.getByText(text)).toBeVisible();
  }
}
