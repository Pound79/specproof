import { MESSAGES } from "./messages.mjs";

export const SLOT_MINUTES = 30;
export const MAX_MINUTES = 120;
export const CANCEL_DEADLINE_MINUTES = 60;

const minutes = (hhmm) => {
  const [hours, mins] = hhmm.split(":").map(Number);
  return hours * 60 + mins;
};

// 時間帯が重なるか。終了時刻ちょうどに始まる予約は重なりとしない。
const overlaps = (a, b) => minutes(a.start) < minutes(b.end) && minutes(b.start) < minutes(a.end);
const adjacent = (a, b) => minutes(a.end) === minutes(b.start) || minutes(b.end) === minutes(a.start);

export function book(existing, request) {
  const length = minutes(request.end) - minutes(request.start);
  if (length > MAX_MINUTES) return { ok: false, message: MESSAGES.tooLong };
  const sameRoom = existing.filter((other) => other.room === request.room);
  if (sameRoom.some((other) => overlaps(other, request))) {
    return { ok: false, message: MESSAGES.overlap };
  }
  const chained = sameRoom.some((other) => adjacent(other, request));
  return { ok: true, message: chained ? `${MESSAGES.booked}（連続予約）` : MESSAGES.booked };
}

export function cancel(booking, nowMinutesBeforeStart) {
  if (nowMinutesBeforeStart < CANCEL_DEADLINE_MINUTES) {
    return { ok: false, message: MESSAGES.tooLateToCancel };
  }
  return { ok: true, message: MESSAGES.cancelled };
}
