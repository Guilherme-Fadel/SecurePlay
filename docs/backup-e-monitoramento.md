# Backup e monitoramento

Este guia cobre os alertas de erro (Sentry), os logs, o health check e o backup do MySQL.
A plataforma atende crianças. Por isso nada aqui envia ou grava corpo de requisição,
cookies, cabeçalhos de autenticação, query string ou dados de perfil. Do usuário, sai só o id.

## 1. Aviso urgente: o plano Free do MySQL no Aiven vai acabar

Segundo a documentação do Aiven (consultada em 05/12/2026):

- desde 06/11/2026 não é possível criar serviços MySQL Free;
- em **21/12/2026** os serviços MySQL Free que ainda existirem serão desligados, e
  **os dados e os backups serão apagados**. Depois dessa data o Aiven não oferece
  recuperação self-service.

Se o banco de homologação ou de produção ainda estiver no plano Free, antes de 21/12/2026:

1. Rode `npm run db:backup` e `npm run db:backup-restore-test` (seção 5) e guarde o arquivo
   cifrado e a chave em lugares separados.
2. Migre para um plano pago (Developer, US$ 5/mês, é o menor) ou para outro provedor.
   Restaure o backup no serviço novo e troque as variáveis `DB_*` no Render.

Fontes:
[MySQL free tier](https://aiven.io/docs/products/mysql/concepts/mysql-free-tier),
[Free MySQL retired](https://aiven.io/free-mysql-database-retired).

## 2. O que o Aiven já faz de backup

| Plano MySQL | Preço (referência) | Histórico de backup | PITR |
|---|---|---|---|
| Free | — (em desativação) | A documentação não promete backup restaurável; tudo é apagado em 21/12/2026 | não |
| Developer | US$ 5/mês | 1 dia ("single backup only for disaster recovery") | não |
| Hobbyist | a partir de US$ 19/mês | 1 dia | não |
| Startup | a partir de US$ 75/mês | 2 dias | sim |
| Business | a partir de US$ 180/mês | 14 dias | sim |

Detalhes do Aiven:

- tira backup completo a cada 24 h com o myhoard (Percona XtraBackup, cifrado) e envia os
  binlogs continuamente;
- o PITR existe a partir do Startup;
- no Developer e no Hobbyist, o único backup serve para reconstruir o nó se ele se perder.
  Ele não protege contra um `DELETE` errado que aconteceu ontem;
- a restauração é feita por *fork* do serviço no console. Não existe download do backup
  do Aiven.

Por isso mantemos um **backup lógico próprio**, cifrado, fora do Aiven e com teste de
restauração.

Fontes:
[Backups do Aiven for MySQL](https://aiven.io/docs/products/mysql/concepts/mysql-backups),
[Alta disponibilidade e retenção por plano](https://aiven.io/docs/products/mysql/concepts/high-availability),
[Preços](https://aiven.io/pricing/mysql).

## 3. Alertas de erro (Sentry)

### Comportamento

- **Backend** (`@sentry/nestjs` v11): só é carregado quando `SENTRY_DSN` existe. Sem DSN o
  pacote nem é importado; carregá-lo custa ~50 MB de RAM, peso relevante no Render Free.
  Vão para o Sentry só os erros 5xx e os não tratados. Erros 4xx, validação e
  `HttpException` < 500 não vão. Cada evento leva a tag `request_id` (o mesmo valor
  de `x-request-id`) e, se houver sessão, `user.id`.
- **Frontend** (`@sentry/react` v11): carregado por import dinâmico só quando o build tem
  `VITE_SENTRY_DSN`. Sem session replay. Erros do axios com resposta 4xx ou sem resposta
  (rede ou offline) são descartados.
- **Privacidade**: no SDK v11, `sendDefaultPii` foi substituído por `dataCollection`.
  Deixamos tudo desligado: usuário, cookies, cabeçalhos, corpos, query string, dados de
  SQL e variáveis locais. Depois, `beforeSend`, `beforeSendSpan` e `beforeBreadcrumb`
  (`backend/src/observability/sentry-scrub.ts`, com cópia em `frontend/src/lib/sentryScrub.ts`
  e um teste que garante que as duas são iguais) fazem a limpeza:
  - removem `request.data`, cookies, cabeçalhos, query string e `extra`;
  - tiram a query e o fragmento das URLs e trocam por `:token` os segmentos de caminho
    com cara de token, como `/cadastro/<token>`;
  - nas mensagens de erro, trocam e-mails, números longos (CPF, telefone), textos entre
    aspas, JWT e `Bearer ...`;
  - descartam breadcrumbs de console e de cliques (`ui.*`);
  - deixam no usuário só o `id`.
- **Limite conhecido**: um nome digitado sem aspas no meio de uma mensagem de erro não é
  reconhecido. Não coloque dados pessoais em mensagens de exceção.
- **Tracing**: `SENTRY_TRACES_SAMPLE_RATE` / `VITE_SENTRY_TRACES_SAMPLE_RATE`, padrão `0`.
  Se ligar, use algo como `0.05`.
- **CSP**: `frontend/public/_headers` libera `https://*.ingest.sentry.io`,
  `https://*.ingest.us.sentry.io` e `https://*.ingest.de.sentry.io` em `connect-src`.

### Criar a conta e os dois projetos

1. Crie a conta em <https://sentry.io/signup/> com o plano **Developer (grátis)**: 1 usuário,
   5 mil erros e 30 dias de histórico. Ative o MFA da conta.
2. Ao criar a organização, escolha a região dos dados (US ou EU). As duas funcionam com
   a CSP atual.
3. Em **Settings > Security & Privacy** da organização, ligue **Require Data Scrubber**,
   **Require using Default Scrubbers** e **Prevent Storing of IP Addresses**.
4. Crie o projeto **secureplay-api** com a plataforma **NestJS**. Copie o DSN de
   *Project Settings > Client Keys (DSN)*.
5. Crie o projeto **secureplay-web** com a plataforma **React**. Copie o DSN.
6. Nos dois projetos, em *Security & Privacy*, confira os scrubbers e a opção de IP
   ligados. Em *Inbound Filters*, filtre os erros de extensões de navegador.
7. Em *Alerts*, crie uma regra que avise por e-mail na primeira ocorrência de um erro
   novo e outra para quando um erro passar de N eventos por hora.

### Variáveis

| Onde | Variável | Valor |
|---|---|---|
| Render (secureplay-api) | `SENTRY_DSN` | DSN do projeto secureplay-api |
| Render | `SENTRY_ENVIRONMENT` | `production` (ou `homologacao`) |
| Render | `SENTRY_TRACES_SAMPLE_RATE` | vazio ou `0` (opcional `0.05`) |
| Render | `SENTRY_ORG_URL` | opcional, `https://<org>.sentry.io`: o painel de saúde liga cada 5xx à busca por `request_id` |
| Cloudflare Pages (variáveis de **build**, Production e Preview) | `VITE_SENTRY_DSN` | DSN do projeto secureplay-web |
| Cloudflare Pages | `VITE_SENTRY_ENVIRONMENT` | `production` / `preview` |
| Cloudflare Pages | `VITE_SENTRY_TRACES_SAMPLE_RATE` | vazio ou `0` |

O release vem sozinho: `RENDER_GIT_COMMIT` no Render e `CF_PAGES_COMMIT_SHA` no build da
Pages. As variáveis `VITE_*` entram no build, então é preciso fazer um novo deploy da Pages
depois de criá-las. O DSN do frontend é público por natureza.

Localmente, o Sentry do backend inicia antes de o Nest ler o `.env`. Para testar, rode com
`node --env-file=.env dist/main.js` ou exporte `SENTRY_DSN` no shell.

## 4. Logs e request id

- Toda resposta traz `x-request-id` com um UUID gerado pela API; o id nunca vem do
  cliente. Um `x-request-id` recebido (proxy da Pages, cliente) só aparece nos logs, como
  campo separado `clientRequestId`, e só se for opaco: de 8 a 128 caracteres entre
  `A-Z a-z 0-9 . _ : -`. Fora disso, é ignorado.
- Erros 5xx devolvem `{ statusCode, message, requestId }`. Peça esse id ao usuário ao
  investigar e procure por ele nos logs do Render e na tag `request_id` do Sentry.
- Em produção (`NODE_ENV=production`) ou com `LOG_FORMAT=json`, cada evento é uma linha
  JSON. Os logs do Nest saem como
  `{"time","level","context","requestId","clientRequestId"?,"message"}` e os do Fastify
  como `{"level","time","requestId","clientRequestId"?,"req":{method,url sem query},"message"}`.
  Em desenvolvimento, saem em texto colorido, com os 8 primeiros caracteres do requestId.
- Nunca é logado corpo de requisição, query string ou cabeçalho. O filtro global registra
  só o nome e o código do erro, o status e a rota.

## 5. Health check

- `GET /` é *liveness*: responde `{ "status": "ok" }` sem tocar em dependências.
- `GET /health` é *readiness* e é o `healthCheckPath` do Render. Faz `SELECT 1` no MySQL e
  `PING` no Redis, cada um com timeout de 2 s:
  - se tudo responde: `200 {"status":"ok","checks":{"database":"ok","redis":"ok"}}`;
  - se algo falha: `503 {"status":"indisponivel","checks":{...:"falha"}}`, sem mensagem
    de driver nem host.

  A falha gera um `warn` no log e não vai para o Sentry. A rota é pública e fica fora
  do rate limit.
- Com `healthCheckPath`, o Render só promove um deploy quando `/health` responde 200. Se a
  checagem falhar por tempo prolongado, o Render tira a instância do ar e a reinicia. Um
  monitor externo gratuito (UptimeRobot, Better Stack) apontado para
  `https://<api>/health` avisa quando a API ou o banco caem. Esse monitor também mantém
  o Render Free acordado, o que consome as horas grátis do mês: um serviço ligado o mês
  todo usa cerca de 744 h das 750 h, então só funciona com **um** serviço Free no
  workspace do Render. Acordada, a API roda os jobs (notificações de hora em hora,
  resumos por e-mail, retenção LGPD) no horário, e o primeiro acesso não espera o boot.
  Configuração usada: monitor HTTP(s) em `https://<api>.onrender.com/health`, intervalo
  de 5 minutos, alerta por e-mail.

## 6. Backup lógico do MySQL

Script: `backend/scripts/backup-mysql.cjs`. Testes sem banco: `npm run test:backup`.

### Como funciona

1. **Dump.** Usa o `mysqldump` 8+ oficial se estiver no PATH, com
   `--single-transaction --skip-extended-insert --set-gtid-purged=OFF --routines --triggers --hex-blob`.
   Senão, usa streaming via `mysql2` dentro de `START TRANSACTION WITH CONSISTENT SNAPSHOT`,
   com tabelas, dados (INSERTs em lotes) e views. `BACKUP_METHOD=mysqldump|mysql2` força
   um dos dois. O `mysqldump` do MariaDB não é usado.
2. **Gravação.** O dump segue em stream para gzip e depois para AES-256-GCM, e é gravado
   em `backend/backups/secureplay-<db>-<data>.sql.gz.enc` (permissão 0600, pasta ignorada
   pelo Git). Nada é gravado em texto claro. O formato é: cabeçalho `SPBKP1`, IV de 12
   bytes, conteúdo cifrado e tag GCM de 16 bytes.
3. **Manifesto.** Ao lado fica `<arquivo>.manifest.json`, com SHA-256 do arquivo, método,
   tabelas e número de linhas de cada uma. Não contém dados pessoais. O manifesto é
   assinado (`hmac`): HMAC-SHA256 sobre o JSON canônico, com chave derivada da
   `BACKUP_ENCRYPTION_KEY` por HKDF-SHA256 (`info` `secureplay-backup/manifest-hmac/v1`).
   Quem não tem a chave não consegue trocar o manifesto por outro que passe na
   verificação.
4. **Upload opcional.** Se `S3_BUCKET_NAME`, `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY`
   existirem e `BACKUP_S3_UPLOAD` não for `false`, os dois arquivos vão para
   `s3://<bucket>/backups/mysql/`. O prefixo é sempre forçado para dentro de `backups/`,
   sem ACL pública e com SSE-S3 na AWS. `BACKUP_S3_BUCKET` permite usar outro bucket.

### Rodar

```bash
cd backend
node scripts/backup-mysql.cjs gen-key   # uma vez; guarde a chave no gerenciador de senhas
# no .env (ou no ambiente): DB_* de produção, BACKUP_ENCRYPTION_KEY e, se quiser, S3/AWS
npm run db:backup
npm run db:backup-restore-test          # último backup local; ou informe o arquivo
```

O backup não roda no serviço web do Render: a imagem Docker só leva `dist/`, e a chave de
backup não deve ficar no ambiente da API. Rode a partir de uma máquina confiável, com
Node 22. Para automatizar, use um agendador (cron local, GitHub Actions com os segredos
no repositório privado ou Render Cron Job, que é pago) que tenha acesso ao MySQL.
Frequência sugerida: diária, com teste de restauração semanal.

### Automático (GitHub Actions)

O workflow `.github/workflows/backup-banco.yml` roda todo domingo às 03:00 de Brasília
(06:00 UTC) e também pelo botão **Run workflow** na aba Actions. Ele:

1. faz o backup cifrado do banco com `mysql2` e envia arquivo e manifesto ao bucket;
2. roda o `restore-test` num MySQL 8.4 descartável do próprio runner (nunca no banco
   real), conferindo tabelas e linhas com o manifesto;
3. apaga os arquivos locais. Nenhum backup vira artifact, porque o repositório é público.

O GitHub só roda agendamentos da branch padrão: o workflow passa a valer quando a
developer for promovida para a main. Se algum segredo faltar, o job falha logo no
começo dizendo qual.

Segredos do repositório (*Settings → Secrets and variables → Actions*):

| Segredo | Valor |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Os mesmos do Render (TiDB). |
| `BACKUP_ENCRYPTION_KEY` | Saída de `node scripts/backup-mysql.cjs gen-key`. Guarde também fora do GitHub: sem ela nenhum backup abre. |
| `BACKUP_S3_BUCKET` | Bucket dos backups (de preferência só para isso, veja "Bucket" abaixo). |
| `BACKUP_AWS_REGION` | Região do bucket, ex.: `us-east-1`. |
| `BACKUP_AWS_ACCESS_KEY_ID`, `BACKUP_AWS_SECRET_ACCESS_KEY` | Usuário IAM só com `s3:PutObject` em `arn:aws:s3:::<bucket>/backups/*`. Não use as chaves da API. |

### Teste de restauração

`npm run db:backup-restore-test [arquivo]`:

1. confere a assinatura HMAC do manifesto, o SHA-256 do arquivo e faz uma passada
   completa só para verificar a tag GCM (decifra sem gravar nada). Se qualquer um falhar,
   para aqui, sem tocar no banco. Manifestos sem `hmac` (anteriores a esta versão) são
   recusados: para esses, use `decrypt`;
2. cria o schema `<db>_restore_test_<AAAAMMDDhhmmss>`, no mesmo servidor ou no informado
   em `RESTORE_DB_HOST/PORT/USER/PASSWORD/SSL`;
3. decifra, descompacta e restaura em stream (cliente `mysql` 8+ se existir, senão
   `mysql2`), já sabendo que o arquivo é autêntico;
4. compara tabelas e linhas com o manifesto e sai com código 1 se houver divergência;
5. apaga o schema temporário (`KEEP_RESTORE_SCHEMA=true` mantém para inspeção). O script
   só apaga schemas com o sufixo `_restore_test_<data>`.

A restauração no próprio Aiven ocupa espaço em disco temporariamente. Em planos pequenos,
prefira `RESTORE_DB_*` apontando para um MySQL local (ex.: o do `compose.test.yaml`).

### Restaurar de verdade

1. Pare as escritas: suspenda o serviço no Render ou ative a manutenção.
2. Baixe o arquivo e o manifesto: `aws s3 cp s3://<bucket>/backups/mysql/<arquivo> .`.
3. Valide com `npm run db:backup-restore-test <arquivo>`.
4. Restaure no banco de destino (de preferência um serviço novo, para manter o antigo
   intacto):

   ```bash
   node --env-file=.env scripts/backup-mysql.cjs decrypt <arquivo>.sql.gz.enc /tmp/restore.sql.gz
   gunzip -c /tmp/restore.sql.gz | mysql --host=... --port=... --user=... -p --ssl-mode=REQUIRED <banco>
   shred -u /tmp/restore.sql.gz   # o arquivo decifrado tem dados pessoais em claro
   ```

   O `decrypt` confere o manifesto (se estiver ao lado do arquivo) e a tag GCM numa
   passada sem saída antes de gravar qualquer byte em claro.
5. Ajuste `DB_*` no Render, se o banco mudou, e reative o serviço.

### Variáveis do backup (máquina que roda o script, não no Render)

| Variável | Uso |
|---|---|
| `BACKUP_ENCRYPTION_KEY` | Obrigatória. 32 bytes em base64 ou 64 caracteres hex (`gen-key`). Sem ela nenhum backup é restaurável: guarde uma cópia offline, fora do bucket. |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL`, `DB_CA_CERT_BASE64`, `DB_SSL_REJECT_UNAUTHORIZED` | As mesmas da API. |
| `BACKUP_DIR` | Pasta local (padrão `backend/backups`). |
| `BACKUP_METHOD` | `auto` (padrão), `mysqldump` ou `mysql2`. |
| `BACKUP_S3_UPLOAD` | `false` desliga o upload. |
| `BACKUP_S3_BUCKET` | Outro bucket (padrão `S3_BUCKET_NAME`). |
| `BACKUP_S3_PREFIX` | Padrão `backups/mysql/`, sempre dentro de `backups/`. |
| `S3_BUCKET_NAME`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE` | As do bucket de mídia (`docs/media-storage.md`). |
| `RESTORE_DB_HOST`, `RESTORE_DB_PORT`, `RESTORE_DB_USER`, `RESTORE_DB_PASSWORD`, `RESTORE_DB_SSL`, `RESTORE_DB_CA_CERT_BASE64` | Servidor do teste de restauração (padrão: o mesmo do `DB_*`). |
| `KEEP_RESTORE_SCHEMA` | `true` mantém o schema temporário. |

### Bucket

**Recomendado: bucket só para backups, separado do de mídia**, com:

- **Versionamento ligado** e **Object Lock** (modo *compliance* ou, no mínimo,
  *governance*) com retenção padrão de pelo menos 35 dias. Assim nem uma credencial vazada
  nem um erro apagam ou sobrescrevem um backup dentro da retenção. Object Lock só pode
  ser ligado na criação do bucket (ou com suporte da AWS depois): crie o bucket já assim.
- **Bloqueio de acesso público** total e criptografia padrão (SSE-S3 ou SSE-KMS).
- **Usuário IAM só para o job de backup, com apenas `s3:PutObject`** em
  `arn:aws:s3:::<bucket-de-backup>/backups/*`: sem `GetObject`, `ListBucket`,
  `DeleteObject` ou `PutObjectRetention`. Quem roda o backup consegue gravar, mas não ler
  nem apagar o que já está lá. Na máquina do backup, use `BACKUP_S3_BUCKET` e as
  credenciais `AWS_*` desse usuário, nunca as da API.
- Para restaurar, uma credencial separada, de uso pontual, com `s3:GetObject` (e
  `s3:ListBucket` se precisar listar) no mesmo prefixo, guardada fora do ambiente do job.
- *Lifecycle* em `backups/` para expirar versões depois da retenção (por exemplo, 35
  dias, ou mover para Glacier), para os backups não crescerem sem limite e cumprirem a
  retenção mínima prevista na política de privacidade.
- Sem CORS: o navegador nunca acessa backups.

**Se ainda usar o bucket de mídia** (padrão quando `BACKUP_S3_BUCKET` não existe), o
prefixo `backups/` continua privado: o bucket de mídia só entrega arquivos por URL
assinada, e a API nunca assina leitura de chaves em `backups/` (`S3Service` recusa, e
`resolveImageUrl` só assina os prefixos de mídia: `achievements/`, `challenges/`,
`collectibles/`, `empresas/`, `modulos/` e `ui/`). Ainda assim, a credencial da API
consegue apagar ou sobrescrever objetos ali; por isso o bucket separado com Object Lock é
o recomendado.
