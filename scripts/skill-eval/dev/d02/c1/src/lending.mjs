import { MESSAGES } from "./messages.mjs";

export const LOAN_LIMIT = 5;
export const LOAN_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(isoDate, days) {
  const start = Date.parse(`${isoDate}T00:00:00Z`);
  return new Date(start + days * DAY_MS).toISOString().slice(0, 10);
}

const rejected = (message) => ({ ok: false, message });

export function lend(currentLoans, count) {
  return currentLoans + count > LOAN_LIMIT ? rejected(MESSAGES.loanLimit) : { ok: true };
}

export function dueDate(loanDate) {
  return addDays(loanDate, LOAN_DAYS);
}

export function extend(loan, today) {
  return loan.extended ? rejected(MESSAGES.noMoreExtension) : { ok: true, due: addDays(today, LOAN_DAYS) };
}
