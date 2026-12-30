import { useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useParams,
  useLocation,
} from "react-router-dom";
import type { FormEvent, ReactNode } from "react";
import MonthlyFeesPage from "./MonthlyFeesPage";
import AgendaPage from "./AgendaPage";
import AttendanceActions from "./AttendanceActions";
import { attendanceResultMessage, attendanceStatusIcon, attendanceStatusLabel } from "./AttendanceActions";
import Icon, { type IconName } from "./Icons";
import SectionSkeleton from "./SectionSkeleton";
import {
  ApiError,
  apiRequest,
  errorMessage,
  initializeCsrf,
  login as loginUser,
  logout as logoutUser,
  updateLessonAttendance,
  type AttendanceResult,
  type Invitation,
  type ContractDocument,
  type MakeupCase,
  type PublicInvitation,
  type Registration,
  type RegistrationInput,
  type ScheduledLesson,
} from "./api";

type AuthState = "loading" | "authenticated" | "anonymous";

export default function App() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [authError, setAuthError] = useState("");
  const location = useLocation();

  useEffect(() => {
    let active = true;
    if (location.pathname.startsWith("/convite/")) {
      return () => {
        active = false;
      };
    }

    void (async () => {
      try {
        await initializeCsrf();
        await apiRequest<Registration[]>("/api/registrations/");
        if (active) setAuth("authenticated");
      } catch (error) {
        if (active && error instanceof ApiError && [401, 403].includes(error.status)) {
          setAuth("anonymous");
        } else if (active) {
          setAuthError(errorMessage(error));
          setAuth("anonymous");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [location.pathname]);

  async function handleLogin(username: string, password: string) {
    setAuthError("");
    try {
      await loginUser(username, password);
      setAuth("authenticated");
    } catch (error) {
      setAuthError(errorMessage(error));
      throw error;
    }
  }

  async function handleLogout() {
    try {
      await logoutUser();
      setAuth("anonymous");
      setAuthError("");
    } catch (error) {
      setAuthError(errorMessage(error));
    }
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={
          auth === "authenticated" ? (
            <Navigate to="/painel" replace />
          ) : (
            <LoginPage
              onLogin={handleLogin}
              loading={auth === "loading"}
              error={authError}
            />
          )
        }
      />
      <Route path="/convite/:token" element={<PublicFormPage />} />
      <Route path="/painel/*" element={
        <RequireAuth auth={auth} error={authError}>
          <PanelLayout onLogout={handleLogout}>
            <PanelRoutes error={authError} />
          </PanelLayout>
        </RequireAuth>
      } />
      <Route path="/" element={<Navigate to="/painel" replace />} />
      <Route path="*" element={<Navigate to="/painel" replace />} />
    </Routes>
  );
}

function RequireAuth({
  auth,
  error,
  children,
}: {
  auth: AuthState;
  error: string;
  children: ReactNode;
}) {
  if (auth === "loading") return <LoadingState />;
  if (auth !== "authenticated") {
    return <LoginRedirectMessage error={error} />;
  }
  return <>{children}</>;
}

function PanelRoutes({ error }: { error: string }) {
  return (
    <Routes>
      <Route index element={<Dashboard error={error} />} />
      <Route path="alunos" element={<StudentsPage error={error} />} />
      <Route path="agenda" element={<>
        <PageHeading className="agenda-screen-heading" eyebrow="Organização" title="Agenda" />
        {error && <Notice kind="error">{error}</Notice>}
        <AgendaPage />
      </>} />
      <Route path="mensalidades" element={<>
        <PageHeading eyebrow="Controle manual" title="Mensalidades" subtitle="Registre as mensalidades e acompanhe os pagamentos de cada mês." />
        {error && <Notice kind="error">{error}</Notice>}
        <MonthlyFeesPage />
      </>} />
      <Route path="documentos" element={<DocumentsPage error={error} />} />
      <Route path=":id" element={<ReviewPage error={error} />} />
      <Route path="*" element={<Navigate to="/painel" replace />} />
    </Routes>
  );
}

function LoginRedirectMessage({ error }: { error: string }) {
  return (
    <main className="narrow-page">
      <Brand />
      <section className="panel-card">
        <h1>Entre para acessar o painel</h1>
        {error && <Notice kind="error">{error}</Notice>}
        <Link className="button" to="/login">
          Ir para o login
        </Link>
      </section>
    </main>
  );
}

function LoginPage({
  onLogin,
  loading,
  error,
}: {
  onLogin: (username: string, password: string) => Promise<void>;
  loading: boolean;
  error: string;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      await onLogin(username, password);
    } catch {
      // Error state is rendered by the parent.
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="narrow-page">
      <Brand />
      <header className="page-heading">
        <span className="pill">Acesso da personal</span>
        <h1>Bem-vinda ao TrainerOS</h1>
        <p className="muted">Entre com sua conta para gerenciar convites e cadastros.</p>
      </header>
      <section className="panel-card">
        {error && <Notice kind="error">{error}</Notice>}
        {loading ? (
          <LoadingState />
        ) : (
          <form onSubmit={submit}>
            <label>
              Usuário
              <input
                name="username"
                autoComplete="username"
                required
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </label>
            <label>
              Senha
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <button disabled={submitting}>
              {submitting ? "Entrando..." : "Entrar"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

function Dashboard({ error: authError }: { error: string }) {
  const location = useLocation();
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [lessons, setLessons] = useState<ScheduledLesson[]>([]);
  const [makeupCases, setMakeupCases] = useState<MakeupCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attendanceError, setAttendanceError] = useState("");
  const [attendanceBusy, setAttendanceBusy] = useState<number | null>(null);
  const [attendanceNotice, setAttendanceNotice] = useState<{ lessonId: number; message: string; status: AttendanceResult } | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<Invitation | null>(null);
  const [copied, setCopied] = useState(false);

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      const day = localDateValue();
      const [nextRegistrations, nextLessons, nextMakeups] = await Promise.all([
        apiRequest<Registration[]>("/api/registrations/"),
        apiRequest<ScheduledLesson[]>(`/api/lessons/?day=${encodeURIComponent(day)}`),
        apiRequest<MakeupCase[]>("/api/makeups/"),
      ]);
      setRegistrations(nextRegistrations);
      setLessons(nextLessons.sort((left, right) => left.start_time.localeCompare(right.start_time) || left.id - right.id));
      setMakeupCases(nextMakeups);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function updateAttendance(lesson: ScheduledLesson, status: AttendanceResult) {
    if (attendanceBusy !== null) return;
    setAttendanceBusy(lesson.id);
    setAttendanceError("");
    setAttendanceNotice(null);
    try {
      const updated = await updateLessonAttendance(lesson.id, status);
      if (!updated) return;
      setLessons((current) => current.map((item) => item.id === lesson.id ? updated : item));
      setAttendanceNotice({
        lessonId: lesson.id,
        status,
        message: updated.attendance_notice || attendanceResultMessage(status),
      });
      void apiRequest<MakeupCase[]>("/api/makeups/").then(setMakeupCases).catch(() => undefined);
    } catch (requestError) {
      setAttendanceError(errorMessage(requestError));
    } finally {
      setAttendanceBusy(null);
    }
  }

  async function createInvitation(values: { plan: string; monthly_fee: string; due_day: number }) {
    setError("");
    const invitation = await apiRequest<Invitation>("/api/invitations/", {
      method: "POST",
      body: JSON.stringify(values),
    });
    const apiUrl = new URL(invitation.url, window.location.origin);
    const token = apiUrl.pathname.match(/\/api\/public\/invitations\/([^/]+)\/?$/)?.[1];
    if (!token) throw new Error("A resposta do servidor não continha um link de convite válido.");
    setCreatedInvite({ ...invitation, url: new URL(`/convite/${token}`, window.location.origin).toString() });
    setCopied(false);
    setShowForm(false);
  }

  async function copyInvitation() {
    if (!createdInvite) return;
    try {
      await navigator.clipboard.writeText(createdInvite.url);
      setCopied(true);
    } catch {
      setError("Não foi possível copiar automaticamente. Selecione e copie o link exibido.");
    }
  }

  const day = localDateValue();
  const now = localTimeValue();
  const upcoming = lessons.find((lesson) => lesson.attendance_status === "scheduled" && lesson.start_time.slice(0, 5) >= now);
  const pendingReviews = registrations.filter((item) => item.status === "review");
  const pendingMakeups = makeupCases.filter((item) => item.status === "pending");

  return (
    <div className="today-page">
      <header className="today-header">
        <div><h1>Hoje</h1><p>{formatLongDay(day)}</p></div>
        <button type="button" className="today-invite-trigger" aria-expanded={showForm} onClick={() => setShowForm((value) => !value)}>
          {!showForm && <Icon name="add" size={17} />}
          {showForm ? "Fechar convite" : "Novo convite"}
        </button>
      </header>
      {typeof location.state?.notice === "string" && <Notice kind="success">{location.state.notice}</Notice>}
      {authError && <Notice kind="error">{authError}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {showForm && <section className="panel-card today-invitation-panel" aria-labelledby="today-invitation-title">
        <div className="today-section-heading"><div><p className="today-section-kicker">Comece por aqui</p><h2 id="today-invitation-title">Convite para novo aluno</h2></div></div>
        <InvitationForm onCreate={createInvitation} onCancel={() => setShowForm(false)} />
      </section>}
      {createdInvite && <div className="invite-result today-invite-result" role="status">
        <h3>Convite criado</h3>
        <p>{createdInvite.plan} ? {formatMoney(createdInvite.monthly_fee)} ? vence dia {createdInvite.due_day}</p>
        <p className="muted">Expira em {formatDate(createdInvite.expires_at)}. O link contém apenas um token aleatório.</p>
        <div className="copy-row"><input aria-label="Link público do convite" readOnly value={createdInvite.url} />
          <button type="button" className="secondary" onClick={copyInvitation}>{copied ? "Copiado" : "Copiar link"}</button></div>
      </div>}
      <div className="today-dashboard-grid">
        <div className="today-primary-column">
          <section className="today-next-class" aria-labelledby="today-next-title">
            <div className="today-next-heading"><div><p>Próxima aula</p>
              <h2 id="today-next-title">{loading ? <span className="skeleton-line skeleton-next-name" aria-label="Carregando próxima aula" /> : upcoming?.student_name ?? "Sem próxima aula hoje"}</h2></div>
              {upcoming && <time className="today-next-time" dateTime={`${upcoming.lesson_date}T${upcoming.start_time}`}>{formatTime(upcoming.start_time)}</time>}
            </div>
            <div className="today-next-footer"><span>{upcoming ? "Aula avulsa" : "Os próximos horários aparecem aqui."}</span><Link to="/painel/agenda">Abrir Agenda</Link></div>
          </section>
          <section className="panel-card today-lessons-panel" aria-labelledby="today-lessons-title">
            <div className="today-section-heading"><div><p className="today-section-kicker">Sua agenda</p><h2 id="today-lessons-title">Atendimentos de hoje</h2></div>
              <span className="today-list-count">{loading ? "?" : `${lessons.length} ${lessons.length === 1 ? "aula" : "aulas"}`}</span></div>
            {attendanceError && <Notice kind="error">{attendanceError}</Notice>}
            {loading ? <SectionSkeleton label="Carregando atendimentos" count={3} /> : error ? null : lessons.length === 0 ?
              <p className="empty-state" role="status">Nenhum atendimento agendado para hoje.</p> :
              <div className="today-lesson-list" aria-busy={attendanceBusy !== null}>{lessons.map((lesson) => <article className="today-lesson-row" key={lesson.id}>
                <time className="today-lesson-time" dateTime={`${lesson.lesson_date}T${lesson.start_time}`}>{formatTime(lesson.start_time)}</time>
                <div className="today-lesson-details">
                  {attendanceNotice?.lessonId === lesson.id && <p className="today-feedback" role="status" aria-live="polite"><Icon name={attendanceStatusIcon(attendanceNotice.status)} size={17} />{attendanceNotice.message}</p>}
                  <div className="today-lesson-heading"><h3>{lesson.student_name}</h3>
                    <span className={`lesson-status lesson-status-${lesson.attendance_status}`} role="status">{attendanceStatusLabel(lesson.attendance_status)}</span></div>
                  <div className="today-lesson-actions"><AttendanceActions status={lesson.attendance_status} disabled={attendanceBusy !== null}
                    busy={attendanceBusy === lesson.id} onUpdate={(status) => void updateAttendance(lesson, status)} /></div>
                </div>
              </article>)}</div>}
          </section>
        </div>
        <aside className="today-summary-column" aria-label="Resumo de hoje">
          <section className="today-metrics" aria-label="Indicadores">
            <article className="today-metric-card"><span className="today-metric-label"><Icon name="reviews" size={19} /><span>Revisões pendentes</span></span>
              <strong>{loading ? <span className="skeleton-line skeleton-metric-value" aria-label="Carregando indicador" /> : pendingReviews.length}</strong><Link to="/painel/alunos">Ver cadastros</Link></article>
            <article className="today-metric-card today-metric-accent"><span className="today-metric-label"><Icon name="makeups" size={19} /><span>Reposições pendentes</span></span>
              <strong>{loading ? <span className="skeleton-line skeleton-metric-value" aria-label="Carregando indicador" /> : pendingMakeups.length}</strong><Link to="/painel/agenda">Abrir Agenda</Link></article>
          </section>
          <section className="panel-card today-reviews-panel" aria-labelledby="today-reviews-title">
            <div className="today-section-heading"><div><p className="today-section-kicker">Cadastros</p><h2 id="today-reviews-title">Aguardando revisão</h2></div><Link to="/painel/alunos">Ver todos</Link></div>
            {loading ? <SectionSkeleton label="Carregando cadastros para revisão" count={2} /> : error ? null : pendingReviews.length === 0 ?
              <p className="empty-state" role="status">Nenhum cadastro precisa de revisão agora.</p> :
              <div className="today-review-list">{pendingReviews.map((registration) => <article className="today-review-row" key={registration.id}>
                <div><strong>{registration.name}</strong><p>{registration.plan} ? {formatMoney(registration.monthly_fee)}</p></div>
                <Link className="today-review-action" to={`/painel/${registration.id}`}><Icon name="reviews" size={17} />Revisar</Link>
              </article>)}</div>}
          </section>
        </aside>
      </div>
    </div>
  );
}

function StudentsPage({
  error: authError,
}: {
  error: string;
}) {
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void apiRequest<Registration[]>("/api/registrations/", { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setRegistrations(data);
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(requestError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [refreshKey]);

  return (
    <>
      <PageHeading
        eyebrow="Painel da personal"
        title="Alunos"
        subtitle="Consulte os alunos com revisão concluída e acesse seus cadastros."
      />
      {authError && <Notice kind="error">{authError}</Notice>}
      <StudentsPanel
        registrations={registrations}
        loading={loading}
        error={error}
        search={search}
        onSearchChange={setSearch}
        onRefresh={() => setRefreshKey((current) => current + 1)}
      />
    </>
  );
}

export function StudentsPanel({
  registrations,
  loading,
  error,
  search,
  onSearchChange,
  onRefresh,
}: {
  registrations: Registration[];
  loading: boolean;
  error: string;
  search: string;
  onSearchChange: (value: string) => void;
  onRefresh: () => void;
}) {
  const students = registrations.filter((registration) =>
    registration.status === "reviewed" || registration.status === "done",
  );
  const normalizeName = (value: string) => value.trim().normalize("NFD")
    .replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
  const query = normalizeName(search);
  const matches = students.filter((student) => normalizeName(student.name).includes(query));

  return (
    <section className="panel-card">
      <div className="section-heading">
        <div>
          <h2>Cadastros revisados</h2>
          <p className="muted">Somente alunos da sua conta, incluindo os que já têm contrato emitido.</p>
        </div>
        <button type="button" className="secondary" disabled={loading} onClick={onRefresh}>Atualizar</button>
      </div>
      <label>
        Buscar por nome
        <input type="search" name="student-search" value={search}
          onChange={(event) => onSearchChange(event.target.value)} />
      </label>
      {loading ? (
        <SectionSkeleton label="Carregando alunos revisados" count={4} />
      ) : error ? (
        <Notice kind="error">{error}</Notice>
      ) : students.length === 0 ? (
        <p className="empty-state" role="status">Nenhum aluno com revisão concluída. Conclua a revisão de um cadastro no painel.</p>
      ) : matches.length === 0 ? (
        <p className="empty-state" role="status">Nenhum aluno encontrado para esta busca.</p>
      ) : (
        <>
          <p className="muted" role="status">{matches.length} {matches.length === 1 ? "aluno encontrado" : "alunos encontrados"}.</p>
          <div className="registration-list">
            {matches.map((student) => (
              <article className="registration-row" key={student.id}>
                <div className="student-details">
                  <strong>{student.name}</strong>
                  <p className="muted">{student.plan}</p>
                  <p className="muted">WhatsApp: {student.whatsapp}</p>
                </div>
                <Link className="button secondary" aria-label={`Abrir revisão de ${student.name}`} to={`/painel/${student.id}`}>
                  Abrir revisão
                </Link>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function InvitationForm({
  onCreate,
  onCancel,
}: {
  onCreate: (values: { plan: string; monthly_fee: string; due_day: number }) => Promise<void>;
  onCancel: () => void;
}) {
  const [plan, setPlan] = useState("");
  const [monthlyFee, setMonthlyFee] = useState("");
  const [dueDay, setDueDay] = useState("1");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await onCreate({ plan: plan.trim(), monthly_fee: monthlyFee, due_day: Number(dueDay) });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="form-grid" onSubmit={submit}>
      {error && <Notice kind="error">{error}</Notice>}
      <label>
        Plano
        <input
          name="plan"
          maxLength={80}
          placeholder="Personal presencial · 2 aulas por semana"
          required
          value={plan}
          onChange={(event) => setPlan(event.target.value)}
        />
      </label>
      <div className="form-columns">
        <label>
          Mensalidade (R$)
          <input
            name="monthly_fee"
            type="number"
            min="0.01"
            max="99999.99"
            step="0.01"
            required
            value={monthlyFee}
            onChange={(event) => setMonthlyFee(event.target.value)}
          />
        </label>
        <label>
          Dia do vencimento
          <input
            name="due_day"
            type="number"
            min="1"
            max="28"
            step="1"
            required
            value={dueDay}
            onChange={(event) => setDueDay(event.target.value)}
          />
        </label>
      </div>
      <div className="button-row">
        <button disabled={submitting}>{submitting ? "Criando..." : "Criar e gerar link"}</button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function PublicFormPage() {
  const { token = "" } = useParams();
  const [invitation, setInvitation] = useState<PublicInvitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [values, setValues] = useState<RegistrationInput>({
    name: "",
    email: "",
    whatsapp: "",
  });
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    void apiRequest<PublicInvitation>(`/api/public/invitations/${encodeURIComponent(token)}/`)
      .then((data) => {
        if (active) setInvitation(data);
      })
      .catch((requestError: unknown) => {
        if (active) setError(errorMessage(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSending(true);
    try {
      await apiRequest(`/api/public/invitations/${encodeURIComponent(token)}/`, {
        method: "POST",
        body: JSON.stringify(values),
      });
      setSubmitted(true);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="narrow-page public-page">
      <Brand />
      <header className="page-heading">
        <span className="pill">TrainerOS · Área do aluno</span>
        <h1>Complete seu cadastro</h1>
        <p className="muted">Preencha seus dados para a personal revisar e preparar seu cadastro.</p>
      </header>
      <section className="panel-card">
        {loading ? (
          <LoadingState />
        ) : error && !invitation ? (
          <Notice kind="error">{error}</Notice>
        ) : submitted ? (
          <div className="public-confirmation" role="status" aria-live="polite">
            <span className="confirmation-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="m6 12.5 4 4 8-9" />
              </svg>
            </span>
            <h2>Dados enviados</h2>
            <p>Seu cadastro foi enviado à personal para revisão. Ela vai conferir as informações e entrar em contato para confirmar os próximos passos.</p>
          </div>
        ) : invitation ? (
          <>
            <div className="plan-summary" aria-label="Resumo do plano">
              <span className="plan-summary-label">Seu plano</span>
              <strong>{invitation.plan}</strong>
              <div className="plan-details">
                <div>
                  <span>Mensalidade</span>
                  <strong>{formatMoney(invitation.monthly_fee)}</strong>
                </div>
                <div>
                  <span>Vencimento</span>
                  <strong>Dia {invitation.due_day}</strong>
                </div>
              </div>
            </div>
            {error && <Notice kind="error">{error}</Notice>}
            <form className="form-grid" onSubmit={submit}>
              <label>
                Nome completo
                <input
                  name="name"
                  autoComplete="name"
                  maxLength={100}
                  required
                  value={values.name}
                  onChange={(event) => setValues({ ...values, name: event.target.value })}
                />
              </label>
              <label>
                E-mail
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  maxLength={100}
                  required
                  value={values.email}
                  onChange={(event) => setValues({ ...values, email: event.target.value })}
                />
              </label>
              <label>
                WhatsApp
                <input
                  name="whatsapp"
                  type="tel"
                  autoComplete="tel"
                  maxLength={22}
                  required
                  value={values.whatsapp}
                  onChange={(event) => setValues({ ...values, whatsapp: event.target.value })}
                />
              </label>
              <button className="public-submit" disabled={sending} aria-busy={sending}>
                <span>{sending ? "Enviando..." : "Enviar dados"}</span>
                {sending && <span className="submit-spinner" aria-hidden="true" />}
              </button>
            </form>
          </>
        ) : null}
      </section>
    </main>
  );
}

function ReviewPage({
  error: authError,
}: {
  error: string;
}) {
  const { id } = useParams();
  const [registration, setRegistration] = useState<Registration | null>(null);
  const [values, setValues] = useState<RegistrationInput | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [generatedDocument, setGeneratedDocument] = useState<ContractDocument | null>(null);

  useEffect(() => {
    let active = true;
    void apiRequest<Registration>(`/api/registrations/${id}/`)
      .then((data) => {
        if (!active) return;
        setRegistration(data);
        setValues({ name: data.name, email: data.email, whatsapp: data.whatsapp });
      })
      .catch((requestError: unknown) => {
        if (active) setError(errorMessage(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!registration || !values || !id) return;
    setSaving(true);
    setError("");
    try {
      const nextStatus = registration.status === "review" ? "reviewed" : "review";
      const updated = await apiRequest<Pick<Registration, "name" | "email" | "whatsapp" | "status">>(`/api/registrations/${id}/`, {
        method: "PATCH",
        body: JSON.stringify({ ...values, status: nextStatus }),
      });
      setRegistration((current) => current ? { ...current, ...updated } : current);
      setValues({ name: updated.name, email: updated.email, whatsapp: updated.whatsapp });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function generateContract() {
    if (!id) return;
    setGenerating(true);
    setError("");
    try {
      const document = await apiRequest<ContractDocument>(
        `/api/registrations/${id}/documents/`,
        { method: "POST", body: JSON.stringify({}) },
      );
      setGeneratedDocument(document);
      setRegistration((current) => current ? { ...current, status: "done" } : current);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setGenerating(false);
    }
  }

  return (
    <>
      {authError && <Notice kind="error">{authError}</Notice>}
      <Link to="/painel" className="back-link">← Voltar aos cadastros</Link>
      <PageHeading
        eyebrow="Revisão do cadastro"
        title={registration?.name ?? "Cadastro"}
        subtitle="Confira os dados recebidos. Ao concluir a revisão, você poderá emitir a minuta do contrato."
      />
      {loading ? (
        <SectionSkeleton variant="form" count={5} label="Carregando cadastro para revisão" />
      ) : error && !values ? (
        <Notice kind="error">{error}</Notice>
      ) : registration && values ? (
        <section className="panel-card">
          <div className="plan-summary">
            <strong>{registration.plan}</strong>
            <p>
              {formatMoney(registration.monthly_fee)} · vencimento dia {registration.due_day} ·{" "}
              {statusLabel(registration.status)}
            </p>
          </div>
          {error && <Notice kind="error">{error}</Notice>}
          {registration.status === "reviewed" && (
            <Notice kind="success">Revisão concluída. O cadastro está pronto para gerar o contrato.</Notice>
          )}
          {registration.status === "done" && (
            <Notice kind="success">Contrato emitido. Edições reabrem a revisão; documentos anteriores permanecem disponíveis.</Notice>
          )}
          <form className="form-grid" onSubmit={submit}>
            <label>
              Nome completo
              <input
                name="name"
                maxLength={100}
                required
                value={values.name}
                onChange={(event) => setValues({ ...values, name: event.target.value })}
              />
            </label>
            <label>
              E-mail
              <input
                name="email"
                type="email"
                maxLength={100}
                required
                value={values.email}
                onChange={(event) => setValues({ ...values, email: event.target.value })}
              />
            </label>
            <label>
              WhatsApp
              <input
                name="whatsapp"
                type="tel"
                maxLength={22}
                required
                value={values.whatsapp}
                onChange={(event) => setValues({ ...values, whatsapp: event.target.value })}
              />
            </label>
            <div className="button-row">
              <button disabled={saving}>
                {saving
                  ? "Salvando..."
                  : registration.status === "review"
                    ? "Concluir revisão"
                    : "Salvar alterações e reabrir revisão"}
              </button>
              <Link className="button secondary" to="/painel">
                Cancelar
              </Link>
            </div>
          </form>
          {registration.status === "reviewed" && (
            <div className="contract-action">
              <button type="button" disabled={generating} onClick={() => void generateContract()}>
                {generating ? "Gerando PDF..." : "Gerar contrato"}
              </button>
            </div>
          )}
          {registration.status === "done" && (
            <div className="contract-action">
              {generatedDocument ? (
                <a className="button secondary" href={generatedDocument.download_url}>
                  Baixar contrato PDF
                </a>
              ) : (
                <Link className="button secondary" to="/painel/documentos">
                  Abrir documentos
                </Link>
              )}
            </div>
          )}
        </section>
      ) : null}
    </>
  );
}

function DocumentsPage({
  error: authError,
}: {
  error: string;
}) {
  const [documents, setDocuments] = useState<ContractDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void apiRequest<ContractDocument[]>("/api/documents/")
      .then((data) => {
        if (active) setDocuments(data);
      })
      .catch((requestError: unknown) => {
        if (active) setError(errorMessage(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <PageHeading
        eyebrow="Documentos"
        title="Contratos emitidos"
        subtitle="Cada PDF preserva os dados usados no momento da emissão."
      />
      {authError && <Notice kind="error">{authError}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <section className="panel-card">
        {loading ? (
          <SectionSkeleton label="Carregando documentos" count={3} />
        ) : documents.length === 0 ? (
          <p className="empty-state">Nenhum contrato emitido ainda.</p>
        ) : (
          <div className="registration-list">
            {documents.map((document) => (
              <article className="registration-row" key={document.id}>
                <div className="document-student">
                  <Icon name="documents" size={20} />
                  <div><strong>{document.snapshot.student_name}</strong>
                  <p className="muted">
                    {document.snapshot.plan} · {formatMoney(document.snapshot.monthly_fee)} ·{" "}
                    Emitido em {formatDate(document.created_at)}
                  </p>
                  <p className="muted">
                    Vencimento dia {document.snapshot.due_day} · {document.snapshot.professional_name}
                  </p>
                  </div>
                </div>
                <a className="button secondary" href={document.download_url}>
                  <Icon name="documents" size={17} />Baixar PDF
                </a>
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

type Appearance = "light" | "dark" | "system";

const appearanceOptions: { value: Appearance; label: string; icon: IconName }[] = [
  { value: "light", label: "Claro", icon: "sun" },
  { value: "dark", label: "Escuro", icon: "moon" },
  { value: "system", label: "Seguir o sistema", icon: "monitor" },
];

function readAppearance(): Appearance {
  try {
    const saved = window.localStorage.getItem("personalos-appearance");
    if (saved === "light" || saved === "dark" || saved === "system") return saved;
  } catch { /* device storage can be disabled */ }
  return "system";
}

function readSidebarCollapsed() {
  try { return window.localStorage.getItem("personalos-sidebar-collapsed") === "true"; }
  catch { return false; }
}

function AppearancePicker({ value, onChange }: { value: Appearance; onChange: (value: Appearance) => void }) {
  return <fieldset className="appearance-picker">
    <legend>Aparência</legend>
    <div className="appearance-options" role="group" aria-label="Preferência de aparência">
      {appearanceOptions.map((option) => {
        const selected = value === option.value;
        return <button key={option.value} type="button" className={selected ? "appearance-option-selected" : ""}
          aria-pressed={selected} onClick={() => onChange(option.value)}>
          <Icon name={option.icon} size={18} /><span>{option.label}</span>
          {selected && <span className="appearance-selected-mark" aria-hidden="true">✓</span>}
        </button>;
      })}
    </div>
  </fieldset>;
}

function ThemeToggle({ theme, onToggle }: { theme: "light" | "dark"; onToggle: () => void }) {
  const nextTheme = theme === "dark" ? "light" : "dark";
  return <button className="theme-toggle" type="button" aria-label={`Ativar tema ${nextTheme === "dark" ? "escuro" : "claro"}`}
    title={`Ativar tema ${nextTheme === "dark" ? "escuro" : "claro"}`} onClick={onToggle}>
    <Icon key={theme} className="theme-toggle-icon" name={theme === "dark" ? "sun" : "moon"} size={19} />
    <span>Ativar tema {nextTheme === "dark" ? "escuro" : "claro"}</span>
  </button>;
}

function PanelNavLink({ to, end, icon, children }: { to: string; end?: boolean; icon: IconName; children: ReactNode }) {
  return <NavLink to={to} end={end} aria-label={String(children)} data-tooltip={String(children)}>
    <Icon name={icon} size={19} /><span>{children}</span>
  </NavLink>;
}

function PanelLayout({ onLogout, children }: { onLogout: () => void; children: ReactNode }) {
  const location = useLocation();
  const [appearance, setAppearance] = useState<Appearance>(readAppearance);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  const [moreOpen, setMoreOpen] = useState(false);
  const mobileMoreButtonRef = useRef<HTMLButtonElement>(null);
  const desktopMoreButtonRef = useRef<HTMLButtonElement>(null);
  const moreDocumentRef = useRef<HTMLAnchorElement>(null);
  const isDocumentsPage = location.pathname.startsWith("/painel/documentos");
  const theme = appearance === "system" ? (systemDark ? "dark" : "light") : appearance;

  function toggleTheme() {
    setAppearance(theme === "dark" ? "light" : "dark");
  }

  function closeMoreAndRestoreFocus() {
    setMoreOpen(false);
    (window.matchMedia("(max-width: 720px)").matches ? mobileMoreButtonRef.current : desktopMoreButtonRef.current)?.focus();
  }

  useEffect(() => {
    try { window.localStorage.setItem("personalos-appearance", appearance); } catch { /* session preference remains active */ }
  }, [appearance]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    try { window.localStorage.setItem("personalos-sidebar-collapsed", String(sidebarCollapsed)); } catch { /* device storage can be disabled */ }
  }, [sidebarCollapsed]);
  useEffect(() => setMoreOpen(false), [location.pathname]);
  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMoreOpen(false);
        (window.matchMedia("(max-width: 720px)").matches ? mobileMoreButtonRef.current : desktopMoreButtonRef.current)?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moreOpen]);
  useEffect(() => { if (moreOpen) moreDocumentRef.current?.focus(); }, [moreOpen]);

  return <div className="app-shell" data-theme={theme} data-sidebar-collapsed={sidebarCollapsed}>
    <aside className="sidebar">
      <div className="sidebar-topline">
        <Brand />
        <button type="button" className="sidebar-collapse-toggle" aria-label={sidebarCollapsed ? "Expandir navegação" : "Recolher navegação"}
          title={sidebarCollapsed ? "Expandir navegação" : "Recolher navegação"} aria-pressed={sidebarCollapsed}
          onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}>
          <Icon name={sidebarCollapsed ? "expand" : "collapse"} size={19} />
        </button>
      </div>
      <nav className="desktop-nav" aria-label="Navegação principal">
        <PanelNavLink to="/painel" end icon="today">Hoje</PanelNavLink>
        <PanelNavLink to="/painel/alunos" icon="students">Alunos</PanelNavLink>
        <PanelNavLink to="/painel/agenda" icon="agenda">Agenda</PanelNavLink>
        <PanelNavLink to="/painel/mensalidades" icon="finance">Financeiro</PanelNavLink>
        <PanelNavLink to="/painel/documentos" icon="documents">Documentos</PanelNavLink>
      </nav>
      <div className="sidebar-footer desktop-sidebar-footer">
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
        <button ref={desktopMoreButtonRef} type="button" className={`sidebar-more-button${isDocumentsPage ? " sidebar-more-active" : ""}`}
          aria-label="Mais opções" aria-current={isDocumentsPage ? "page" : undefined} aria-expanded={moreOpen}
          aria-controls="mobile-more-panel" title="Mais opções" onClick={() => setMoreOpen((open) => !open)}>
          <Icon name="more" size={19} /><span>Mais</span>
        </button>
      </div>
    </aside>
    <main className="main-content"><div className="route-content" key={location.pathname}>{children}</div></main>
    <nav className="mobile-nav" aria-label="Navegação principal">
      <PanelNavLink to="/painel" end icon="today">Hoje</PanelNavLink>
      <PanelNavLink to="/painel/alunos" icon="students">Alunos</PanelNavLink>
      <PanelNavLink to="/painel/agenda" icon="agenda">Agenda</PanelNavLink>
      <PanelNavLink to="/painel/mensalidades" icon="finance">Financeiro</PanelNavLink>
      <button ref={mobileMoreButtonRef} type="button" className={isDocumentsPage ? "mobile-more-active" : ""}
        aria-current={isDocumentsPage ? "page" : undefined} aria-expanded={moreOpen} aria-controls="mobile-more-panel"
        onClick={() => setMoreOpen((open) => !open)}>
        <Icon name="more" size={19} /><span>Mais</span>
      </button>
    </nav>
    {moreOpen && <div className="more-layer">
      <button type="button" tabIndex={-1} className="more-backdrop" aria-label="Fechar menu Mais" onClick={() => setMoreOpen(false)} />
      <section id="mobile-more-panel" className="more-panel" aria-labelledby="more-panel-title">
        <div className="more-panel-heading"><h2 id="more-panel-title">Mais</h2>
          <button type="button" className="secondary more-close" onClick={closeMoreAndRestoreFocus}><Icon name="close" size={17} />Fechar</button>
        </div>
        <NavLink ref={moreDocumentRef} className="more-document-link" aria-current={isDocumentsPage ? "page" : undefined}
          to="/painel/documentos" onClick={() => setMoreOpen(false)}><Icon name="documents" />Documentos</NavLink>
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
        <AppearancePicker value={appearance} onChange={setAppearance} />
        <button className="more-logout" type="button" onClick={onLogout}><Icon name="logout" />Sair</button>
      </section>
    </div>}
  </div>;
}

function Brand() {
  return (
    <div className="brand" aria-label="TrainerOS">
      <span className="brand-mark">//</span><span className="brand-wordmark">TrainerOS</span>
    </div>
  );
}

function PageHeading({
  className,
  eyebrow,
  title,
  subtitle,
}: {
  className?: string;
  eyebrow: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <header className={className ? `page-heading ${className}` : "page-heading"}>
      <span className="pill">{eyebrow}</span>
      <h1>{title}</h1>
      {subtitle && <p className="muted">{subtitle}</p>}
    </header>
  );
}

function Notice({
  kind,
  children,
}: {
  kind: "error" | "success";
  children: ReactNode;
}) {
  return (
    <p className={`notice notice-${kind}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </p>
  );
}

function LoadingState() {
  return <p className="muted" role="status">Carregando…</p>;
}

function localDateValue(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function localTimeValue(date = new Date()) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function formatLongDay(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    .format(new Date(`${value}T12:00:00`));
}

function formatTime(value: string) {
  return value.slice(0, 5);
}

function formatMoney(value: string) {
  return Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

function statusLabel(status: Registration["status"]) {
  if (status === "review") return "Aguardando revisão";
  if (status === "reviewed") return "Revisão concluída";
  return "Contrato gerado";
}
