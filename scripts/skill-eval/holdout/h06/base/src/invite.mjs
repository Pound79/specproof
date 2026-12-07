// 予約の参加者に招待を送る。外部のカレンダーサービスへの送信は calendarClient が行う。
export const INVITE_RETRY_LIMIT = 3;

export async function sendInvites(booking, attendees, calendarClient) {
  if (attendees.length === 0) {
    return { ok: false, message: "参加者を1人以上選んでください" };
  }
  let attempt = 0;
  while (attempt < INVITE_RETRY_LIMIT) {
    attempt += 1;
    const result = await calendarClient.createEvent({
      title: booking.title,
      room: booking.room,
      start: booking.start,
      end: booking.end,
      attendees,
    });
    if (result.ok) {
      return { ok: true, message: `${attendees.length}人に招待を送りました` };
    }
  }
  return { ok: false, message: "招待を送れませんでした。時間をおいて再度お試しください" };
}
