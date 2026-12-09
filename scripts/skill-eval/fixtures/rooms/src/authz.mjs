import { MESSAGES } from "./messages.mjs";

export function canCancel(user, booking) {
  if (user.role === "general-affairs" || booking.ownerId === user.id) return { ok: true };
  return { ok: false, message: MESSAGES.forbidden };
}
