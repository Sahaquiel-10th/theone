import test from "node:test";
import assert from "node:assert/strict";
import { mergeTaskSnapshots, recoverTaskDraft } from "./oneStudioState";

test("late task history never replaces a newer live completion", () => {
  const completed = { id: "a", updatedAt: "2026-09-10T02:00:00Z", status: "completed" };
  const result = mergeTaskSnapshots([completed], [{ ...completed, updatedAt: "2026-09-10T01:00:00Z", status: "running" }]);
  assert.deepEqual(result, [completed]);
});
test("task snapshots preserve other background tasks and update only matching ids", () => {
  const a = { id: "a", updatedAt: "1", status: "running" };
  const b = { id: "b", updatedAt: "2", status: "running" };
  assert.deepEqual(mergeTaskSnapshots([a, b], [{ ...a, updatedAt: "3", status: "completed" }]), [{ ...a, updatedAt: "3", status: "completed" }, b]);
});
test("failed send recovery preserves newer notes and deduplicates attachments", () => {
  const sent = { content: "first request", attachments: [{ id: "a" }] };
  const newer = { content: "a follow-up thought", attachments: [{ id: "a" }, { id: "b" }] };
  assert.deepEqual(recoverTaskDraft(sent, newer), { content: "first request\n\na follow-up thought", attachments: [{ id: "a" }, { id: "b" }] });
  assert.equal(newer.content, "a follow-up thought");
});
test("a failed task can restore its own draft without another task's content", () => {
  const sent = { content: "retry me", attachments: [{ id: "a" }] };
  assert.deepEqual(recoverTaskDraft(sent), sent);
});

test("an approved new round replaces the old result even with an older clock and drops the old event log", () => {
  const previous = { id: "a", updatedAt: "10", status: "completed", activity: [{ text: "old result" }] };
  const next = { id: "a", updatedAt: "09", status: "queued", reportRound: 1 };
  const delayed = { ...previous, updatedAt: "11", status: "running" };
  const snapshots = mergeTaskSnapshots<typeof previous | typeof next>([previous], [next, delayed]);
  assert.deepEqual(snapshots, [next]);
  assert.equal("activity" in snapshots[0], false);
});

test("same-round list snapshots retain the event log until a fresh detailed snapshot replaces it", () => {
  const list = { id: "a", reportRound: 3, updatedAt: "12", status: "running" };
  const live = { ...list, updatedAt: "11", activity: [{ text: "checking inputs" }] };
  const retained = mergeTaskSnapshots<typeof list | typeof live>([live], [list]);
  assert.deepEqual(retained, [{ ...list, activity: live.activity }]);
  assert.equal("activity" in list, false);
  const detailed = { ...list, updatedAt: "13", status: "completed", activity: [{ text: "done" }] };
  assert.deepEqual(mergeTaskSnapshots(retained, [detailed]), [detailed]);
});

test("late progress and same-timestamp pending flags cannot reopen a confirmed result", () => {
  for (const status of ["completed", "failed", "cancelled"]) {
    const confirmed = { id: "a", reportRound: 2, updatedAt: "12", status };
    for (const stale of ["queued", "selecting_target", "running"]) {
      assert.deepEqual(mergeTaskSnapshots([confirmed], [{ ...confirmed, status: stale, updatedAt: "13" }]), [confirmed]);
    }
    for (const flag of ["resultDeliveryPending", "requiresExecutionCheck"]) {
      const pending = { ...confirmed, [flag]: true };
      assert.deepEqual(mergeTaskSnapshots([confirmed], [pending]), [confirmed]);
      assert.deepEqual(mergeTaskSnapshots([pending], [confirmed]), [confirmed]);
    }
  }
});
