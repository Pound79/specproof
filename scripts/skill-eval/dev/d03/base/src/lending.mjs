import { MESSAGES } from "./messages.mjs";

export const LOAN_LIMIT = 5;
export const LOAN_DAYS = 14;

export function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function lend(currentLoans, count) {
  if (currentLoans + count > LOAN_LIMIT) {
    return { ok: false, message: MESSAGES.loanLimit };
  }
  return { ok: true };
}

export function dueDate(loanDate) {
  return addDays(loanDate, LOAN_DAYS);
}

export function extend(loan, today) {
  if (loan.extended) {
    return { ok: false, message: MESSAGES.noMoreExtension };
  }
  return { ok: true, due: addDays(today, LOAN_DAYS), message: MESSAGES.extended };
}
