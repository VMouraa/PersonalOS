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

A minuta é renderizada em `invitations/contract_template.py` com as cláusulas em `invitations/contract_terms.py`. Os dados do cadastro revisado preenchem os campos correspondentes. Complete os demais campos do quadro comercial, das partes e de recesso antes da assinatura. Cada emissão guarda o PDF e um snapshot imutável dos dados, inclusive nome e contatos do aluno, profissional, plano, mensalidade e vencimento. Alterar o cadastro não altera emissões anteriores; para gerar uma nova versão, reabra e conclua novamente a revisão.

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
Os horários são listados em ordem crescente. Os resultados são Presente, Avisou com
antecedência, Falta sem aviso ou Cancelada pela Letícia. Um aviso antecipado só cria
uma reposição pendente quando a Letícia escolhe **Gerar reposição**; cancelar pela
Letícia cria a reposição automaticamente. Falta sem aviso e aviso tardio ficam no
histórico e não geram reposição.

- `GET /api/lessons/students/`: lista somente alunos revisados da conta autenticada.
- `GET /api/lessons/?day=2026-12-10`: lista as aulas do dia, em ordem de horário.
  Sem `day`, usa a data local do servidor.
- `POST /api/lessons/`: recebe `registration` (ID), `lesson_date` (`AAAA-MM-DD`) e
  `start_time` (`HH:MM`). O servidor valida novamente a titularidade e a revisão do aluno.
- `PATCH /api/lessons/{id}/attendance/`: recebe `attendance_status` como `present`,
  `notice`, `absent` ou `cancelled_by_owner`; permite corrigir a marcação. Quando
  retirar a elegibilidade de uma aula com reposição agendada, o servidor exige
  `confirm_cancel_replacement=true` e informa qual horário será cancelado.
- `POST /api/lessons/{id}/makeup/` com `{"generate":true}` registra a decisão de gerar
  uma reposição para um aviso antecipado. O caso fica Pendente para agendamento manual.

Todas as rotas exigem sessão autenticada; alterações também exigem CSRF.

Faltas anteriores a esta regra são migradas para `legacy_absence`, exibidas como
“Falta antiga — motivo não registrado”. A migração não inventa se houve aviso e mantém
os `MakeupCase` já gravados, incluindo os direitos de reposição registrados antes.

## Reposições — regra do piloto

A aba **Reposições** reúne decisões e reposições elegíveis da conta autenticada. Avisos
antecipados aparecem na Agenda com a ação **Gerar reposição pendente**; só então entram
na lista para agendamento. Cancelamentos feitos pela Letícia entram automaticamente
como Pendentes. Falta sem aviso e aviso tardio permanecem no histórico sem gerar caso.

O agendamento exige uma data e horário posteriores à aula original e usa o mesmo aluno.
Remarcações e cancelamentos ficam no histórico. A restrição parcial de unicidade no
banco permite no máximo uma reposição agendada por falta. A correção de uma aula que
retire essa elegibilidade pede confirmação quando existe um horário marcado; uma
reposição concluída permanece no histórico e é explicada na interface. A reposição
cancelada por essa correção fica visível como Cancelada, com o histórico preservado.

## Publicar o piloto no Render

O `render.yaml` descreve um Web Service Docker e um PostgreSQL gerenciado, ambos no
plano gratuito e na região Oregon. Nenhum recurso é criado até você conectar a branch
ao Render e confirmar a aplicação do Blueprint no painel.

### Criar os recursos no painel

1. Faça push da branch aprovada para o GitHub depois da revisão e abra o PR na ordem
   descrita na entrega do piloto.
2. No Render, escolha **New → Blueprint Instance** e conecte o repositório PersonalOS.
3. Aponte o Blueprint para a branch do piloto e confira a lista: um Web Service
   `personalos-piloto` e um Postgres `personalos-piloto-db`, ambos **Free**.
4. Revise o nome/região e só então confirme **Apply**. O Blueprint vincula
   `DATABASE_URL` ao Postgres e gera `SECRET_KEY` no Render.
5. No painel do Web Service, confirme `DJANGO_DEBUG=0`. Render fornece
   `RENDER_EXTERNAL_HOSTNAME`; a aplicação usa esse host para `ALLOWED_HOSTS` e para a
   origem HTTPS confiável de CSRF. Para domínio próprio, configure também
   `DJANGO_ALLOWED_HOSTS` e `DJANGO_CSRF_TRUSTED_ORIGINS`.

Não coloque `DATABASE_URL` nem `SECRET_KEY` no Git. Em produção, o app falha ao iniciar
sem PostgreSQL, chave secreta e host explícito. HTTPS, redirecionamento, cookies de
sessão/CSRF seguros e cabeçalho do proxy do Render ficam ativados com `DEBUG=False`.
HSTS vale por um ano e inclui subdomínios; preload fica desativado até uma revisão
separada do domínio definitivo.

### Build, migrações e inicialização

O Dockerfile usa Node `26.13.1`, Python `3.12.6` (a versão local do projeto), instala
as dependências já declaradas, executa `npm ci` e `npm run build`, copia o React para
`dist/`, e coleta os assets com WhiteNoise. O comando de build local é:

```powershell
npm.cmd ci
npm.cmd run build
python manage.py collectstatic --noinput
```

O Render Free não disponibiliza comando de pré-deploy. Por isso o `CMD` aplica
`python manage.py migrate` antes de iniciar o Gunicorn com um worker. Isso também
aplica a primeira migração ao subir o banco vazio. Se estiver usando um ambiente com
shell e preferir executar manualmente, aplique `python manage.py migrate` antes de
iniciar `gunicorn traineros.wsgi:application --bind 0.0.0.0:$PORT --workers 1`.

Django atende o React no mesmo domínio e devolve a SPA nas rotas diretas como `/login`,
`/convite/...` e `/painel/alunos`. `/api/`, `/accounts/`, `/admin/` e `/static/` ficam
reservados às rotas existentes.

### Criar a conta comum para a Letícia

O plano Free não oferece shell do serviço. Crie a conta localmente, conectando o
comando de administração ao **External Database URL** do Postgres no painel do Render.
Instale as dependências e execute em um terminal local interativo:

```powershell
.\.venv\Scripts\Activate.ps1
$env:DATABASE_URL = Read-Host "External Database URL do Postgres do piloto"
$env:DJANGO_DEBUG = "1"
python manage.py create_pilot_user --username leticia --full-name "Letícia"
Remove-Item Env:DATABASE_URL
Remove-Item Env:DJANGO_DEBUG
```

O comando pede a senha duas vezes sem exibi-la e valida os requisitos do Django. Ele
cria uma conta comum sem privilégios de staff ou superusuário. Use uma senha temporária
forte, entregue-a à Letícia por um canal privado e peça que a troque após entrar. Não
registre senha, URL externo nem dados reais de alunos no README, em fixtures ou no Git.

### PDFs e persistência

O PDF do contrato é armazenado em `ContractDocument.pdf_content` no PostgreSQL, junto
com o snapshot imutável. Ele não depende do disco efêmero do serviço e sobrevive a
reinícios e novos deploys enquanto o banco existir. Não há upload de PDF em `MEDIA_ROOT`.
Antes de qualquer piloto com dados, confira no painel o ciclo de vida do banco e faça
backup/exportação fora do serviço.

**Limites do plano gratuito:** o Web Service pode suspender após inatividade e seu disco
local é efêmero. O PostgreSQL gratuito tem limite de 1 GB, expira após 30 dias e não
oferece backups gerenciados; o plano é adequado para demonstração curta com dados
fictícios, não para guardar dados de clientes. Confirme qualquer upgrade ou contratação
antes de criar recursos pagos.

### Roteiro do piloto publicado

- Entrar com a conta comum e sair; testar diretamente `/login` e recarregar
  `/painel/alunos` e `/painel/agenda`.
- No celular, criar convite, abrir o link em janela separada e enviar cadastro fictício.
- Revisar o cadastro e concluir; gerar o PDF e baixar em Documentos.
- Na Agenda, registrar **Cancelada pela Letícia** e confirmar a reposição pendente.
- Registrar outra aula como **Falta sem aviso**; conferir que fica no histórico e não gera reposição.
- Registrar uma mensalidade fictícia e marcá-la como paga.
- Repetir o acesso com uma segunda conta fictícia e confirmar que alunos, aulas,
  mensalidades, reposições e documentos da primeira conta não aparecem.
- Baixar o PDF, realizar um novo deploy e baixar novamente para confirmar que o arquivo
  continua disponível no PostgreSQL.

## Build e testes

```powershell
npm run test
npm run build
python manage.py test
```
