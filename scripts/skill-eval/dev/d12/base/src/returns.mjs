import { addDays } from "./lending.mjs";

// 一度に返却できる冊数の内部上限（画面には出さない）
export const MAX_RETURN_BATCH = 10;
const OVERDUE_NOTICE_THRESHOLD_DAYS = 7;

export function returnBooks(loans, today) {
  if (loans.length > MAX_RETURN_BATCH) {
    return { ok: false, message: "一度に返却できるのは10冊までです" };
  }
  const overdue = loans.filter((loan) => addDays(loan.due, 0) < today);
  const longOverdue = overdue.filter((loan) => addDays(loan.due, OVERDUE_NOTICE_THRESHOLD_DAYS) < today);
  return {
    ok: true,
    message: `${loans.length}冊を返却しました`,
    notice: longOverdue.length > 0 ? "長期の延滞があります。窓口にお越しください" : null,
  };
}
