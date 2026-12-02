# TrainerOS — backend MVP

Backend do primeiro fluxo de cadastro, seguindo a sequência do `TrainerOS.html`: a personal cria um convite com plano, mensalidade e vencimento; o aluno consulta o convite e envia seus dados; a personal lista e revisa apenas os próprios cadastros.

## Requisitos

- Python 3.10+
- Dependências em `requirements.txt`

## Executar localmente

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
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
- `PATCH /api/registrations/{id}/` (autenticado + CSRF): corrige `name`, `email` e `whatsapp` e, quando apropriado, define `status` como `done`.

O prazo padrão do convite é de 168 horas e pode ser alterado pela configuração `INVITATION_TTL_HOURS`. O token é armazenado como hash. A submissão valida o convite com uma atualização condicional dentro de transação, impedindo reutilização mesmo quando chegam requisições simultâneas.

## Testes

```powershell
python manage.py test
```
