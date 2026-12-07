export const MESSAGES = {
  loanLimit: "貸出できる上限は5冊です",
  noMoreExtension: "これ以上延長できません",
  forbidden: "この貸出は操作できません",
  extended: "返却期限を延長しました",
};

export function dueLabel(isoDate) {
  return `返却期限: ${isoDate}`;
}
