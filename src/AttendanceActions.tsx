import type { AttendanceResult, ScheduledLesson } from "./api";
import Icon, { type IconName } from "./Icons";

const results: Array<{
  value: AttendanceResult;
  label: string;
  icon: IconName;
  className: string;
}> = [
  { value: "present", label: "Presente", icon: "present", className: "attendance-result-present" },
  { value: "notice", label: "Avisou com antecedência", icon: "today", className: "attendance-result-notice" },
  { value: "absent", label: "Falta sem aviso", icon: "absent", className: "attendance-result-absent" },
  { value: "cancelled_by_owner", label: "Cancelada pela Letícia", icon: "close", className: "attendance-result-cancelled" },
];

export function attendanceStatusLabel(status: ScheduledLesson["attendance_status"]) {
  switch (status) {
    case "scheduled": return "Agendada";
    case "present": return "Presente";
    case "notice": return "Avisou com antecedência";
    case "absent": return "Falta sem aviso";
    case "cancelled_by_owner": return "Cancelada pela Letícia";
    case "legacy_absence": return "Falta antiga · motivo não registrado";
  }
}

export function attendanceResultMessage(status: AttendanceResult) {
  switch (status) {
    case "present": return "Presença registrada. A aula foi concluída sem reposição.";
    case "notice": return "Aviso antecipado registrado. Você pode decidir se gera uma reposição na aba Reposições.";
    case "absent": return "Falta registrada no histórico sem gerar reposição.";
    case "cancelled_by_owner": return "Cancelamento registrado. Uma reposição pendente foi criada.";
    case "legacy_absence": return "Falta antiga com motivo não registrado.";
  }
}

export function attendanceStatusIcon(status: AttendanceResult): IconName {
  if (status === "notice") return "today";
  if (status === "cancelled_by_owner") return "close";
  if (status === "legacy_absence") return "absent";
  return status;
}

export default function AttendanceActions({
  status,
  disabled,
  busy,
  onUpdate,
  onGenerateMakeup,
}: {
  status: ScheduledLesson["attendance_status"];
  disabled: boolean;
  busy: boolean;
  onUpdate: (status: AttendanceResult) => void;
  onGenerateMakeup?: () => void;
}) {
  const selected = results.find((result) => result.value === status);

  return (
    <>
    <details className="attendance-result-menu">
      <summary aria-disabled={disabled}>
        {busy ? "Salvando resultado…" : status === "scheduled" ? "Registrar resultado" : "Corrigir resultado"}
      </summary>
      <div className="attendance-result-options" role="group" aria-label="Resultado da aula">
        {results.map((result) => (
          <button
            key={result.value}
            type="button"
            className={`attendance-result ${result.className}${result.value === status ? " attendance-result-selected" : ""}`}
            disabled={disabled}
            aria-busy={busy}
            aria-pressed={result.value === status}
            onClick={() => onUpdate(result.value)}
          >
            <Icon name={result.icon} size={17} />
            {selected?.value === result.value ? `Manter: ${result.label}` : result.label}
          </button>
        ))}
      </div>
    </details>
    {status === "notice" && onGenerateMakeup && (
      <button
        type="button"
        className="attendance-generate-makeup"
        disabled={disabled || busy}
        onClick={onGenerateMakeup}
      >
        Gerar reposição pendente
      </button>
    )}
    </>
  );
}
