# Login pela escola com Google (A8, fase 1)

Professores, coordenação e direção podem entrar com a conta Google Workspace da
escola. Alunos continuam com usuário/código e senha. O recurso fica **desligado**
enquanto faltar o cliente OAuth no Render ou o domínio da escola nas Configurações.

## Como funciona

1. Na tela de login, o botão **Entrar com Google** ("Para professores e equipe da
   escola") só aparece quando `GET /auth/capacidades` responde `loginGoogle: true`
   (cliente configurado e ao menos uma escola com domínio; nenhuma escola é revelada).
2. `POST /auth/google/inicio` gera `state`, `nonce` e o verificador PKCE, grava-os num
   cookie httpOnly assinado (`login_externo`, 10 min, chave derivada de `JWT_SECRET`) e
   devolve a URL do Google (authorization code + PKCE S256, escopos `openid email profile`).
3. O Google volta para `https://secureplaybr.com/login/google?code=...&state=...`. A página
   apaga o código da barra de endereço e envia `code` e `state` para
   `POST /api/auth/google/callback` (pelo proxy `/api` do site, cookies do próprio site).
4. O backend confere o `state` com o cookie (cada `state` vale uma vez, marca no Redis),
   troca o código no Google com o verificador PKCE e valida o ID token pelas chaves
   públicas do Google (JWKS em cache): assinatura RS256, `iss`, `aud`/`azp`, `exp`/`iat`,
   `nonce` e `email_verified`. O access token e o refresh token são descartados; nada do
   Google é guardado além do `sub` e do e-mail do vínculo.
5. Regras da conta:
   - O e-mail precisa ser de conta gerenciada do Workspace (`hd` igual ao domínio do e-mail)
     e o domínio precisa estar na lista da escola da conta.
   - **Primeiro acesso**: só vincula se já existir conta de equipe (professor, coordenação ou
     direção), ativa, com o **mesmo e-mail** verificado. Nenhuma conta é criada.
   - Depois do vínculo, a entrada é pelo `sub` do Google (trocar o e-mail no Google não
     muda a conta aberta). Esvaziar a lista de domínios desliga também quem já vinculou.
   - Aluno, suporte e conta da plataforma são recusados. Toda recusa mostra a mesma
     mensagem genérica; o motivo vai só para o log do servidor.
6. Depois disso segue exatamente o login por senha: confirmação de e-mail, senha a definir,
   MFA redefinido, **desafio de MFA** ou sessão no mesmo cookie `token` (com
   `session_version`). **O Google não dispensa o MFA**: com `MFA_ENCRYPTION_KEY` configurada,
   a equipe passa pelo app autenticador (ou pelo cadastro dele) como no login por senha.

Vínculos: a própria pessoa desvincula em **Minha conta** (`/admin/conta`), confirmando a
senha atual. A direção da escola vê e remove o vínculo de alguém da escola na ficha do
usuário (Pessoas > Usuários > editar); isso também encerra as sessões abertas da pessoa.
Trocar o e-mail da conta apaga o vínculo (a conta Google antiga deixa de abrir a conta).
A anonimização da LGPD apaga o vínculo. Eventos na
auditoria: `login_google.vinculado`, `login_google.desvinculado`,
`login_google.dominios_alterados`.

## 1. Criar o cliente OAuth no Google Cloud Console

Use uma conta Google da SecurePlay (não de uma escola).

1. Acesse <https://console.cloud.google.com/> e crie um projeto (ex.: `SecurePlay Login`).
2. **APIs e serviços > Tela de permissão OAuth** (Google Auth Platform > Branding):
   - Tipo de usuário: **Externo** (as escolas usam Workspaces diferentes do da SecurePlay).
   - Nome do app: `SecurePlay`; e-mail de suporte; logotipo opcional.
   - Domínios autorizados: `secureplaybr.com` (e `onrender.com` só se usar a volta direta
     na API, abaixo).
   - Links da página inicial, da política de privacidade (`https://secureplaybr.com/privacidade`)
     e dos termos (`https://secureplaybr.com/termos`).
3. **Acesso a dados (escopos)**: adicione só `openid`, `.../auth/userinfo.email` e
   `.../auth/userinfo.profile` (`openid email profile`). São escopos não sensíveis: não
   exigem verificação do Google.
4. **Público**: publique o app (**Em produção**). Em "Teste" só os usuários de teste
   cadastrados conseguem entrar.
5. **Clientes > Criar cliente > Aplicativo da Web**:
   - Nome: `SecurePlay produção`.
   - Origens JavaScript autorizadas: não precisa.
   - **URIs de redirecionamento autorizados**: `https://secureplaybr.com/login/google`
     (exatamente igual ao valor usado pelo backend, sem barra no fim).
6. Copie o **ID do cliente** e a **chave secreta do cliente**.

Para homologação, crie outro cliente com a URI do site de homologação
(`https://<site-de-homologação>/login/google`) e use as envs desse ambiente.

## 2. Variáveis no Render (serviço da API)

Em **Environment** do serviço `secureplay-api` (todas `sync: false` no `render.yaml`):

| Variável | Valor |
| --- | --- |
| `GOOGLE_OAUTH_CLIENT_ID` | ID do cliente (`...apps.googleusercontent.com`) |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Chave secreta do cliente (segredo: nunca no repositório) |
| `GOOGLE_OAUTH_REDIRECT_URI` | Vazio (recomendado): usa `PUBLIC_SITE_URL` + `/login/google` |

`PUBLIC_SITE_URL` já precisa estar definido (`https://secureplaybr.com`). Sem ID **e**
segredo, ou com URI inválida (não https, com usuário/senha ou fragmento), o login com
Google fica desligado e o botão não aparece. Depois de salvar, o Render reinicia a API.

### Sobre a URI de retorno

O site chama a API pelo proxy `/api` do Cloudflare Pages, e os cookies (`token`, o desafio
do MFA e o da tentativa do Google) são do domínio do site. Por isso o padrão é a volta pela
página `https://secureplaybr.com/login/google`. A volta direta na API
(`GOOGLE_OAUTH_REDIRECT_URI=https://secureplay-api.onrender.com/auth/google/callback`,
`GET /auth/google/callback`) **só funciona** quando o navegador fala direto com a API
(`VITE_API_URL` apontando para o Render e `COOKIE_SAME_SITE=none`): o cookie da tentativa
foi gravado pelo domínio da API e o proxy do Pages recusa navegação vinda de outro site.
Nesse modo a API responde com redirecionamento fixo para
`PUBLIC_SITE_URL/login/google?resultado=ok|mfa|mfa_cadastro|senha|mfa_recuperacao|cancelado|recusado|indisponivel`
(nada vem da requisição, sem token na URL). Cadastre no Google a mesma URI escolhida.

## 3. Ligar para uma escola

A direção da escola entra em **Configurações > Dados da empresa > Login com Google** e
informa os domínios do Google Workspace da escola (ex.: `escola.edu.br`). E-mails pessoais
(`gmail.com`, `outlook.com` etc.) são recusados; até 10 domínios. Vazio desliga.

## Rotas

| Rota | Acesso | Uso |
| --- | --- | --- |
| `GET /auth/capacidades` | pública | `{ loginGoogle }` para a tela de login |
| `POST /auth/google/inicio` | pública, 10/min por IP | URL do Google + cookie da tentativa |
| `POST /auth/google/callback` | pública, 10/min por IP | `{ code, state }` → resposta igual à de `POST /auth/login` |
| `GET /auth/google/callback` | pública, 10/min por IP | volta direta na API (ver acima) |
| `GET /auth/google/vinculo` | conta logada | vínculo da própria conta |
| `POST /auth/google/desvincular` | conta logada (`@EscritaDaPropriaConta`), 5/min | `{ senhaAtual }` |
| `GET/PUT /admin/empresa/login-google` | direção da escola | domínios aceitos |
| `GET/DELETE /admin/empresa/usuarios/:id/login-google` | direção da escola | vínculo de alguém da escola |

Migração: `LoginExterno1796083200000` (tabela `usuario_login_externo` e coluna
`empresa.dominios_google`).

## Problemas comuns

- **`redirect_uri_mismatch` no Google**: a URI cadastrada no cliente difere da usada pela
  API (confira `PUBLIC_SITE_URL`, barra final, http/https).
- **Botão não aparece**: falta ID/segredo no Render, `PUBLIC_SITE_URL` inválido, ou nenhuma
  escola cadastrou domínio (a resposta de `/auth/capacidades` fica em cache por 1 min).
- **"Não foi possível entrar com o Google"**: conta Google pessoal ou de outro domínio,
  e-mail diferente do da conta SecurePlay, conta de aluno, conta inativa, ou a conta já
  está vinculada a outra conta Google. O motivo exato aparece no log da API
  (`Login com Google recusado (motivo)`).
