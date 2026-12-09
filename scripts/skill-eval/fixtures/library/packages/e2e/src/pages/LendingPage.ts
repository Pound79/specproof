import { expect, type Page } from "@playwright/test";
import { TEXT } from "../config/text";

export class LendingPage {
  constructor(private readonly page: Page) {}

  async seedLoans(count: number) {
    await this.page.goto(`/test-support/seed?loans=${count}`);
  }

  async seedExtendedLoan(times: number) {
    await this.page.goto(`/test-support/seed?extended=${times}`);
  }

  async seedOwnLoans(count: number) {
    await this.page.goto(`/test-support/seed?own=${count}`);
  }

  async seedOthersLoan() {
    await this.page.goto("/test-support/seed?others=1");
  }

  async selectOwnLibraryItem() {
    await this.page.goto("/librarian/items?library=own");
  }

  async setToday(isoDate: string) {
    await this.page.goto(`/test-support/clock?today=${isoDate}`);
  }

  async borrow(count: number) {
    await this.page.getByRole("spinbutton", { name: TEXT.borrowCount }).fill(String(count));
    await this.page.getByRole("button", { name: TEXT.borrow }).click();
  }

  async extendSelectedLoan() {
    await this.page.getByRole("button", { name: TEXT.extend }).click();
  }

  async registerLoanForPatron() {
    await this.page.getByRole("button", { name: TEXT.registerLoan }).click();
  }

  async expectLoanCompleted() {
    await expect(this.page.getByText(TEXT.loanCompleted)).toBeVisible();
  }

  async expectExtensionCompleted() {
    await expect(this.page.getByText(TEXT.extensionCompleted)).toBeVisible();
  }

  async expectMessage(text: string) {
    await expect(this.page.getByText(text)).toBeVisible();
  }
}
