# Planta N2 — SMART 4.0 · Grupo 4

SPA React + Vite para a IHM da planta, painel IoT, gêmeo digital do robô, MES/OEE e e-commerce. Este repositório contém o trabalho do front-end; ele não substitui os serviços dos Grupos 1, 2, 3 e 5.

## Requisitos locais

- Node.js 20.19+ ou 22.12+ (compatível com a versão do Vite declarada no `package.json`).
- npm.
- Gateway do Grupo 5 publicado no Render, com login, refresh, logout, RBAC e proxy multi-serviço. O front utiliza o contrato do repositório Sprint 3 recebido.
- URLs HTTPS/WSS publicadas pelos Grupos 1, 2 e 3.

## Executar

```bash
npm install
cp .env.example .env
npm run dev
```

Para validar antes de publicar:

```bash
npm run test:auth-client
npm run lint
npm run build
npm run preview
```

## Variáveis de ambiente

`VITE_WS_URL` é somente o endereço público WSS do Node-RED do Grupo 1. Não coloque usuário, senha, JWT, API key ou `WS_TOKEN` em qualquer variável `VITE_`: valores `VITE_` são incluídos no bundle do navegador.

O arquivo `.env.example` não contém segredos. Preencha a URL WSS somente depois que o Grupo 1 confirmar o endereço e o mecanismo de autenticação. O browser não permite definir livremente o cabeçalho `Authorization` no handshake nativo de WebSocket.

## Gateway e Vercel

O `vercel.json` mantém um único rewrite `/api/:path*` para o gateway do Grupo 5, seguindo a orientação de não deixar o navegador acessar os serviços diretamente e contornar autenticação. Para funcionar, o gateway precisa encaminhar `/api/v1/telemetry/*`, `/api/v1/cobot/*` e `/api/v1/mes/*` para os serviços correspondentes, preservando método, query string, corpo, `Authorization` e streams SSE.

O PDF do Sprint 3 descreve quatro rewrites por prefixo, enquanto o Grupo 5 solicitou um único rewrite para o gateway. Esta versão mantém o gateway centralizado; o Grupo 5 deve confirmar essa decisão e implementar o proxy. Não altere o `vercel.json` para apontar diretamente aos serviços sem alinhamento entre os grupos.

## Módulos

- **IHM / Operação:** estado compartilhado de telemetria, estações, esteira, robô, pedido atual, botoeira virtual, ACK e emergência.
- **IoT / Borda:** estado global mais recente, histórico REST e estado de conexão WSS/REST.
- **Robô:** telemetria do gêmeo digital, juntas, TCP, garra, rotinas e inspeções; o último snapshot é preservado na sessão do navegador.
- **MES / Gestor:** ordens, capacidade fixa, peças, inspeção, expedição, OEE REST e snapshot SSE das ordens; dados recentes são preservados durante a navegação.
- **E-commerce:** configuração de bloco e criação de OP pelo contrato POST do MES.
- **Autenticação:** login real em `POST /api/auth/login` com `{ usuario, senha }`; refresh rotativo em `/api/auth/refresh`; logout com tentativa de revogação em `/api/auth/logout`; sessão com access token em memória e refresh token em `sessionStorage`. O gateway é a autoridade final de RBAC; a rota de administração de usuários permanece informativa enquanto não houver API desse módulo.

## Limitações conhecidas / bloqueios externos

1. O repositório Sprint 3 atualizado do Grupo 5 já contém login, refresh, logout, `/me`, JWT, RBAC e proxy dos três serviços. O cliente do front foi ajustado para o payload real `{ usuario, senha }`. A homologação ainda precisa confirmar que as credenciais antigas do Grupo 4 correspondem às contas atualmente carregadas em `AUTH_USERS` no Render; o Grupo 5 gera senhas aleatórias ao regenerar as contas.
2. O gateway responde 501 para um microsserviço enquanto sua URL base (`IOT_SERVICE_URL`, `COBOT_SERVICE_URL` ou `MES_SERVICE_URL`) estiver vazia no Render. Ainda precisamos das URLs/deploys dos Grupos 1, 2 e 3.
3. O Grupo 1 ainda precisa confirmar URL WSS, caminho `/ws` e autenticação compatível com browser. Nenhum segredo é publicado em variável `VITE_`.
4. O RBAC atual do gateway nega GET de telemetria ao perfil MANAGER (403), mas o dashboard gerencial consulta histórico IoT. Alinhar essa política com os Grupos 1 e 5.
5. O SSE existente `/api/v1/mes/events` transmite snapshots de ordens (até 50); OEE continua REST. O aceite de OEE por SSE depende de endpoint adicional ou aprovação do professor para a alternativa implementada.
6. O domínio definitivo da Vercel ainda precisa ser informado para alinhamento de Origin/CORS do broker WebSocket e dos serviços que exigirem validação de origem. As chamadas HTTP/SSE da SPA usam o rewrite de mesma origem para o gateway.

Consulte `docs/PENDENCIAS_PARA_GRUPOS.md`, `docs/SPRINT3_CHECKLIST.md` e `docs/evidence/sprint3/REGISTRO_HOMOLOGACAO.md`.
