import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

let server;
let AttendanceActions;
let updateLessonAttendance;

before(async () => {
  server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    esbuild: { jsx: "automatic" },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  ({ default: AttendanceActions } = await server.ssrLoadModule("/src/AttendanceActions.tsx"));
  ({ updateLessonAttendance } = await server.ssrLoadModule("/src/api.ts"));
});

after(async () => { await server?.close(); });

test("Agenda mostra os quatro resultados e a decisão separada de gerar reposição", () => {
  const html = renderToStaticMarkup(createElement(AttendanceActions, {
    status: "notice",
    disabled: false,
    busy: false,
    onUpdate() {},
    onGenerateMakeup() {},
  }));

  assert.match(html, /Corrigir resultado/);
  assert.match(html, /Presente/);
  assert.match(html, /Avisou com antecedência/);
  assert.match(html, /Falta sem aviso/);
  assert.match(html, /Cancelada pela Letícia/);
  assert.match(html, /Gerar reposição pendente/);
  assert.match(html, /aria-pressed="true"/);
});

test("confirma antes de repetir a correção e envia a confirmação ao servidor", async () => {
  const previousFetch = globalThis.fetch;
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const calls = [];
  let confirmationMessage = "";
  globalThis.document = { cookie: "csrftoken=fake-csrf" };
  globalThis.window = { confirm(message) { confirmationMessage = message; return true; } };
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    if (calls.length === 1) {
      return Response.json({
        code: "active_replacement_confirmation_required",
        detail: "Reposição fictícia em 11/12/2026 às 10:00 será cancelada.",
      }, { status: 409 });
    }
    return Response.json({
      id: 17,
      student_id: 4,
      student_name: "Aluno Fictício",
      lesson_date: "2026-12-10",
      start_time: "09:00",
      attendance_status: "present",
    });
  };

  try {
    const result = await updateLessonAttendance(17, "present");
    assert.equal(result.attendance_status, "present");
    assert.match(confirmationMessage, /11\/12\/2026 às 10:00/);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].body.confirm_cancel_replacement, false);
    assert.equal(calls[1].body.confirm_cancel_replacement, true);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("se a pessoa não confirma, a reposição permanece sem segunda chamada", async () => {
  const previousFetch = globalThis.fetch;
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  let calls = 0;
  globalThis.document = { cookie: "csrftoken=fake-csrf" };
  globalThis.window = { confirm: () => false };
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json({
      code: "active_replacement_confirmation_required",
      detail: "Aula que será afetada: 11/12/2026 às 10:00.",
    }, { status: 409 });
  };

  try {
    assert.equal(await updateLessonAttendance(17, "absent"), null);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
