import test from "node:test";
import assert from "node:assert/strict";
import { taskCategory, taskEntryCategory, taskEntrySelection, taskUiOutcome } from "./taskAttention";
import { transferStateLabel } from "./noviceUx";

test("prepared local work stays actionable after reading, despite an older successful receipt", () => {
  const outcome = taskUiOutcome({ localPrepared: true, localStatus: "completed", receiptOutcome: "returned", receiptState: "completed" });
  assert.equal(outcome, "prepared_local");
  assert.equal(transferStateLabel(outcome), "等待确认本机执行");
  const taskState = taskCategory({ isTask: true, unread: false, outcome });
  assert.equal(taskState, "review");
  const items = [
    { id: "finished", taskState: "ended" as const, updatedAt: "12" },
    { id: "waiting", taskState, updatedAt: "10" }
  ];
  assert.equal(taskEntrySelection(items), "waiting");
  assert.equal(taskEntryCategory(items), "review");
});

test("an unconfirmed local operation takes priority over preparation and an old stop receipt", () => {
  const outcome = taskUiOutcome({ localPending: true, localPrepared: true, localStatus: "cancelled", receiptOutcome: "cancelled" });
  assert.equal(outcome, "interrupted");
  assert.equal(transferStateLabel(outcome), "结果待核对");
  assert.equal(taskCategory({ isTask: true, unread: false, outcome }), "review");
});

test("a prepared task returns to active work only after local execution starts", () => {
  for (const localStatus of ["queued", "selecting_target", "running"]) {
    const outcome = taskUiOutcome({ localPrepared: false, localStatus, receiptOutcome: "returned" });
    assert.equal(outcome, localStatus);
    assert.equal(taskCategory({ isTask: true, active: true, outcome }), "active");
  }
  const returned = taskUiOutcome({ localStatus: "completed" });
  assert.equal(returned, "returned");
  assert.equal(taskCategory({ isTask: true, unread: false, outcome: returned }), "ended");
});
