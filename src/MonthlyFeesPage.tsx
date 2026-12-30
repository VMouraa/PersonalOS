import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { apiRequest, errorMessage, type MonthlyFee, type Registration } from "./api";
import SectionSkeleton from "./SectionSkeleton";

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function money(value: string) {
  return Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function calendarDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR").format(new Date(`${value}T12:00:00`));
}

export default function MonthlyFeesPage() {
  const [month, setMonth] = useState(currentMonth);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [fees, setFees] = useState<MonthlyFee[]>([]);
  const [studentId, setStudentId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [paymentFeedbackId, setPaymentFeedbackId] = useState<number | null>(null);
  const [paymentErrors, setPaymentErrors] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | "creating" | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void Promise.all([
      apiRequest<MonthlyFee[]>(`/api/monthly-fees/?month=${encodeURIComponent(month)}`, { signal: controller.signal }),
      apiRequest<Registration[]>("/api/registrations/", { signal: controller.signal }),
    ]).then(([monthlyFees, students]) => {
      if (!controller.signal.aborted) {
        setFees(monthlyFees);
        setRegistrations(students.filter((student) => student.status === "reviewed" || student.status === "done"));
      }
    }).catch((requestError: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(requestError));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [month, refreshKey]);

  const selected = registrations.find((student) => String(student.id) === studentId);

  async function createFee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy !== null || loading || error) return;
    setBusy("creating");
    setActionError("");
    setNotice("");
    try {
      const fee = await apiRequest<MonthlyFee>("/api/monthly-fees/", {
        method: "POST",
        body: JSON.stringify({ registration: selected.id, reference_month: month }),
      });
      setFees((current) => [...current, fee].sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id));
      setStudentId("");
      setNotice("Mensalidade registrada. O valor e o vencimento foram guardados para este mês.");
    } catch (requestError) {
      setActionError(errorMessage(requestError));
    } finally {
      setBusy(null);
    }
  }

  async function payFee(id: number) {
    if (busy !== null || loading || error) return;
    setBusy(id);
    setPaymentFeedbackId(null);
    setPaymentErrors((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    setActionError("");
    setNotice("");
    try {
      const paid = await apiRequest<MonthlyFee>(`/api/monthly-fees/${id}/pay/`, {
        method: "POST", body: JSON.stringify({}),
      });
      setFees((current) => current.map((fee) => fee.id === id ? paid : fee));
      setPaymentFeedbackId(id);
    } catch (requestError) {
      setPaymentErrors((current) => ({ ...current, [id]: errorMessage(requestError) }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="billing-page">
      <section className="panel-card">
        <div className="section-heading">
          <div>
            <h2>Mês de referência</h2>
            <p className="muted">O vencimento considera o dia combinado com o aluno no mês escolhido.</p>
          </div>
          <button type="button" className="secondary" disabled={loading || busy !== null}
            onClick={() => setRefreshKey((current) => current + 1)}>Atualizar</button>
        </div>
        <label>
          Referência
          <input type="month" required min="0001-01" max="9999-12" value={month} disabled={busy !== null}
            onChange={(event) => {
              if (event.target.value && event.target.validity.valid) {
                setLoading(true);
                setMonth(event.target.value);
                setNotice("");
                setActionError("");
              }
            }} />
        </label>
      </section>

      {notice && <p className="notice notice-success" role="status">{notice}</p>}
      {actionError && <p className="notice notice-error" role="alert">{actionError}</p>}

      <section className="panel-card">
        <h2>Registrar mensalidade</h2>
        <p className="muted">Escolha um aluno com revisão concluída. Cada registro é feito manualmente.</p>
        <form className="form-grid" onSubmit={createFee}>
          <label>
            Aluno
            <select required value={studentId} disabled={loading || Boolean(error) || busy !== null}
              onChange={(event) => setStudentId(event.target.value)}>
              <option value="">Selecione um aluno</option>
              {registrations.map((student) => <option key={student.id} value={student.id}>{student.name} · {student.plan}</option>)}
            </select>
          </label>
          {!loading && !error && registrations.length === 0 && (
            <p className="empty-state">Nenhum aluno com revisão concluída. Revise um cadastro no painel para registrar mensalidades.</p>
          )}
          {selected && !loading && !error && (
            <p className="muted">Valor: <strong>{money(selected.monthly_fee)}</strong> · Vencimento: <strong>{calendarDate(`${month}-${String(selected.due_day).padStart(2, "0")}`)}</strong></p>
          )}
          <button disabled={!selected || loading || Boolean(error) || busy !== null} aria-busy={busy === "creating"}>
            {busy === "creating" ? "Registrando…" : "Registrar mensalidade"}
          </button>
        </form>
      </section>

      <section className="panel-card">
        <h2>Mensalidades do mês</h2>
        <MonthlyFeesList fees={fees} loading={loading} error={error} busy={busy} onPay={(id) => void payFee(id)}
          paymentFeedbackId={paymentFeedbackId} paymentErrors={paymentErrors} />
      </section>
    </div>
  );
}

export function MonthlyFeesList({ fees, loading, error, busy, onPay, paymentFeedbackId = null, paymentErrors = {} }: {
  fees: MonthlyFee[];
  loading: boolean;
  error: string;
  busy: number | "creating" | null;
  onPay: (id: number) => void;
  paymentFeedbackId?: number | null;
  paymentErrors?: Record<number, string>;
}) {
  if (loading) return <SectionSkeleton label="Carregando mensalidades" count={4} />;
  if (error) return <p className="notice notice-error" role="alert">{error}</p>;
  if (fees.length === 0) return <p className="empty-state" role="status">Nenhuma mensalidade registrada neste mês.</p>;
  const labels = { open: "Em aberto", overdue: "Atrasada", paid: "Paga" };

  return (
    <div className="registration-list">
      {fees.map((fee) => (
        <article className="registration-row" key={fee.id}>
          <div className="billing-details">
            <strong>{fee.student_name}</strong>
            <p className="muted">{money(fee.amount)} · Vencimento {calendarDate(fee.due_date)}</p>
            <span className={`fee-status fee-status-${fee.status}`}>{labels[fee.status]}</span>
            {paymentFeedbackId === fee.id && <p className="fee-payment-feedback" role="status" aria-live="polite">Pagamento confirmado</p>}
            {paymentErrors[fee.id] && <p className="fee-payment-error" role="alert">{paymentErrors[fee.id]}</p>}
          </div>
          {fee.status !== "paid" && (
            <button type="button" className="secondary fee-payment-button" disabled={busy !== null}
              aria-label={`Marcar mensalidade de ${fee.student_name} como paga`}
              aria-busy={busy === fee.id} onClick={() => onPay(fee.id)}>
              {busy === fee.id ? "Salvando…" : "Marcar como paga"}
            </button>
          )}
        </article>
      ))}
    </div>
  );
}
