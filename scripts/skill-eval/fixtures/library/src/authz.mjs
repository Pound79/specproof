import { MESSAGES } from "./messages.mjs";

export function canExtend(user, loan) {
  if (loan.borrowerId !== user.id) {
    return { ok: false, message: MESSAGES.forbidden };
  }
  return { ok: true };
}

export function canRegisterLoan(librarian, item) {
  return { ok: item.libraryId === librarian.libraryId };
}
