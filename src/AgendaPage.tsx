import { TimeInput } from "./TimeInput";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { apiRequest, errorMessage, updateLessonAttendance, type AttendanceResult, type MakeupCase, type Registration, type ScheduledLesson } from "./api";
import AttendanceActions from "./AttendanceActions";
import { attendanceResultMessage, attendanceStatusIcon, attendanceStatusLabel } from "./AttendanceActions";
import Icon from "./Icons";
import ReplacementsPanel from "./ReplacementsPanel";

function localDay(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function displayDay(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(new Date(`${value}T12:00:00`));
}

function displayTime(value: string) {
  return value.slice(0, 5);
}

export default function AgendaPage() {
  const [day, setDay] = useState(localDay);
  const [view, setView] = useState<"agenda" | "replacements">("agenda");
  const [lessonRefresh, setLessonRefresh] = useState(0);
  const [students, setStudents] = useState<Registration[]>([]);
  const [lessons, setLessons] = useState<ScheduledLesson[]>([]);
  const [studentId, setStudentId] = useState("");
  const [startTime, setStartTime] = useState("");
  const [studentsLoading, setStudentsLoading] = useState(true);
  const [lessonsLoading, setLessonsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [attendanceFeedback, setAttendanceFeedback] = useState<{ lessonId: number; kind: "success" | "error"; message: string; status?: AttendanceResult } | null>(null);
  const [busy, setBusy] = useState<number | "creating" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<Registration[]>("/api/lessons/students/", { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setStudents(data);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoadError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setStudentsLoading(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLessonsLoading(true);
    setLoadError("");
    void apiRequest<ScheduledLesson[]>(`/api/lessons/?day=${encodeURIComponent(day)}`, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setLessons(data);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoadError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLessonsLoading(false);
      });
    return () => controller.abort();
  }, [day, lessonRefresh]);

  async function createLesson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!studentId || !startTime || busy !== null || loadError) return;
    setBusy("creating");
    setActionError("");
    setNotice("");
    try {
      const lesson = await apiRequest<ScheduledLesson>("/api/lessons/", {
        method: "POST",
        body: JSON.stringify({
          registration: Number(studentId),
          lesson_date: day,
          start_time: startTime,
        }),
      });
      setLessons((current) => [...current, lesson].sort(
        (a, b) => a.start_time.localeCompare(b.start_time) || a.id - b.id,
      ));
      setStudentId("");
      setStartTime("");
      setNotice("Aula agendada.");
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function updateAttendance(lesson: ScheduledLesson, attendanceStatus: AttendanceResult) {
    if (busy !== null || attendanceStatus === lesson.attendance_status) return;
    setBusy(lesson.id);
    setAttendanceFeedback(null);
    setActionError("");
    setNotice("");
    try {
      const updated = await updateLessonAttendance(lesson.id, attendanceStatus);
      if (!updated) return;
      setLessons((current) => current.map((item) => item.id === lesson.id ? updated : item));
      setAttendanceFeedback({
        lessonId: lesson.id,
        kind: "success",
        status: attendanceStatus,
        message: updated.attendance_notice || attendanceResultMessage(attendanceStatus),
      });
    } catch (error) {
      setAttendanceFeedback({ lessonId: lesson.id, kind: "error", message: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }

  async function generateMakeup(lesson: ScheduledLesson) {
    if (busy !== null || lesson.attendance_status !== "notice") return;
    setBusy(lesson.id);
    setActionError("");
    setNotice("");
    try {
      await apiRequest<MakeupCase>(`/api/lessons/${lesson.id}/makeup/`, {
        method: "POST",
        body: JSON.stringify({ generate: true }),
      });
      setNotice(`Reposição de ${lesson.student_name} criada como pendente. Você pode agendá-la na aba Reposições.`);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  function selectDay(value: string) {
    setDay(value);
    setNotice("");
    setActionError("");
  }

  function moveDay(offset: number) {
    const next = new Date(`${day}T12:00:00`);
    next.setDate(next.getDate() + offset);
    selectDay(localDay(next));
  }

  return (
    <div className="agenda-page">
      <div className="agenda-tabs" role="group" aria-label="Visão da agenda">
        <button type="button" aria-pressed={view === "agenda"}
          className={view === "agenda" ? "agenda-tab agenda-tab-active" : "agenda-tab"}
          onClick={() => setView("agenda")}>Agenda</button>
        <button type="button" aria-pressed={view === "replacements"}
          className={view === "replacements" ? "agenda-tab agenda-tab-active" : "agenda-tab"}
          onClick={() => setView("replacements")}>Reposições</button>
      </div>

      {view === "replacements" ? (
        <ReplacementsPanel
          onChanged={() => setLessonRefresh((current) => current + 1)}
          onOpenAgenda={(replacementDay) => {
            setDay(replacementDay);
            setView("agenda");
            setNotice("");
            setActionError("");
          }}
        />
      ) : <>
      <section className="panel-card agenda-day-panel" aria-label="Dia da agenda">
        <div className="section-heading agenda-day-heading">
          <div>
            <h2><time dateTime={day}>{displayDay(day)}</time></h2>
          </div>
          <div className="agenda-date-controls">
            <button type="button" className="secondary agenda-day-step" aria-label="Dia anterior" disabled={busy !== null} onClick={() => moveDay(-1)}>‹</button>
            <label className="agenda-date-label">
              <span>Data</span>
              <input aria-label="Data da agenda" type="date" value={day} disabled={busy !== null}
                onChange={(event) => event.target.value && selectDay(event.target.value)} />
            </label>
            <button type="button" className="secondary agenda-day-step" aria-label="Próximo dia" disabled={busy !== null} onClick={() => moveDay(1)}>›</button>
            <button type="button" className="secondary agenda-today" disabled={busy !== null} onClick={() => selectDay(localDay())}>Hoje</button>
          </div>
        </div>
      </section>

      {notice && <p className="notice notice-success agenda-notice" role="status">{notice}</p>}
      {actionError && <p className="notice notice-error agenda-notice" role="alert">{actionError}</p>}
      {loadError && <p className="notice notice-error agenda-notice" role="alert">{loadError}</p>}

      <div className="agenda-columns">
        <section className="panel-card agenda-list-panel" aria-labelledby="agenda-list-title">
          <div className="section-heading agenda-list-heading">
            <div>
              <h2 id="agenda-list-title">Aulas</h2>
            </div>
            {!lessonsLoading && !loadError && (
              <span className="agenda-lesson-count">{lessons.length} {lessons.length === 1 ? "aula" : "aulas"}</span>
            )}
          </div>
          {lessonsLoading ? (
            <div className="agenda-loading-rows" role="status" aria-label="Atualizando horários">
              <span /><span /><span />
            </div>
          ) : loadError ? null : lessons.length === 0 ? (
            <p className="empty-state" role="status">Nenhuma aula agendada para este dia.</p>
          ) : (
            <div className="lesson-list" key={day}>
              {lessons.map((lesson) => (
                <article className="lesson-row" key={lesson.id}>
                  <time className="lesson-time" dateTime={`${lesson.lesson_date}T${lesson.start_time}`}>
                    {displayTime(lesson.start_time)}
                  </time>
                  <div className="lesson-content">
                    {attendanceFeedback?.lessonId === lesson.id && <p className={attendanceFeedback.kind === "success" ? "today-feedback" : "notice notice-error lesson-attendance-feedback"}
                      role={attendanceFeedback.kind === "success" ? "status" : "alert"} aria-live="polite">
                      {attendanceFeedback.kind === "success" && attendanceFeedback.status && <Icon name={attendanceStatusIcon(attendanceFeedback.status)} size={17} />}
                      {attendanceFeedback.message}
                    </p>}
                    <div className="lesson-heading-row">
                      <h3>{lesson.student_name}</h3>
                      <span className={`lesson-status lesson-status-${lesson.attendance_status}`} role="status">
                        {attendanceStatusLabel(lesson.attendance_status)}
                      </span>
                    </div>
                    <div className="lesson-actions">
                      <AttendanceActions
                        status={lesson.attendance_status}
                        disabled={busy !== null}
                        busy={busy === lesson.id}
                        onUpdate={(status) => void updateAttendance(lesson, status)}
                        onGenerateMakeup={() => void generateMakeup(lesson)}
                      />
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="panel-card agenda-create-panel" aria-labelledby="agenda-create-title">
          <h2 id="agenda-create-title">Agendar aula avulsa</h2>
          <form className="form-grid" onSubmit={createLesson}>
            <label>
              Aluno
              <select required value={studentId} disabled={studentsLoading || Boolean(loadError) || busy !== null}
                onChange={(event) => setStudentId(event.target.value)}>
                <option value="">Selecione…</option>
                {students.map((student) => <option key={student.id} value={student.id}>{student.name} · {student.plan}</option>)}
              </select>
            </label>
            {!studentsLoading && students.length === 0 && !loadError && (
              <p className="empty-state">Nenhum aluno com revisão concluída. Revise um cadastro antes de agendar uma aula.</p>
            )}
            <label>
              Horário
              <TimeInput value={startTime} disabled={busy !== null} onChange={setStartTime} />
            </label>
            <button className="agenda-submit" disabled={!studentId || !startTime || studentsLoading || Boolean(loadError) || busy !== null}
              aria-busy={busy === "creating"}>
              {busy === "creating" ? "Agendando…" : "Agendar aula"}
            </button>
          </form>
        </section>
      </div>
      </>}
    </div>
  );
}
