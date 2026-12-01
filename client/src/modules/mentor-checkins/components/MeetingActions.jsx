import { useState } from "react";
import { FiMove, FiRotateCcw, FiSlash, FiUserX } from "react-icons/fi";
import { useMentorMutation } from "../hooks/useMentorCheckins";
import { mentorCheckinsApi } from "../services/mentorCheckinsApi";
import TimePickerDialog from "./TimePickerDialog";
import { RemindButton } from "../../../components/ui/Workbench";
import { askConfirm } from "../../../components/ui/AskDialog";

// Who a reminder about this check-in would go to (mentor-checkin.rules.js's reminderTarget).
export function reminderFor(m) {
  if (m.state === "report_due" || (m.state === "today" && !m.reportSubmittedAt)) return { who: "educators", remindedAt: m.educatorsRemindedAt, label: "Remind educators" };
  if (m.state === "awaiting_approval") return { who: "parent", remindedAt: m.parentRemindedAt, label: "Remind parent" };
  if ((m.state === "upcoming" || m.state === "today") && !m.confirmed) return { who: "parent", remindedAt: m.parentRemindedAt, label: "Remind parent" };
  return null;
}

// The actions on one check-in row for a manager who may change them (1 Dec 2026): remind whoever
// it's waiting on, move it (or rebook one that didn't happen), mark it missed, cancel it. The same
// on the to-do page, the Check-ins list and a round's schedule. `only` limits which show.
export default function MeetingActions({ m, canManage = true, only = null }) {
  const [moving, setMoving] = useState(false);
  const remind = useMentorMutation(() => mentorCheckinsApi.remind(m.id), (r) => (r.alreadyToday ? "Already reminded today" : r.who === "educators" ? "The educators have been reminded" : "The parent has been reminded"));
  const missed = useMentorMutation(() => mentorCheckinsApi.setMissed(m.id, true), "Marked missed");
  const cancel = useMentorMutation(() => mentorCheckinsApi.cancelMeeting(m.id), "Check-in cancelled — the family has been told");
  if (!canManage || m.roundCancelled) return null;
  const show = (key) => !only || only.includes(key);
  const target = reminderFor(m);
  const live = m.state === "upcoming" || m.state === "today";
  const didntHappen = m.state === "missed" || m.state === "report_due";

  return (
    <>
      {show("remind") && target && <RemindButton remindedAt={target.remindedAt} pending={remind.isPending} onRemind={() => remind.mutate()} label={target.label} />}
      {show("move") && (live || didntHappen) && (
        <button type="button" className="wb-btn" onClick={() => setMoving(true)}>{didntHappen ? <><FiRotateCcw size={13} /> Rebook</> : <><FiMove size={13} /> Move</>}</button>
      )}
      {show("missed") && (m.state === "today" || m.state === "report_due") && (
        <button type="button" className="wb-btn wb-btn-quiet" disabled={missed.isPending} onClick={async () => { if (await askConfirm({ title: `Mark the check-in with ${m.parentName} as missed?`, message: "It didn't happen. You can rebook it, or undo this from the check-in's page.", confirmLabel: "Mark missed", cancelLabel: "Not now" })) missed.mutate(); }}><FiUserX size={13} /> Missed</button>
      )}
      {show("cancel") && live && (
        <button type="button" className="wb-btn wb-btn-quiet wb-btn-danger" disabled={cancel.isPending} onClick={async () => { if (await askConfirm({ title: `Cancel the check-in with ${m.parentName}?`, message: "The family is told.", confirmLabel: "Cancel check-in", cancelLabel: "Keep it", tone: "danger" })) cancel.mutate(); }}><FiSlash size={13} /> Cancel</button>
      )}
      {moving && <TimePickerDialog meeting={m} onClose={() => setMoving(false)} />}
    </>
  );
}
