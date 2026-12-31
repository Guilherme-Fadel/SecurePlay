# Migração do banco: Aiven MySQL Free → TiDB Cloud Starter

O Aiven desliga o MySQL Free em **21/12/2026** e apaga dados e backups ([aviso](https://aiven.io/docs/products/mysql/concepts/mysql-free-tier)). O destino escolhido é o **TiDB Cloud Starter**: grátis, compatível com MySQL, 5 GiB por instância, 50 milhões de RUs por mês, sem cartão. O Valkey (Redis) continua no Aiven Free.

Faça tudo **antes de 21/12** e, de preferência, num horário sem uso. Tempo total: cerca de 30 minutos. A cópia em si leva segundos no volume atual.

## O que já foi ajustado no código

- `FOR SHARE` / `LOCK IN SHARE MODE` viraram `FOR UPDATE` (o TiDB recusa trava compartilhada por padrão). No MySQL o comportamento continua correto, só mais serializado.
- Pool de conexões fecha conexões ociosas em 240 s (`DB_POOL_IDLE_TIMEOUT_MS`), antes do corte de ~340 s do TiDB Cloud. Também dá para ajustar `DB_POOL_SIZE` (padrão 10) e `DB_POOL_MAX_IDLE` (padrão igual ao `DB_POOL_SIZE`).
- TLS com a CA pública do sistema quando `DB_CA_CERT_BASE64` está vazio, verificando o certificado.
- `DB_SYNCHRONIZE` passa a `false` no `render.yaml`: schema só por migração.
- Ferramenta `npm run db:migrar-banco` (`backend/scripts/migrar-banco.cjs`): `previa`, `copiar` e `conferir`. Copia o schema exatamente como está no banco atual (`SHOW CREATE TABLE`, preservando a tabela `migrations` e o `AUTO_INCREMENT`), acrescenta `AUTO_ID_CACHE=1` no TiDB para os ids continuarem sequenciais, copia os dados em lotes de 500 pela chave primária e confere contagem + SHA-256 de cada tabela. Recusa destino que não esteja vazio e origem igual ao destino. Não imprime senhas.
- Validado em MySQL 8.0 local: todas as migrações num banco vazio, as specs de integração de turmas (inclusive importação de alunos concorrente) e de jogos, e uma cópia de ~24 mil linhas da massa de teste com conferência "Tudo igual".

## Passo a passo

### 1. Criar o TiDB Cloud (você)

1. Entre em https://tidbcloud.com e crie a conta (Google ou e-mail). Ligue MFA.
2. **Create Cluster** → **Starter** → provedor **AWS**, região **N. Virginia (us-east-1)**, a mesma do Render. Nome: `secureplay`.
3. Na instância, **Connect** → **Generate Password**. Guarde host, porta (4000), usuário (`xxxx.root`) e senha num gerenciador de senhas.
4. Em **SQL Editor** (ou pelo cliente), rode `CREATE DATABASE secureplay;`.
5. Opcional: em **Spending limit**, deixe 0 para nunca gerar cobrança.

### 2. Backup do Aiven (na sua máquina, em `backend/`)

```bash
npm run db:backup
npm run db:backup-restore-test   # opcional, confere o backup
```

Guarde o arquivo `.sql.gz.enc` e a `BACKUP_ENCRYPTION_KEY` fora do repositório. Esse é o plano B.

### 3. Copiar para o TiDB (na sua máquina, em `backend/`)

No `.env` (o mesmo que aponta para o Aiven), acrescente só o destino:

```
TARGET_DB_HOST=gateway01.us-east-1.prod.aws.tidbcloud.com
TARGET_DB_PORT=4000
TARGET_DB_USER=xxxx.root
TARGET_DB_PASSWORD=...
TARGET_DB_NAME=secureplay
TARGET_DB_SSL=true
```

Depois:

```bash
npm run db:migrar-banco -- previa     # contagens do Aiven e "Destino ... vazio, pronto"
npm run db:migrar-banco -- copiar
npm run db:migrar-banco -- conferir   # precisa terminar com "Tudo igual."
```

Se o `conferir` acusar diferença porque alguém usou o site durante a cópia, apague e recrie o banco `secureplay` no TiDB e repita a partir do `copiar`.

### 4. Trocar o Render (você)

Em Render → `secureplay-api` → **Environment**:

| Variável | Valor |
|---|---|
| `DB_HOST` | host do TiDB |
| `DB_PORT` | `4000` |
| `DB_USER` | `xxxx.root` |
| `DB_PASSWORD` | senha do TiDB |
| `DB_NAME` | `secureplay` |
| `DB_SSL` | `true` |
| `DB_SSL_REJECT_UNAUTHORIZED` | `true` |
| `DB_CA_CERT_BASE64` | **vazio** (apague o valor do Aiven) |
| `DB_SYNCHRONIZE` | `false` |

Salve: o Render reinicia a API.

### 5. Conferir no ar

1. `https://<api>/health` responde `ok` para banco e Redis.
2. Entrar em https://secureplaybr.com com um aluno e com um admin.
3. Abrir o Ranking, jogar uma partida e concluir uma aula.
4. Nos logs do Render, nenhum erro de conexão nos primeiros 10 minutos.

### 6. Depois

- A partir daqui, migrações novas rodam com o `.env` apontando para o TiDB (`npm run db:migrate`). Troque o `DB_*` do `.env` local para o TiDB e remova os `TARGET_*`.
- Mantenha o Aiven MySQL ligado até 21/12 como volta. Depois disso ele some sozinho.
- Migrações futuras devem evitar `FOR SHARE`, triggers, procedures e remoção de valores de `enum` (o TiDB não aceita).

## Voltar atrás

Até 21/12: no Render, devolva as variáveis `DB_*` do Aiven (incluindo `DB_CA_CERT_BASE64`). O que foi gravado só no TiDB nesse meio-tempo fica no TiDB; se precisar, use `db:migrar-banco` no sentido contrário para um banco vazio.
