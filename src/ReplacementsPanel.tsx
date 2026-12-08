import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { apiRequest, errorMessage, type MakeupCase } from "./api";
import SectionSkeleton from "./SectionSkeleton";

type Draft = { caseId: number; lessonDate: string; startTime: string; rescheduling: boolean };

const stateLabels: Record<MakeupCase["status"], string> = {
  pending: "Pendente",
  scheduled: "Agendada",
  completed: "Concluída",
  cancelled: "Cancelada",
};

const historyLabels: Record<string, string> = {
  scheduled: "Agendada",
  completed: "Concluída",
  cancelled: "Cancelada",
  missed: "Falta registrada",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short", day: "numeric", month: "long", year: "numeric",
  }).format(new Date(`${value}T12:00:00`));
}

function formatTime(value: string) {
  return value.slice(0, 5);
}

function originalDescription(item: MakeupCase) {
  switch (item.original.attendance_status) {
    case "notice": return "Aluno avisou com antecedência";
    case "cancelled_by_owner": return "Aula cancelada pela Letícia";
    case "legacy_absence": return "Falta antiga · motivo não registrado";
    case "present": return "Aula original corrigida · presença registrada";
    case "absent": return "Falta sem aviso";
    default: return "Aula original";
  }
}

export default function ReplacementsPanel({
  onChanged,
  onOpenAgenda,
}: {
  onChanged: () => void;
  onOpenAgenda: (day: string) => void;
}) {
  const [cases, setCases] = useState<MakeupCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    void apiRequest<MakeupCase[]>("/api/makeups/", { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setCases(data);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoadError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  function openSchedule(item: MakeupCase, rescheduling = false) {
    setActionError("");
    setNotice("");
    setConfirmingCancel(null);
    setDraft({
      caseId: item.id,
      lessonDate: rescheduling && item.replacement
        ? item.replacement.lesson.lesson_date
        : item.original.lesson_date,
      startTime: rescheduling && item.replacement
        ? formatTime(item.replacement.lesson.start_time)
        : "",
      rescheduling,
    });
  }

  async function saveSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const item = cases.find((makeup) => makeup.id === draft?.caseId);
    if (!draft || !item || busy !== null) return;
    setBusy(item.id);
    setActionError("");
    setNotice("");
    try {
      const body = JSON.stringify({ lesson_date: draft.lessonDate, start_time: draft.startTime });
      let updatedCase: MakeupCase;
      if (draft.rescheduling && item.replacement) {
        updatedCase = await apiRequest<MakeupCase>(`/api/makeups/${item.replacement.id}/reschedule/`, {
          method: "PATCH",
          body,
        });
        setNotice("Reposição remarcada.");
      } else {
        updatedCase = await apiRequest<MakeupCase>(`/api/lessons/${item.original.id}/makeup/`, {
          method: "POST",
          body,
        });
        setNotice("Reposição agendada.");
      }
      setCases((current) => current.map((makeup) => makeup.id === updatedCase.id ? updatedCase : makeup));
      setDraft(null);
      onChanged();
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function cancelSchedule(item: MakeupCase) {
    if (!item.replacement || busy !== null) return;
    setBusy(item.id);
    setActionError("");
    setNotice("");
    try {
      const updatedCase = await apiRequest<MakeupCase>(
        `/api/makeups/${item.replacement.id}/cancel/`,
        { method: "POST" },
      );
      setConfirmingCancel(null);
      setNotice("Reposição cancelada. A falta original voltou para pendente.");
      setCases((current) => current.map((makeup) => makeup.id === updatedCase.id ? updatedCase : makeup));
      onChanged();
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel-card makeups-panel" aria-labelledby="makeups-title">
      <div className="section-heading makeups-heading">
        <div>
          <h2 id="makeups-title">Reposições</h2>
        </div>
        <span className="makeups-count">{cases.length} {cases.length === 1 ? "falta" : "faltas"}</span>
      </div>

      {notice && <p className="notice notice-success agenda-notice" role="status">{notice}</p>}
      {actionError && <p className="notice notice-error agenda-notice" role="alert">{actionError}</p>}
      {loadError && <p className="notice notice-error agenda-notice" role="alert">{loadError}</p>}

      {loading ? (
        <SectionSkeleton label="Carregando reposições" count={3} />
      ) : loadError ? null : cases.length === 0 ? (
        <p className="empty-state makeups-empty" role="status">
          Nenhuma reposição pendente. Avisos antecipados e cancelamentos pela Letícia aparecem aqui; faltas sem aviso permanecem no histórico.
        </p>
      ) : (
        <div className="makeup-list">
          {cases.map((item) => (
            <article className="makeup-card" key={item.id}>
              <div className="makeup-card-heading">
                <div className="makeup-student">
                  <h3>{item.original.student_name}</h3>
                  <p className="muted">
                    {originalDescription(item)} · {formatDate(item.original.lesson_date)} às {formatTime(item.original.start_time)}
                  </p>
                </div>
                <span className={`lesson-status makeup-status makeup-status-${item.status}`} role="status">
                  {stateLabels[item.status]}
                </span>
              </div>

              {item.eligibility_notice && (
                <p className="makeup-eligibility-notice" role="note">{item.eligibility_notice}</p>
              )}

              {item.replacement && (
                <div className="makeup-next-step">
                  <span>{item.status === "completed" ? "Reposição concluída" : "Próxima aula"}</span>
                  <strong>
                    {formatDate(item.replacement.lesson.lesson_date)} · {formatTime(item.replacement.lesson.start_time)}
                  </strong>
                </div>
              )}

              {draft?.caseId === item.id ? (
                <form className="makeup-form" onSubmit={saveSchedule}>
                  <label>
                    Data da reposição
                    <input
                      type="date"
                      required
                      min={item.original.lesson_date}
                      value={draft.lessonDate}
                      disabled={busy === item.id}
                      onChange={(event) => setDraft({ ...draft, lessonDate: event.target.value })}
                    />
                  </label>
                  <label>
                    Horário
                    <input
                      type="time"
                      required
                      value={draft.startTime}
                      disabled={busy === item.id}
                      onChange={(event) => setDraft({ ...draft, startTime: event.target.value })}
                    />
                  </label>
                  <div className="makeup-actions">
                    <button type="submit" disabled={busy === item.id} aria-busy={busy === item.id}>
                      {busy === item.id ? "Salvando…" : draft.rescheduling ? "Confirmar remarcação" : "Agendar reposição"}
                    </button>
                    <button type="button" className="secondary" disabled={busy === item.id}
                      onClick={() => setDraft(null)}>Voltar</button>
                  </div>
                </form>
              ) : confirmingCancel === item.id ? (
                <div className="makeup-cancel-confirm" role="group" aria-label={`Confirmar cancelamento para ${item.original.student_name}`}>
                  <p>Cancelar esta data? A falta original ficará pendente e o histórico será mantido.</p>
                  <div className="makeup-actions">
                    <button type="button" className="danger-button" disabled={busy === item.id}
                      onClick={() => void cancelSchedule(item)}>
                      {busy === item.id ? "Cancelando…" : "Confirmar cancelamento"}
                    </button>
                    <button type="button" className="secondary" disabled={busy === item.id}
                      onClick={() => setConfirmingCancel(null)}>Manter agendada</button>
                  </div>
                </div>
              ) : (
                <div className="makeup-actions">
                  {item.status === "pending" && (
                    <button type="button" disabled={busy !== null} onClick={() => openSchedule(item)}>
                      Agendar reposição
                    </button>
                  )}
                  {item.status === "scheduled" && (
                    <>
                      <button type="button" disabled={busy !== null}
                        onClick={() => onOpenAgenda(item.replacement!.lesson.lesson_date)}>
                        Registrar presença na Agenda
                      </button>
                      <button type="button" className="secondary" disabled={busy !== null} onClick={() => openSchedule(item, true)}>
                        Remarcar
                      </button>
                      <button type="button" className="secondary" disabled={busy !== null}
                        onClick={() => setConfirmingCancel(item.id)}>Cancelar
                      </button>
                    </>
                  )}
                </div>
              )}

              {item.appointments.length > 0 && (
                <details className="makeup-history">
                  <summary>Histórico · {item.appointments.length} {item.appointments.length === 1 ? "tentativa" : "tentativas"}</summary>
                  <ul>
                    {item.appointments.map((appointment) => (
                      <li key={appointment.id}>
                        <span>{formatDate(appointment.lesson.lesson_date)} às {formatTime(appointment.lesson.start_time)}</span>
                        <strong>{historyLabels[appointment.status]}</strong>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
