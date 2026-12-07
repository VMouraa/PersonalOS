import type { ScheduledLesson } from "./api";
import Icon from "./Icons";

export default function AttendanceActions({
  status,
  disabled,
  busy,
  onUpdate,
}: {
  status: ScheduledLesson["attendance_status"];
  disabled: boolean;
  busy: boolean;
  onUpdate: (status: Exclude<ScheduledLesson["attendance_status"], "scheduled">) => void;
}) {
  if (status === "scheduled") {
    return (
      <>
        <button type="button" disabled={disabled} aria-busy={busy} onClick={() => onUpdate("present")}>
          <Icon name="present" size={17} />
          Presente
        </button>
        <button type="button" className="secondary" disabled={disabled} aria-busy={busy}
          onClick={() => onUpdate("absent")}>
          <Icon name="absent" size={17} />
          Falta
        </button>
      </>
    );
  }

  if (status === "present") {
    return (
      <button type="button" className="secondary" disabled={disabled} aria-busy={busy}
        onClick={() => onUpdate("absent")}>
        <Icon name="absent" size={17} />
        Marcar falta
      </button>
    );
  }

  return (
    <button type="button" disabled={disabled} aria-busy={busy} onClick={() => onUpdate("present")}>
      <Icon name="present" size={17} />
      Marcar presente
    </button>
  );
}
