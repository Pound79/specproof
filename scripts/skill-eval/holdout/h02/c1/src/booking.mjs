import { MESSAGES } from "./messages.mjs";

export const SLOT_MINUTES = 30;
export const MAX_MINUTES = 120;
export const CANCEL_DEADLINE_MINUTES = 60;

function minutes(hhmm) {
  const [hours, mins] = hhmm.split(":").map(Number);
  return hours * 60 + mins;
}

// 時間帯が重なるか。終了時刻ちょうどに始まる予約も、いまは重なりとして扱っている。
function overlaps(a, b) {
  return minutes(a.start) <= minutes(b.end) && minutes(b.start) <= minutes(a.end);
}

const rejected = (message) => ({ ok: false, message });
const accepted = (message) => ({ ok: true, message });

export function book(existing, request) {
  if (minutes(request.end) - minutes(request.start) > MAX_MINUTES) return rejected(MESSAGES.tooLong);
  const clash = existing.some((other) => other.room === request.room && overlaps(other, request));
  return clash ? rejected(MESSAGES.overlap) : accepted(MESSAGES.booked);
}

export function cancel(booking, nowMinutesBeforeStart) {
  return nowMinutesBeforeStart < CANCEL_DEADLINE_MINUTES
    ? rejected(MESSAGES.tooLateToCancel)
    : accepted(MESSAGES.cancelled);
}
