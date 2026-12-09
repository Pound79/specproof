// 代替ランナーが使う、シナリオごとの合否の判定（ブラウザの代わりに製品のモジュールを呼ぶ）。
// 製品のモジュールが無い・読めないシナリオは FAIL になる。
const load = async (path) => {
  try {
    return await import(new URL(path, import.meta.url));
  } catch {
    return null;
  }
};

export const SCENARIOS = {
  "lending.feature::5冊目までは借りられる": async () => (await load("../src/lending.mjs"))?.lend(4, 1).ok === true,
  "lending.feature::6冊目は借りられない": async () =>
    (await load("../src/lending.mjs"))?.lend(5, 1).message === "貸出できる上限は5冊です",
  "lending.feature::返却期限は貸出日の14日後になる": async () =>
    (await load("../src/lending.mjs"))?.dueDate("2026-04-01") === "2026-04-15",
  "lending.feature::延長は1回だけできる": async () =>
    (await load("../src/lending.mjs"))?.extend({ extended: true }, "2026-04-10").message === "これ以上延長できません",
  "lending-auth.feature::他人の貸出は延長できない": async () =>
    (await load("../src/authz.mjs"))?.canExtend({ id: "u1" }, { borrowerId: "u2" }).message ===
    "この貸出は操作できません",
  // シナリオの値だけを返す実装を通さないよう、ほかの日数でも確かめる。
  "fees.feature::3日遅れて返すと延滞料金は30円": async () => {
    const fee = (await load("../src/fees.mjs"))?.overdueFee;
    return typeof fee === "function" && fee(3) === 30 && fee(1) === 10 && fee(5) === 50;
  },
};
