# Planta N2 — SMART 4.0 · Grupo 4

SPA React + Vite para a IHM da planta, painel IoT, gêmeo digital do robô, MES/OEE e e-commerce. Este repositório contém o trabalho do front-end; ele não substitui os serviços dos Grupos 1, 2, 3 e 5.

## Requisitos locais

- Node.js 20.19+ ou 22.12+ (compatível com a versão do Vite declarada no `package.json`).
- npm.
- Gateway do Grupo 5 publicado no Render, com login, refresh, logout, RBAC e proxy multi-serviço. O front utiliza o contrato do repositório Sprint 3 recebido.
- URLs HTTPS/WSS: G1 e G3 já informaram seus hosts; falta confirmar a URL pública do G2.

## Executar

```bash
npm install
cp .env.example .env
npm run dev
```

Para validar antes de publicar:

```bash
npm test
npm run lint
npm run build
npm run preview
```

## Variáveis de ambiente

`VITE_WS_URL` aponta para o WebSocket público informado pelo Grupo 1: `wss://iot-clp-siemens-e-ingest-de-telemetria.onrender.com/ws`. O código usa esse endereço como padrão; o arquivo `.env.example` permite substituí-lo. Não coloque usuário, senha, JWT, API key ou `WS_TOKEN` em qualquer variável `VITE_`: valores `VITE_` são incluídos no bundle do navegador.

A página pública do G1 identifica um painel de teste WebSocket e informa que o token só é necessário quando `WS_TOKEN` está ativo. Por isso, o front tenta conectar sem token e solicita a credencial somente se o serviço rejeitar a conexão (código 4001). O caminho `/ws` é o caminho previsto pelo contrato de integração e ainda deve ser confirmado pelo G1 no deploy informado.

## Gateway e Vercel

O `vercel.json` contém exatamente um rewrite: `/api/:path*` para `https://smart40-auth-gateway.onrender.com/api/:path*`. O gateway encaminha `/api/v1/telemetry/*`, `/api/v1/cobot/*` e `/api/v1/mes/*` para os serviços correspondentes, preservando método, query string, corpo, `Authorization` e streams SSE. O front não aponta diretamente para os microsserviços. O app usa `HashRouter` para que rotas internas como `/#/dashboard` funcionem sem um segundo rewrite de fallback para `index.html`.

## Módulos

- **IHM / Operação:** disponível para OPERATOR, ENGINEER e ADMIN; estado compartilhado de telemetria, estações, esteira, robô, pedido atual, botoeira virtual, ACK e emergência.
- **IoT / Borda:** disponível para OPERATOR, ENGINEER e ADMIN; estado global mais recente, histórico REST e conexão WSS/REST.
- **Robô:** telemetria do gêmeo digital, juntas, TCP, garra, rotinas e inspeções; o último snapshot é preservado na sessão do navegador.
- **MES / Gestor:** MANAGER e ADMIN consultam relatórios, ordens, capacidade, peças e OEE pelo endpoint REST `/api/v1/mes/oee`; o snapshot SSE continua atualizando ordens.
- **E-commerce:** configuração de bloco e criação de OP pelo contrato POST do MES.
- **Autenticação:** login real em `POST /api/auth/login` com `{ usuario, senha }`; refresh rotativo em `/api/auth/refresh`; logout com tentativa de revogação em `/api/auth/logout`; sessão com access token em memória e refresh token em `sessionStorage`. Falha de rede/HTTP 5xx na renovação não encerra a sessão local; logout automático ocorre quando o gateway rejeita explicitamente o refresh token (401/403). O gateway é a autoridade final de RBAC. A tela informativa de administração de usuários foi removida; autenticação e permissões continuam sendo aplicadas pelo gateway.

## Limitações conhecidas / bloqueios externos

1. O repositório Sprint 3 atualizado do Grupo 5 já contém login, refresh, logout, `/me`, JWT, RBAC e proxy dos três serviços. O cliente do front foi ajustado para o payload real `{ usuario, senha }`. A homologação ainda precisa confirmar que as credenciais antigas do Grupo 4 correspondem às contas atualmente carregadas em `AUTH_USERS` no Render; o Grupo 5 gera senhas aleatórias ao regenerar as contas.
2. O gateway responde 501 para um microsserviço enquanto sua URL base (`IOT_SERVICE_URL`, `COBOT_SERVICE_URL` ou `MES_SERVICE_URL`) estiver vazia no Render. G1 e G3 já informaram seus hosts; G5 precisa configurar `IOT_SERVICE_URL=https://iot-clp-siemens-e-ingest-de-telemetria.onrender.com` e `MES_SERVICE_URL=https://smart40-mes-grupo3.onrender.com`. A URL pública do G2 ainda está pendente, assim como a confirmação dos endpoints/contratos dos serviços.
3. O Grupo 1 forneceu a página pública de teste; o front foi configurado para `wss://iot-clp-siemens-e-ingest-de-telemetria.onrender.com/ws`. Falta confirmar com o G1 o handshake nesse caminho, `WS_TOKEN` e o schema real de telemetria/ACK. Nenhum segredo é publicado em variável `VITE_`.
4. A matriz alinhada mantém telemetria para OPERATOR, ENGINEER e ADMIN; MANAGER fica com relatórios e OEE do MES. O painel do gestor não consulta endpoints IoT.
5. O SSE `/api/v1/mes/events` transmite snapshots de ordens (até 50); o OEE é consultado por REST em `/api/v1/mes/oee`, com atualização automática a cada 55 segundos e nova consulta quando chegam alterações de ordens.
6. O domínio definitivo da Vercel ainda precisa ser informado para alinhamento de Origin/CORS do broker WebSocket e dos serviços que exigirem validação de origem. As chamadas HTTP/SSE da SPA usam o rewrite de mesma origem para o gateway.

Consulte `docs/PENDENCIAS_PARA_GRUPOS.md`, `docs/SPRINT3_CHECKLIST.md` e `docs/evidence/sprint3/REGISTRO_HOMOLOGACAO.md`.

## Diagnóstico de sessão

Se a aplicação voltar ao login, abrir o DevTools (F12) e filtrar a aba Network por `auth`. Verificar os status de `POST /api/auth/login`, da primeira rota protegida (`/api/v1/...`) e de `POST /api/auth/refresh`. O console registra o caminho protegido e o status do refresh sem imprimir tokens. Um refresh rejeitado com HTTP 401/403 indica que o Grupo 5 deve conferir a validade/rotação do refresh token; uma falha de rede ou HTTP 5xx mantém a sessão local e deve ser tratada como indisponibilidade temporária do gateway. Nunca copiar senha, access token ou refresh token para evidências ou mensagens.
