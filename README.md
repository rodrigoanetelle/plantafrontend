# SMART 4.0 — Planta N2

**Interface web para um projeto de automação e monitoramento industrial.**

O SMART 4.0 é um projeto acadêmico desenvolvido em equipe no contexto da Planta N2. Este repositório reúne a aplicação de front-end do Grupo 4, com foco em interface homem-máquina (IHM), experiência do usuário e integração com serviços da solução.

## Objetivo

Desenvolver uma interface web para apresentar e operar funcionalidades da solução industrial, organizando a navegação e a interação do usuário com os recursos disponibilizados pela aplicação e pelos serviços integrados.

## Tecnologias

- React
- Vite
- JavaScript
- Tailwind CSS
- React Router
- Lucide React
- Integração com APIs REST
- Comunicação em tempo real por WebSocket seguro (WSS) e Server-Sent Events (SSE), conforme os serviços integrados
- Autenticação e controle de acesso integrados ao gateway JWT do projeto

## Escopo do repositório

Este repositório concentra o desenvolvimento do front-end. A aplicação foi construída para se integrar à infraestrutura e aos serviços disponibilizados pelo projeto; portanto, algumas funcionalidades dependem do gateway e dos serviços externos correspondentes.

## Executar localmente

### Requisitos

- Node.js instalado.
- npm instalado.
- Acesso às configurações dos serviços utilizados pela aplicação, quando necessário.

### Instalação

Clone o repositório:

```bash
git clone https://github.com/rodrigoanetelle/plantafrontend.git
cd plantafrontend
```

Instale as dependências:

```bash
npm install
```

Inicie o ambiente de desenvolvimento:

```bash
npm run dev
```

Para verificar os comandos disponíveis, consulte a seção `scripts` do `package.json`. As variáveis de ambiente necessárias devem ser configuradas localmente; não publique tokens, senhas ou credenciais no repositório.

## Integrações

A aplicação foi projetada para trabalhar com os serviços do projeto por meio de:

- APIs REST para troca de dados com os serviços.
- WebSocket seguro (WSS) e Server-Sent Events (SSE) para comunicação em tempo real, conforme os endpoints disponíveis.
- Gateway de autenticação baseado em JWT.

A disponibilidade dessas integrações depende da configuração e da execução dos serviços correspondentes.

## Organização e apresentação

Para facilitar a avaliação do projeto, mantenha neste README apenas informações relevantes para quem deseja entender, executar ou avaliar a aplicação. Registros internos de sprint, pendências operacionais e histórico de homologação devem ficar em documentos separados, como `docs/` ou no sistema de gerenciamento do projeto.

Adicione capturas reais da aplicação em `docs/screenshots/`, por exemplo:

- Tela principal da IHM.
- Telas de navegação e operação.
- Demonstração das integrações que estejam disponíveis.

Não inclua telas ou funcionalidades que ainda não tenham sido implementadas ou validadas.

## Trabalho em equipe

Projeto desenvolvido colaborativamente pelo Grupo 4, com divisão de atividades entre desenvolvimento de front-end/IHM, experiência de usuário, integração e versionamento.

Na apresentação curricular, descreva apenas as atividades das quais participou diretamente. Uma forma objetiva de apresentar a experiência é:

> Participação no desenvolvimento de uma interface web industrial com React e Vite, trabalhando na construção de componentes e telas, organização da navegação e integração do front-end com serviços da aplicação.

Ajuste essa descrição para refletir exatamente suas entregas individuais.

## Próximas melhorias possíveis

- Adicionar imagens reais e uma demonstração da aplicação.
- Documentar os principais módulos e fluxos da interface.
- Incluir um `.env.example` com nomes de variáveis, sem valores secretos.
- Automatizar lint, testes e build com GitHub Actions após confirmar os scripts e testes existentes.
- Manter informações de sprint e homologação fora do README principal.

---

Projeto acadêmico desenvolvido no **SENAI Mariano Ferraz — Planta N2, Grupo 4**.
