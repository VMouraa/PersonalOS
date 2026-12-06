import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

let server;
let StudentsPanel;
let MemoryRouter;

before(async () => {
  server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    esbuild: { jsx: "automatic" },
    optimizeDeps: { noDiscovery: true, include: [] },
    ssr: {
      noExternal: ["react-router-dom", "react-router"],
      resolve: { conditions: ["module", "import"] },
    },
  });
  ({ StudentsPanel } = await server.ssrLoadModule("/src/App.tsx"));
  ({ MemoryRouter } = await server.ssrLoadModule("react-router-dom"));
});

after(async () => {
  await server?.close();
});

const registrations = [
  { id: 11, name: "Ágata Souza", status: "reviewed", plan: "Treino presencial", whatsapp: "67911111111" },
  { id: 12, name: "João Lima", status: "done", plan: "Consultoria", whatsapp: "67922222222" },
  { id: 13, name: "Pendente Exemplo", status: "review", plan: "Treino presencial", whatsapp: "67933333333" },
];

function render(overrides = {}) {
  assert.equal(typeof StudentsPanel, "function", "A área Alunos deve fornecer o painel de listagem");
  return renderToStaticMarkup(createElement(MemoryRouter, null,
    createElement(StudentsPanel, {
      registrations,
      loading: false,
      error: "",
      search: "",
      onSearchChange() {},
      onRefresh() {},
      ...overrides,
    }),
  ));
}

test("lista revisados e contratos emitidos, excluindo cadastros pendentes", () => {
  const html = render();
  assert.match(html, /Ágata Souza/);
  assert.match(html, /João Lima/);
  assert.doesNotMatch(html, /Pendente Exemplo|67933333333/);
  assert.match(html, /Treino presencial/);
  assert.match(html, /67911111111/);
});

test("abre a revisão do mesmo cadastro, sem criar outro registro", () => {
  const html = render();
  assert.match(html, /href="\/painel\/11"[^>]*>Abrir revisão/);
  assert.match(html, /href="\/painel\/12"[^>]*>Abrir revisão/);
  assert.doesNotMatch(html, /href="\/painel\/13"/);
});

test("busca por nome ignora acentos, caixa e espaços nas extremidades", () => {
  const html = render({ search: "  AGATA  " });
  assert.match(html, /Ágata Souza/);
  assert.doesNotMatch(html, /João Lima/);
  assert.match(render({ search: "joao" }), /João Lima/);
});

test("busca não usa o plano e distingue ausência de resultados da lista vazia", () => {
  const html = render({ search: "presencial" });
  assert.match(html, /Nenhum aluno encontrado para esta busca/);
  assert.doesNotMatch(html, /Nenhum aluno com revisão concluída|Ágata Souza|João Lima/);
});

test("lista vazia considera apenas os cadastros revisados", () => {
  for (const data of [[], [registrations[2]]]) {
    const html = render({ registrations: data });
    assert.match(html, /Nenhum aluno com revisão concluída/);
    assert.doesNotMatch(html, /Pendente Exemplo|Nenhum aluno encontrado para esta busca/);
  }
});

test("carregamento não exibe registros antigos nem mensagem de lista vazia", () => {
  const html = render({ loading: true });
  assert.match(html, /Carregando/);
  assert.match(html, /disabled/);
  assert.doesNotMatch(html, /Ágata Souza|Nenhum aluno/);
});

test("erro é anunciado e permite atualizar, sem exibir uma lista vazia enganosa", () => {
  const html = render({ error: "Falha fictícia ao carregar os alunos." });
  assert.match(html, /role="alert"/);
  assert.match(html, /Falha fictícia ao carregar os alunos/);
  assert.match(html, />Atualizar<\/button>/);
  assert.doesNotMatch(html, /Ágata Souza|Nenhum aluno|disabled/);
});
