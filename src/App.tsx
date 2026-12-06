import { useEffect, useState } from "react";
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
import {
  ApiError,
  apiRequest,
  errorMessage,
  initializeCsrf,
  login as loginUser,
  logout as logoutUser,
  type Invitation,
  type ContractDocument,
  type PublicInvitation,
  type Registration,
  type RegistrationInput,
} from "./api";

type AuthState = "loading" | "authenticated" | "anonymous";

export default function App() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [authError, setAuthError] = useState("");
  const location = useLocation();

  useEffect(() => {
    let active = true;
    if (location.pathname.startsWith("/convite/")) {
      setAuth("anonymous");
      return () => {
        active = false;
      };
    }

    setAuth("loading");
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
      <Route
        path="/painel/documentos"
        element={
          <RequireAuth auth={auth} error={authError}>
            <DocumentsPage onLogout={handleLogout} error={authError} />
          </RequireAuth>
        }
      />
      <Route path="/convite/:token" element={<PublicFormPage />} />
      <Route
        path="/painel/alunos"
        element={
          <RequireAuth auth={auth} error={authError}>
            <StudentsPage onLogout={handleLogout} error={authError} />
          </RequireAuth>
        }
      />
      <Route
        path="/painel/agenda"
        element={
          <RequireAuth auth={auth} error={authError}>
            <PanelLayout onLogout={handleLogout}>
              <PageHeading className="agenda-screen-heading" eyebrow="Organização" title="Agenda" />
              {authError && <Notice kind="error">{authError}</Notice>}
              <AgendaPage />
            </PanelLayout>
          </RequireAuth>
        }
      />
      <Route
        path="/painel/mensalidades"
        element={
          <RequireAuth auth={auth} error={authError}>
            <PanelLayout onLogout={handleLogout}>
              <PageHeading eyebrow="Controle manual" title="Mensalidades"
                subtitle="Registre as mensalidades e acompanhe os pagamentos de cada mês." />
              {authError && <Notice kind="error">{authError}</Notice>}
              <MonthlyFeesPage />
            </PanelLayout>
          </RequireAuth>
        }
      />
      <Route
        path="/painel"
        element={
          <RequireAuth auth={auth} error={authError}>
            <Dashboard onLogout={handleLogout} error={authError} />
          </RequireAuth>
        }
      />
      <Route
        path="/painel/:id"
        element={
          <RequireAuth auth={auth} error={authError}>
            <ReviewPage onLogout={handleLogout} error={authError} />
          </RequireAuth>
        }
      />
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

function Dashboard({
  onLogout,
  error: authError,
}: {
  onLogout: () => void;
  error: string;
}) {
  const location = useLocation();
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<Invitation | null>(null);
  const [copied, setCopied] = useState(false);

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      setRegistrations(await apiRequest<Registration[]>("/api/registrations/"));
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function createInvitation(values: {
    plan: string;
    monthly_fee: string;
    due_day: number;
  }) {
    const invitation = await apiRequest<Invitation>("/api/invitations/", {
      method: "POST",
      body: JSON.stringify(values),
    });
    const apiUrl = new URL(invitation.url, window.location.origin);
    const token = apiUrl.pathname.match(/\/api\/public\/invitations\/([^/]+)\/?$/)?.[1];
    if (!token) throw new Error("A resposta do servidor não continha um link de convite válido.");
    setCreatedInvite({
      ...invitation,
      url: new URL(`/convite/${token}`, window.location.origin).toString(),
    });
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

  return (
    <PanelLayout onLogout={onLogout}>
      <PageHeading
        eyebrow="Painel da personal"
        title="Alunos e convites"
        subtitle="Acompanhe os novos cadastros e revise os dados antes de seguir para a próxima etapa."
      />
      {typeof location.state?.notice === "string" && (
        <Notice kind="success">{location.state.notice}</Notice>
      )}
      {authError && <Notice kind="error">{authError}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="stats-grid">
        <StatCard label="Aguardando revisão" value={registrations.filter((item) => item.status === "review").length} />
        <StatCard label="Revisados" value={registrations.filter((item) => item.status === "reviewed" || item.status === "done").length} />
        <StatCard label="Cadastros recebidos" value={registrations.length} />
      </div>
      <section className="panel-card">
        <div className="section-heading">
          <div>
            <h2>Convite para novo aluno</h2>
            <p className="muted">Defina o plano, a mensalidade e o vencimento combinado.</p>
          </div>
          <button type="button" onClick={() => setShowForm((value) => !value)}>
            {showForm ? "Fechar" : "Criar convite"}
          </button>
        </div>
        {showForm && (
          <InvitationForm
            onCreate={createInvitation}
            onCancel={() => setShowForm(false)}
          />
        )}
        {createdInvite && (
          <div className="invite-result" role="status">
            <h3>Convite criado</h3>
            <p>
              {createdInvite.plan} · {formatMoney(createdInvite.monthly_fee)} · vence dia{" "}
              {createdInvite.due_day}
            </p>
            <p className="muted">
              Expira em {formatDate(createdInvite.expires_at)}. O link contém apenas um token aleatório.
            </p>
            <div className="copy-row">
              <input aria-label="Link público do convite" readOnly value={createdInvite.url} />
              <button type="button" className="secondary" onClick={copyInvitation}>
                {copied ? "Copiado" : "Copiar link"}
              </button>
            </div>
          </div>
        )}
      </section>
      <section className="panel-card">
        <div className="section-heading">
          <div>
            <h2>Cadastros</h2>
            <p className="muted">Somente cadastros associados à sua conta.</p>
          </div>
          <button type="button" className="secondary" onClick={() => void refresh()}>
            Atualizar
          </button>
        </div>
        {loading ? (
          <LoadingState />
        ) : registrations.length === 0 ? (
          <p className="empty-state">Nenhum cadastro recebido. Crie um convite para começar.</p>
        ) : (
          <div className="registration-list">
            {registrations.map((registration) => (
              <article className="registration-row" key={registration.id}>
                <div>
                  <strong>{registration.name}</strong>
                  <p className="muted">
                    {statusLabel(registration.status)} · {registration.plan} ·{" "}
                    {formatMoney(registration.monthly_fee)}
                  </p>
                </div>
                <Link className="button secondary" to={`/painel/${registration.id}`}>
                  {registration.status === "reviewed"
                    ? "Gerar contrato"
                    : registration.status === "done"
                      ? "Ver contrato"
                      : "Revisar cadastro"}
                </Link>
              </article>
            ))}
          </div>
        )}
      </section>
    </PanelLayout>
  );
}

function StudentsPage({
  onLogout,
  error: authError,
}: {
  onLogout: () => void;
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
    <PanelLayout onLogout={onLogout}>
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
    </PanelLayout>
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
        <LoadingState />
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
  onLogout,
  error: authError,
}: {
  onLogout: () => void;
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
    <PanelLayout onLogout={onLogout}>
      {authError && <Notice kind="error">{authError}</Notice>}
      <Link to="/painel" className="back-link">← Voltar aos cadastros</Link>
      <PageHeading
        eyebrow="Revisão do cadastro"
        title={registration?.name ?? "Cadastro"}
        subtitle="Confira os dados recebidos. Ao concluir a revisão, você poderá emitir o PDF demonstrativo."
      />
      {loading ? (
        <LoadingState />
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
    </PanelLayout>
  );
}

function DocumentsPage({
  onLogout,
  error: authError,
}: {
  onLogout: () => void;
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
    <PanelLayout onLogout={onLogout}>
      <PageHeading
        eyebrow="Documentos"
        title="Contratos emitidos"
        subtitle="Cada PDF preserva os dados usados no momento da emissão."
      />
      {authError && <Notice kind="error">{authError}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <section className="panel-card">
        {loading ? (
          <LoadingState />
        ) : documents.length === 0 ? (
          <p className="empty-state">Nenhum contrato emitido ainda.</p>
        ) : (
          <div className="registration-list">
            {documents.map((document) => (
              <article className="registration-row" key={document.id}>
                <div>
                  <strong>{document.snapshot.student_name}</strong>
                  <p className="muted">
                    {document.snapshot.plan} · {formatMoney(document.snapshot.monthly_fee)} ·{" "}
                    Emitido em {formatDate(document.created_at)}
                  </p>
                  <p className="muted">
                    Vencimento dia {document.snapshot.due_day} · {document.snapshot.professional_name}
                  </p>
                </div>
                <a className="button secondary" href={document.download_url}>
                  Baixar PDF
                </a>
              </article>
            ))}
          </div>
        )}
      </section>
    </PanelLayout>
  );
}

function PanelLayout({
  onLogout,
  children,
}: {
  onLogout: () => void;
  children: ReactNode;
}) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Painel">
          <NavLink to="/painel" end>Painel</NavLink>
          <NavLink to="/painel/alunos">Alunos</NavLink>
          <NavLink to="/painel/agenda">Agenda</NavLink>
          <NavLink to="/painel/mensalidades">Mensalidades</NavLink>
          <NavLink to="/painel/documentos">Documentos</NavLink>
        </nav>
        <button className="logout-button" type="button" onClick={onLogout}>
          Sair
        </button>
      </aside>
      <main className="main-content">{children}</main>
    </div>
  );
}

function Brand() {
  return (
    <div className="brand" aria-label="TrainerOS">
      <span className="brand-mark">//</span> TrainerOS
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

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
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
