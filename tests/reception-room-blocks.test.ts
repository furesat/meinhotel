import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blocksByRoomInView, type RoomBlock } from "../lib/housekeeping/room-blocks";

const TODAY = "2026-10-01";
const block = (id: string, room: string, start: string, end: string, extra: Partial<RoomBlock> = {}): RoomBlock => ({
  id,
  room_id: room,
  start_date: start,
  end_date: end,
  kind: "out_of_order",
  reason: "Banyo tadilatı",
  ...extra,
});

test("only active blocks overlapping the visible window are drawn", () => {
  const dates = ["2026-10-01", "2026-10-02", "2026-10-03"];
  const map = blocksByRoomInView(
    [
      block("in", "r1", "2026-10-02", "2026-10-05"),
      block("before", "r1", "2026-09-20", "2026-10-01"),
      block("after", "r2", "2026-10-04", "2026-10-06"),
      block("released", "r2", "2026-10-01", "2026-10-02", { released_at: "x" }),
      block("edge", "r2", "2026-10-03", "2026-10-04"),
    ],
    dates,
  );
  assert.deepEqual(map.get("r1")?.map((b) => b.id), ["in"]);
  assert.deepEqual(map.get("r2")?.map((b) => b.id), ["edge"]);
  assert.equal(blocksByRoomInView([block("x", "r1", TODAY, "2026-10-02")], []).size, 0);
});

test("the reception timeline draws blocks without capturing the lane, and treats them as conflicts", () => {
  const src = readFileSync("components/front-office/reception-screen.tsx", "utf8");
  // Bar rendered per room from the visible-window lookup, never interactive
  // (the lane keeps drag-to-create / context menu; touch guards stay intact).
  assert.match(src, /blocksByRoom\.get\(room\.id\)/);
  assert.match(src, /data-room-block=\{block\.id\}[\s\S]{0,200}pointer-events-none/);
  // Client-side placement check mirrors pms_room_has_conflict.
  assert.match(src, /roomBlocks\.some\([\s\S]{0,200}block\.start_date < checkOut && block\.end_date > checkIn/);
  const page = readFileSync("app/(app)/reception/page.tsx", "utf8");
  assert.match(page, /from\("room_blocks"/);
  assert.match(page, /roomBlocks=\{roomBlocks\}/);
});
