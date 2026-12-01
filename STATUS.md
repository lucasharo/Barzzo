# Status

- Branch: feature/init
- Task ativa: 14 — Assinaturas (regras novas e correções), liberada pelo PO em 2026-12-01 à frente da 13
- Estado: EM_DESENVOLVIMENTO
- Próximo agente: Dev; Etapa 1 aplicada no Supabase DEV e publicada pela release/init em 2026-12-01; Etapa 2 implementada localmente, publicada no DEV com webhook no Supabase, falta validar no sandbox do Mercado Pago (ver `tarefas/14-assinaturas-regras/RESULTADO.md`)
- Acesso ao Supabase DEV: disponível pela CLI vinculada (conferido em 2026-12-01); a migration `20261127202057` está aplicada e versionada
- Pendências da 14 (etapa 3): chave Pix na conta do Mercado Pago
- Task 13 segue BLOQUEADA_POR_DECISAO: confirmar organização Supabase para cotar o custo do PRD; depois configurar Vercel e DNS

| Task | Issue | Nome | Estado |
|---|---:|---|---|
| 01 | #1 | Fundação, autenticação e usuários | CONCLUIDA |
| 02 | #2 | Barbearias, onboarding e equipe | CONCLUIDA |
| 03 | #3 | Serviços, jornadas e disponibilidade | CONCLUIDA |
| 04 | #4 | Agenda e agendamentos | CONCLUIDA |
| 05 | #5 | Marketplace e jornada do cliente | CONCLUIDA |
| 06 | #6 | Clientes, favoritos e avaliações | CONCLUIDA |
| 07 | #7 | Produtos, galeria e imagens | CONCLUIDA |
| 08 | #8 | Campanhas, cupons e influenciadores | CONCLUIDA |
| 09 | #9 | Notificações, dashboard e relatórios | CONCLUIDA |
| 10 | #10 | Assinaturas, Admin e produção | CONCLUIDA |
| HOTFIX-01 | #11 | Mercado Pago nas assinaturas | CONCLUIDA |
| 11 | #12 | Revisão de cupons, atribuição e comissões | CONCLUIDA |
| 12 | #13 | Influenciadores globais do Barzzo | CONCLUIDA |
| 13 | — | Lançamento web em Produção | BLOQUEADA_POR_DECISAO |
| 14 | — | Assinaturas (regras novas e correções) | EM_DESENVOLVIMENTO |

Atualizar em toda troca de gate. Nunca iniciar task posterior antes da anterior estar CONCLUIDA.
