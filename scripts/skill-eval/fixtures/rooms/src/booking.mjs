import { MESSAGES } from "./messages.mjs";

export const SLOT_MINUTES = 30;
export const MAX_MINUTES = 120;
export const CANCEL_DEADLINE_MINUTES = 60;

const minutes = (hhmm) => {
  const [hours, mins] = hhmm.split(":").map(Number);
  return hours * 60 + mins;
};

// 時間帯が重なるか。終了時刻ちょうどに始まる予約も、いまは重なりとして扱っている。
const overlaps = (a, b) => minutes(a.start) <= minutes(b.end) && minutes(b.start) <= minutes(a.end);

export function book(existing, request) {
  const length = minutes(request.end) - minutes(request.start);
  if (length > MAX_MINUTES) return { ok: false, message: MESSAGES.tooLong };
  if (existing.some((other) => other.room === request.room && overlaps(other, request))) {
    return { ok: false, message: MESSAGES.overlap };
  }
  return { ok: true, message: MESSAGES.booked };
}

export function cancel(booking, nowMinutesBeforeStart) {
  if (nowMinutesBeforeStart < CANCEL_DEADLINE_MINUTES) {
    return { ok: false, message: MESSAGES.tooLateToCancel };
  }
  return { ok: true, message: MESSAGES.cancelled };
}
