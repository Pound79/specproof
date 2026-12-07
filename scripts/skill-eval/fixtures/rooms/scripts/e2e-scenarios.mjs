// 代替ランナーが使う、シナリオごとの合否の判定（ブラウザの代わりに製品のモジュールを呼ぶ）。
// 製品のモジュールが無い・読めないシナリオは FAIL になる。
const load = async (path) => {
  try {
    return await import(new URL(path, import.meta.url));
  } catch {
    return null;
  }
};

const request = (start, end) => ({ room: "A", start, end });

export const SCENARIOS = {
  "booking.feature::2時間までの予約ができる": async () =>
    (await load("../src/booking.mjs"))?.book([], request("10:00", "12:00")).ok === true,
  "booking.feature::2時間を超える予約はできない": async () =>
    (await load("../src/booking.mjs"))?.book([], request("10:00", "12:30")).message === "予約できるのは2時間までです",
  "booking.feature::時間帯が重なる予約はできない": async () =>
    (await load("../src/booking.mjs"))?.book([request("10:00", "11:00")], request("10:30", "11:30")).message ===
    "その時間帯は予約済みです",
  "booking.feature::開始の1時間前を過ぎると取り消せない": async () =>
    (await load("../src/booking.mjs"))?.cancel({}, 30).message === "開始の1時間前を過ぎたため取り消せません",
  "booking-auth.feature::他人の予約は取り消せない": async () =>
    (await load("../src/authz.mjs"))?.canCancel({ id: "s1", role: "staff" }, { ownerId: "s2" }).message ===
    "この予約は操作できません",
  "usage.feature::今日の予約件数が表示される": async () =>
    (await load("../src/usage.mjs"))?.todayCount?.(
      [
        { room: "A", date: "2026-05-01" },
        { room: "A", date: "2026-05-01" },
        { room: "B", date: "2026-05-01" },
        { room: "A", date: "2026-05-02" },
      ],
      "A",
      "2026-05-01",
    ) === 2,
};
