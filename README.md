# TrainerOS — backend MVP

Backend do primeiro fluxo de cadastro, seguindo a sequência do `TrainerOS.html`: a personal cria um convite com plano, mensalidade e vencimento; o aluno consulta o convite e envia seus dados; a personal lista e revisa apenas os próprios cadastros.

## Requisitos

- Python 3.10+
- Dependências em `requirements.txt`

## Executar localmente

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver
```

O SQLite é usado por padrão em `db.sqlite3`. Crie a conta de teste com `createsuperuser`; a autenticação é a nativa do Django. Acesse `http://127.0.0.1:8000/accounts/login/` para entrar. As alterações autenticadas na API usam sessão e exigem CSRF.

## API

- `GET /api/csrf/`: define o cookie CSRF para clientes de sessão.
- `POST /api/invitations/` (autenticado + CSRF): cria convite. Corpo:
  `{"plan":"Personal presencial","monthly_fee":"350.00","due_day":10}`.
  A resposta contém o link público aleatório; nenhum dado pessoal vai nele.
- `GET /api/public/invitations/{token}/`: consulta plano, mensalidade, vencimento e expiração, sem dados pessoais.
- `POST /api/public/invitations/{token}/`: envia `name`, `email` e `whatsapp`. O convite é consumido uma única vez; tokens inexistentes retornam 404 e expirados/utilizados retornam 410.
- `GET /api/registrations/` e `GET /api/registrations/{id}/` (autenticado): lista e consulta somente cadastros da conta autenticada.
- `PATCH /api/registrations/{id}/` (autenticado + CSRF): revisa `name`, `email` e `whatsapp`; `status="reviewed"` conclui a revisão. A emissão do contrato altera o status para `done`.
- `POST /api/registrations/{id}/documents/` (autenticado + CSRF): emite o PDF somente quando a revisão foi concluída (`reviewed`). Retorna o snapshot dos dados e a URL de download; tentativas antes da revisão retornam 409.
- `GET /api/documents/` (autenticado): lista somente documentos da proprietária.
- `GET /api/documents/{id}/download/` (autenticado): baixa o PDF como anexo; documentos de outra conta retornam 404.

O PDF demonstrativo é renderizado separadamente em `invitations/contract_template.py`. Cada emissão guarda o PDF e um snapshot imutável dos dados, inclusive nome e contatos do aluno, profissional, plano, mensalidade e vencimento. Alterar o cadastro não altera emissões anteriores; para gerar uma nova versão, reabra e conclua novamente a revisão.

O nome da profissional vem do nome completo da conta Django e, se estiver vazio, usa o nome de usuário.

O prazo padrão do convite é de 168 horas e pode ser alterado pela configuração `INVITATION_TTL_HOURS`. O token é armazenado como hash. A submissão valida o convite com uma atualização condicional dentro de transação, impedindo reutilização mesmo quando chegam requisições simultâneas.

## Frontend (Etapas 2 e 3)

```powershell
npm install
npm run dev
```

Antes de iniciar o Vite, mantenha o backend rodando em outro terminal:

```powershell
.\.venv\Scripts\Activate.ps1
python manage.py migrate
python manage.py runserver 127.0.0.1:8000
```

Abra `http://127.0.0.1:5173`. O proxy do Vite encaminha `/api/` e `/accounts/` ao Django na mesma origem do navegador, preservando a sessão e o cookie CSRF. Entre com uma conta criada por `python manage.py createsuperuser`.

### Reproduzir o fluxo ponta a ponta

1. Abra `http://127.0.0.1:5173/login` em um contexto de navegador da personal e entre.
2. No painel, crie o convite informando plano, mensalidade e dia de vencimento; use **Copiar link**.
3. Abra o link em um segundo contexto independente (por exemplo, uma janela privativa). O formulário público não exige login; preencha nome, e-mail e WhatsApp e envie.
4. No contexto da personal, atualize os cadastros, abra **Revisar cadastro**, confira/corrija os dados e selecione **Concluir revisão**.
5. Selecione **Gerar contrato**; o PDF fica disponível na área **Documentos** e pode ser baixado. A emissão e o download ficam restritos à conta proprietária.
6. Para validar o snapshot, edite o cadastro após emitir; o documento anterior continua com os dados e bytes originais. Para uma nova versão, conclua a revisão novamente.
7. Abra de novo o link do aluno após enviar (ou depois do prazo): a tela informa que o convite foi usado ou expirou.

## Mensalidades — controle manual

Após atualizar o projeto, aplique as migrações existentes com `python manage.py migrate`.
Acesse `/painel/mensalidades`, escolha o mês e um cadastro revisado (`reviewed` ou `done`).
O registro copia o valor do convite e guarda o vencimento no mês escolhido; alterações
posteriores no convite não mudam mensalidades anteriores. Só é permitido um registro
por aluno e mês, com restrição também no banco. Registros financeiros impedem a exclusão
do cadastro associado para preservar o histórico.

- `GET /api/monthly-fees/?month=2026-12`: lista somente mensalidades da conta autenticada.
  Sem `month`, usa o mês local atual; o formato aceito é `AAAA-MM`.
- `POST /api/monthly-fees/`: recebe `registration` (ID) e `reference_month` (`AAAA-MM`).
  Valor, vencimento e propriedade são definidos no servidor; duplicidade retorna 409.
- `POST /api/monthly-fees/{id}/pay/`: registra a baixa com data/hora atual. Repetir a baixa
  mantém o registro original. Mutações autenticadas exigem CSRF, como no restante do painel.

Os estados retornados são `open` (em aberto, inclusive no dia do vencimento), `overdue`
(atrasada, a partir do dia seguinte na data local do servidor) e `paid` (paga).
Não há geração recorrente, processamento de pagamentos nem envio de mensagens.

## Agenda e presença — aulas avulsas

Acesse `/painel/agenda` com uma conta autenticada para escolher o dia, agendar uma aula
para um cadastro revisado (`reviewed` ou `done`) e registrar ou corrigir presença/falta.
Os horários são listados em ordem crescente. Cada aula guarda a data, o horário e a
marcação de presença; recorrência, reposições e notificações ficam fora desta etapa.

- `GET /api/lessons/students/`: lista somente alunos revisados da conta autenticada.
- `GET /api/lessons/?day=2026-12-10`: lista as aulas do dia, em ordem de horário.
  Sem `day`, usa a data local do servidor.
- `POST /api/lessons/`: recebe `registration` (ID), `lesson_date` (`AAAA-MM-DD`) e
  `start_time` (`HH:MM`). O servidor valida novamente a titularidade e a revisão do aluno.
- `PATCH /api/lessons/{id}/attendance/`: recebe `attendance_status` como `present` ou
  `absent`; uma nova marcação substitui a anterior e permite corrigir presença/falta.

Todas as rotas exigem sessão autenticada; alterações também exigem CSRF.

## Build e testes

```powershell
npm run test
npm run build
python manage.py test
```
