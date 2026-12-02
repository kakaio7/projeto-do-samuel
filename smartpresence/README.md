# SmartPresence

Sistema de gestão escolar organizado em `frontend/` (React/Vite) e `backend/`
(Express/Prisma). O schema Prisma foi introspectado do PostgreSQL existente no
Neon. Nenhuma migração foi executada e as features não criam nem alteram tabelas.

## Requisitos e configuração

- Node.js 20.19+ (ou 22.12+) e npm
- Banco PostgreSQL acessível no Neon

Copie `backend/.env.example` para `backend/.env` e preencha as variáveis no
backend. `DATABASE_URL` nunca deve estar no frontend. Use `sslmode=verify-full`
e gere `JWT_SECRET` com:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Mantenha `FRONTEND_ORIGIN=http://localhost:5173` no desenvolvimento. O schema
local foi obtido por introspecção (`npm run db:pull`). Não execute `prisma
migrate` nem `prisma db push` no banco existente. Algumas constraints `CHECK`
do Neon não são representadas completamente pelo Prisma e devem ser mantidas.

## Execução local

Na raiz do workspace, instale e gere o cliente Prisma:

```powershell
npm install
npm --prefix smartpresence/backend install
npm --prefix smartpresence/frontend install
npm --prefix smartpresence/backend run db:generate
npm run dev
```

Abra `http://127.0.0.1:5173/`. O comando inicia a API na porta 3001 e o Vite;
`Ctrl+C` encerra os dois. `GET /api/health` verifica a conexão com o banco.

## Primeiro administrador

Execute `npm run admin:create` dentro de `smartpresence/backend`. O utilitário
solicita nome, e-mail e senha sem ecoar a senha no terminal; armazena somente
hash bcrypt e atribui o perfil `ADMIN` existente. Ele se recusa a criar outra
conta ADMIN ativa e não altera o schema.

## Funcionalidades

- Login JWT, perfis, bloqueio após tentativas inválidas e troca de senha inicial.
- Painel com indicadores e gráfico consultados no Neon.
- CRUD de alunos, professores, turmas integrais, disciplinas, anos letivos e
  matrículas, com filtros e paginação.
- Atribuição de disciplina/professor a turma, agendamento de aulas, chamada por
  aula e acesso restrito do professor às próprias turmas.
- Frequência diária, entrada/saída RFID, histórico individual, correções com
  motivo e responsável, fechamento explícito de chamadas e relatório CSV.
- Gestão de cartões RFID, associações, dispositivos, contas e perfis existentes,
  configurações escolares e auditoria.

## API principal

Exceto login, health check e endpoint de leituras RFID, as rotas exigem
`Authorization: Bearer <JWT>` e o perfil autorizado.

| Método e rota | Uso |
|---|---|
| `POST /api/auth/login` | Login com `email` e `password`; JWT de 15 minutos |
| `GET /api/dashboard` | Indicadores e tendência de frequência |
| `GET/POST /api/students` | Consultar/criar alunos; `PATCH/DELETE /api/students/:id` edita/desativa |
| `GET/POST /api/teachers` | Consultar/criar professores |
| `GET/POST /api/classes` | Consultar/criar turmas integrais |
| `GET/POST /api/subjects` | Consultar/criar disciplinas |
| `GET/POST /api/school-years` | Consultar/criar anos letivos |
| `GET/POST /api/enrollments` | Consultar/criar matrículas |
| `GET/POST /api/class-subjects` | Consultar/criar vínculo turma, disciplina e professor |
| `GET/POST /api/lessons` | Consultar/agendar aulas |
| `GET /api/lessons/:id/attendance` | Lista da chamada e frequência da aula |
| `PATCH /api/lessons/:lessonId/attendance/:enrollmentId` | Lançar presença; correções exigem motivo |
| `POST /api/lessons/:id/attendance/close` | Fecha chamada da aula e marca pendências como ausentes |
| `GET /api/attendance/school?date=AAAA-MM-DD` | Chamada escolar diária |
| `PATCH /api/attendance/school/:enrollmentId` | Lançar/corrigir frequência diária |
| `POST /api/attendance/school/close` | Fecha uma data e converte pendências em ausências |
| `GET /api/students/:studentId/attendance` | Histórico individual |
| `GET /api/reports/attendance?start=AAAA-MM-DD&end=AAAA-MM-DD` | Relatório agregado; também aceita `class_id` |
| `GET/POST /api/rfid/cards` | Consultar/cadastrar cartões RFID |
| `POST /api/rfid/readings` | Leitura autenticada para dispositivo Arduino/ESP32 |
| `GET/POST /api/devices` | Consultar/cadastrar dispositivos; chave retornada uma única vez |
| `GET/PATCH /api/users` | Gerenciar contas (ADMIN/COORDINATOR) |
| `GET /api/audit` | Consultar auditoria (ADMIN/COORDINATOR) |
| `GET/PATCH /api/settings` | Consultar/alterar horários (ADMIN/COORDINATOR) |
| `POST /api/account/change-password` | Trocar senha, exigindo senha atual |

O perfil `TEACHER` acessa somente as rotas `/api/teacher/...` e as aulas
vinculadas ao seu usuário. SECRETARY não tem acesso à gestão de usuários,
configurações ou auditoria. Ausência escolar não é inferida por falta de leitura
RFID; somente o fechamento explícito da chamada marca pendências como ausentes.

## Protocolo Arduino / ESP32

1. Cadastre o dispositivo no painel. Guarde a chave secreta retornada; somente
   o hash é armazenado e a chave em texto não pode ser recuperada.
2. O dispositivo envia uma requisição HTTPS `POST /api/rfid/readings`:

   ```http
   X-Device-Id: 123
   X-Device-Key: <chave-do-dispositivo>
   Content-Type: application/json
   ```

   ```json
   { "uid": "A1B2C3D4", "direction": "IN" }
   ```

   Para saída, use `"direction": "OUT"`. Resposta de sucesso inclui `result`,
   `attendance_status` e nome do aluno. Leituras inválidas informam um resultado
   e mensagem. UID é normalizado em maiúsculas.

A API verifica credencial do dispositivo, cartão, associação, aluno, matrícula
ativa no ano letivo, horário e duplicidade. Dispositivo bloqueado/revogado,
cartão inativo, matrícula inativa e leituras fora do horário não registram
frequência. A chave do dispositivo não substitui HTTPS.

## Segurança e produção

- Mantenha `DATABASE_URL`, `JWT_SECRET` e chaves RFID somente no ambiente do
  backend. Nunca versione `backend/.env`; rotacione credenciais compartilhadas.
- Configure `FRONTEND_ORIGIN` para a origem HTTPS exata do site publicado.
- Use TLS em frontend, API e conexão ao Neon; restrinja acesso ao banco.
- Revise perfis e o provisionamento da primeira conta antes da publicação.
- Nenhuma feature desta entrega cria tabelas. Preserve as constraints e relações
  existentes do Neon; mudanças no schema requerem revisão explícita.
- Confirme data, turma e lista antes de fechar uma chamada, pois pendências serão
  marcadas como ausências.

## Validação

```powershell
npm --prefix smartpresence/backend test
npm --prefix smartpresence/backend run db:generate
npm --prefix smartpresence/backend audit
npm --prefix smartpresence/frontend run lint
npm --prefix smartpresence/frontend run build
```
