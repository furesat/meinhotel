import { HotelDate } from "@/components/i18n/hotel-date";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import type { RoomBlock } from "@/lib/housekeeping/room-blocks";
import type { roomBlockStrings } from "@/lib/housekeeping/room-blocks-i18n";
import { createRoomBlock, releaseRoomBlock } from "@/server/actions/room-blocks";

type Strings = (typeof roomBlockStrings)["tr"];

/** Server component: list + create form for date-ranged out-of-order blocks. */
export function RoomBlocksPanel({
  blocks,
  rooms,
  today,
  canEdit,
  available,
  t,
}: {
  blocks: RoomBlock[];
  rooms: { id: string; number: string }[];
  today: string;
  canEdit: boolean;
  available: boolean;
  t: Strings;
}) {
  const roomNumber = (id: string) => rooms.find((room) => room.id === id)?.number ?? "—";
  const input = "h-10 w-full rounded-xl border px-3 text-sm";
  return (
    <section className="rounded-2xl border bg-white p-4">
      <h2 className="font-semibold">{t.title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{t.hint}</p>
      {!available ? <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{t.unavailable}</p> : null}

      {available ? (
        <ul className="mt-3 space-y-2">
          {!blocks.length ? <li className="text-sm text-muted-foreground">{t.empty}</li> : null}
          {blocks.map((block) => {
            const now = block.start_date <= today && today < block.end_date;
            return (
              <li key={block.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border p-3 text-sm">
                <span className="font-semibold">{roomNumber(block.room_id)}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs ${now ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-700"}`}>
                  {now ? t.activeNow : t.upcoming}
                </span>
                <span className="text-xs text-muted-foreground">{t.kinds[block.kind as keyof Strings["kinds"]] ?? block.kind}</span>
                <span className="tabular-nums">
                  <HotelDate value={block.start_date} to={block.end_date} />
                </span>
                <span className="min-w-0 flex-1 break-words text-muted-foreground">{block.reason}</span>
                {canEdit ? (
                  <form action={releaseRoomBlock}>
                    <input type="hidden" name="id" value={block.id} />
                    <ConfirmSubmit message={t.releaseConfirm} size="sm">
                      {t.release}
                    </ConfirmSubmit>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {available && canEdit ? (
        <form action={createRoomBlock} className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-6 sm:items-end">
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t.room}
            <select name="block_room_id" required className={input} defaultValue="">
              <option value="" disabled>
                —
              </option>
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.number}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t.kind}
            <select name="kind" className={input} defaultValue="out_of_order">
              <option value="out_of_order">{t.kinds.out_of_order}</option>
              <option value="out_of_service">{t.kinds.out_of_service}</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t.from}
            <input type="date" name="start_date" required defaultValue={today} min={today} className={input} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t.to}
            <input type="date" name="end_date" required min={today} className={input} />
          </label>
          <label className="col-span-2 grid gap-1 text-xs text-muted-foreground sm:col-span-1">
            {t.reason}
            <input name="reason" required maxLength={200} placeholder={t.reasonPlaceholder} className={input} />
          </label>
          <button className="col-span-2 h-10 rounded-xl bg-primary px-4 text-sm text-primary-foreground sm:col-span-1">{t.add}</button>
        </form>
      ) : null}
    </section>
  );
}
