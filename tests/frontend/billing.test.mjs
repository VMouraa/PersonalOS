import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

let server;
let MonthlyFeesList;

before(async () => {
  server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    esbuild: { jsx: "automatic" },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  ({ MonthlyFeesList } = await server.ssrLoadModule("/src/MonthlyFeesPage.tsx"));
});

after(async () => { await server?.close(); });

const fees = [
  { id: 1, student_name: "João da Conceição", amount: "1234.56", due_date: "2026-02-28", status: "open", paid_at: null },
  { id: 2, student_name: "Ágata Souza", amount: "350.00", due_date: "2026-02-10", status: "overdue", paid_at: null },
  { id: 3, student_name: "Aluno Quitado", amount: "99.90", due_date: "2026-02-05", status: "paid", paid_at: "2026-02-04T12:00:00-04:00" },
];

function render(props = {}) {
  assert.equal(typeof MonthlyFeesList, "function");
  return renderToStaticMarkup(createElement(MonthlyFeesList, {
    fees, loading: false, error: "", busy: null, onPay() {}, ...props,
  }));
}

test("exibe aluno, acentos, reais, data local e os três estados", () => {
  const html = render();
  assert.match(html, /João da Conceição/);
  assert.match(html, /Ágata Souza/);
  assert.match(html, /R\$\s*1\.234,56/);
  assert.match(html, /28\/02\/2026/);
  assert.match(html, /Em aberto/);
  assert.match(html, /Atrasada/);
  assert.match(html, /Paga/);
});

test("baixa manual está disponível somente para mensalidades não pagas", () => {
  assert.equal((render().match(/>Marcar como paga<\/button>/g) || []).length, 2);
  assert.doesNotMatch(render({ fees: [fees[2]] }), /<button/);
});

test("bloqueia novas baixas enquanto uma operação está em andamento", () => {
  const html = render({ busy: 1 });
  assert.match(html, /Salvando/);
  assert.equal((html.match(/disabled/g) || []).length, 2);
});

test("confirms payment in the matching item after API success", () => {
  const html = render({ paymentFeedbackId: 1 });
  assert.match(html, /João da Conceição[\s\S]*Pagamento confirmado/);
  assert.match(html, /role="status" aria-live="polite"/);
});

test("keeps a payment error in the matching item", () => {
  const html = render({ paymentErrors: { 2: "Falha fictícia ao salvar." } });
  assert.match(html, /Ágata Souza[\s\S]*role="alert"[^>]*>Falha fictícia ao salvar/);
});

test("carregamento não mostra valores antigos nem um falso vazio", () => {
  const html = render({ loading: true });
  assert.match(html, /Carregando/);
  assert.doesNotMatch(html, /João|Nenhuma mensalidade/);
});

test("vazio explica que ainda não há mensalidades no mês escolhido", () => {
  assert.match(render({ fees: [] }), /Nenhuma mensalidade registrada neste mês/);
});

test("erro é anunciado e não é confundido com lista vazia", () => {
  const html = render({ fees: [], error: "Falha fictícia de conexão." });
  assert.match(html, /role="alert"/);
  assert.match(html, /Falha fictícia de conexão/);
  assert.doesNotMatch(html, /Nenhuma mensalidade/);
});
