# Task 14: Plano técnico

Base: `TASK.md`. Estudo de 2026-12-01 sobre `feature/init` (`f0f7132`), por leitura de código, migrations, API REST do Supabase DEV e Mercado Pago. Fluxos não reproduzidos.

## 1. Problemas que o plano corrige

1. O acesso pago não expira; trial vencido só é barrado em telas.
2. A assinatura é ativada quando o `preapproval` fica `authorized`, antes do pagamento aprovado.
3. O webhook grava o evento antes de processar e descarta o segundo `updated` do mesmo recurso.
4. Falha da RPC grava a barbearia como `ativo`.
5. Cancelar o `preapproval` antigo no upgrade desliga a renovação nova.
6. Pagamento recusado bloqueia na hora.
7. Várias assinaturas `ativa` por barbearia e `preapproval` autorizado sem vínculo local (DEV).
8. Dois webhooks (Vercel e Edge Function), sem segredo no DEV.
9. Pelas migrations, `suspensa`, `ativa` e `vencida` não cabem em `barbearias.status_assinatura` (conferir no banco).
10. Alertas dependem de cron da Vercel sem `CRON_SECRET`.

## 2. Pré-requisitos

| Item | Motivo | Quem |
|---|---|---|
| Acesso SQL ao projeto `gdgeokfwkbusemayqucb` (MCP autorizado ou `supabase login`) | Aplicar migrations e conferir grants e restrições; o MCP negou permissão | PO |
| Chave Pix cadastrada na conta Mercado Pago | Gerar Pix | PO |
| Segredo e URL do webhook no painel do Mercado Pago | Validar assinatura das notificações | PO + Dev |
| `CRON_SECRET` na Vercel do Parceiro | Conciliação periódica | Dev |
| Decidir a migration não versionada `20261127202057` | Altera `criar_filial`, que a Task 14 também altera | Líder |
| Liberar a Task 14 com a Task 13 bloqueada | `STATUS.md` permite uma task ativa por vez | PO |

Conferido em 2026-12-01, após a aprovação: a CLI do Supabase vinculada acessa o projeto e a migration `20261127202057` está aplicada no DEV (falta versioná-la). Ficam resolvidos o acesso SQL e a liberação da Task 14.

## 3. Arquitetura

### 3.1 Fonte de verdade do acesso

O acesso é calculado no banco, a partir do teste (`barbearias.trial_fim`) e da assinatura vigente da matriz:

- `situacao_assinatura(barbearia_id)`: devolve `teste`, `ativa`, `tolerancia`, `bloqueada` ou `suspensa`, a data limite, o plano efetivo e os limites. Filial resolve pela matriz.
- `barbearia_pode_operar(barbearia_id)`: booleano usado por busca, horários, gatilhos e telas.
- `barbearias.status_assinatura` continua como cache para as telas atuais, atualizado só por essas rotinas. A decisão de bloqueio usa a função, então não depende do atraso do cron.

### 3.2 Banco (migrations incrementais)

| Objeto | Mudança |
|---|---|
| `planos` | `preco_anual`; textos de recursos coerentes com os limites |
| `assinaturas` | ciclo `anual`; `forma_pagamento` (`cartao`, `pix`); `carencia_ate`; `proximo_plano_id`, `proximo_ciclo`; status inclui `agendada` |
| `assinaturas` | índice único parcial: uma `ativa` e no máximo uma `pendente`/`agendada` por barbearia |
| `assinaturas_pagamentos` | reutilizar: `tipo` (primeira, renovacao, upgrade), `status`, `valor`, `forma_pagamento`, dados e validade do Pix |
| `eventos_webhook_mercadopago` | `status` e `erro`; `processado_em` só em sucesso |
| `barbearias` | restrição de status com `vencida` e `suspensa`; suspensão do Admin não é sobrescrita por pagamento |
| RPCs | uma RPC transacional por transição (aprovar pagamento, recusar, cancelar, aplicar troca agendada), só `service_role` |

Antes do índice único, limpar as linhas duplicadas do DEV, com autorização.

### 3.3 Bloqueio e limites

- Gatilho `BEFORE INSERT` em `agendamentos` (Cliente e Parceiro inserem direto na tabela).
- `buscar_barbearias_com_distancia` e as RPCs de horários filtram por `barbearia_pode_operar`; revisar consultas diretas do Cliente (`Inicio.tsx`, `BarbeariaDetalhes.tsx`) e da Landing.
- Agendamentos já marcados são mantidos e podem ser concluídos, cancelados ou reagendados.
- Gatilho em `profissionais` (criação e reativação), com trava na linha da matriz. Cobre convite e criação de filial.
- `criar_filial` passa a usar o plano efetivo.

### 3.4 Cartão (`POST /preapproval`)

| Caso | Fluxo |
|---|---|
| Assinatura nova sem teste | Cria `preapproval`; fica `pendente` até a fatura aprovada |
| Solo ou Pro no teste | `auto_recurring.start_date = trial_fim`; fica `agendada` |
| Upgrade (e Growth ou Rede no teste) | Novo `preapproval` no valor da diferença. Na fatura aprovada: reajusta para o preço cheio, ativa, cancela o anterior. Recusada: cancela o novo e mantém o anterior |
| Downgrade | Grava `proximo_plano_id`; atualiza valor e frequência para a próxima cobrança, ou cria novo com `start_date = data_fim` se a frequência não puder ser alterada |
| Cancelamento | Cancela no Mercado Pago o ID vinculado; acesso até `data_fim` |
| Reativação | Novo `preapproval` com `start_date = data_fim` |
| Recusa na renovação | `carencia_ate = vencimento + 7 dias`; avisa; bloqueia só ao fim da tolerância |

Crédito do upgrade: `valor do período atual x dias restantes / dias totais do período`, calculado só no servidor, com datas reais (hoje usa 30 e 180 fixos). A tela mostra o valor devolvido pela API.

Provar em sandbox antes de implementar: `start_date` futuro, reajuste após a primeira fatura (que pode levar cerca de 1 hora), troca de frequência e frequência de 12 meses.

### 3.5 Pix

- Cobrança avulsa por ciclo, criada no servidor, com QR Code e copia e cola, validade de 24 horas.
- Avaliar a API de Orders (recomendada pelo Mercado Pago para integrações novas) contra `/v1/payments`; registrar a decisão e atualizar `seguranca_e_integracoes.md`, que hoje proíbe `/v1/payments` para assinatura.
- Renovação paga antes soma a partir de `data_fim`. No teste, soma a partir de `trial_fim`.
- Upgrade só vale após aprovação.
- Trocar de cartão para Pix cancela o `preapproval`.
- Renovação automática por Pix fica fora até confirmação de disponibilidade.

### 3.6 Webhook e conciliação

> Alterado pelo PO em 2026-12-01: o webhook e a conciliação rodam na Edge Function do Supabase; a rota da Vercel só repassa; rotina por `pg_cron`; sem exigir segredo enquanto o painel não tiver um. Detalhes em `RESULTADO.md`.

- Manter um único endpoint (proposta: `/api/webhooks/mercadopago`, já documentado). Conferir a URL configurada no painel antes de desligar a Edge Function.
- Segredo obrigatório em todo ambiente publicado.
- Consultar o recurso no Mercado Pago, aplicar a RPC e só então marcar como processado. Erro responde 500 para o provedor repetir.
- Idempotência por pagamento (`assinaturas_pagamentos`) e por estado, sem descartar atualizações.
- Evento de assinatura altera apenas a linha com o mesmo ID.
- Conciliação diária: pendentes, vencendo e divergentes são consultados no Mercado Pago.
- Contestação e estorno encerram o acesso do pagamento afetado.

### 3.7 Alertas

`pg_cron` (já usado nas notificações) executa uma função que insere em `notificacoes`, com índice único por barbearia, marco e data de vencimento. O gatilho atual envia o push. Destinatários: dono e gerentes. Marcos: 7, 3, 1 e 0 dias para teste e Pix; para cartão com renovação ativa, avisar só falha e fim da tolerância, e a renovação próxima de forma informativa. Remover `api/cron/alertas-assinatura.js` e o cron da Vercel correspondente.

### 3.8 Telas

Protótipo HTML aprovado antes de alterar o app, com `ui-ux-pro-max` e o design system: três ciclos, cartão ou Pix, resumo do upgrade, downgrade agendado, reativação, estados de pagamento pendente, tolerância e bloqueio, aviso no painel. Corrigir o Pro marcado como atual no teste. Admin: status, MRR com anual e suspensão. Web e Android com o mesmo comportamento; subir a versão do app se houver novo APK.

## 4. Etapas

| Etapa | Entrega | Verificação |
|---|---|---|
| 1. Base | Preço anual, função de acesso, bloqueio, status, assinatura única | Testes de RLS e SQL: vencida não agenda nem aparece |
| 2. Cartão | Provas em sandbox, RPCs de transição, webhook único, conciliação, upgrade | Aprovado, recusado, repetido e fora de ordem |
| 3. Pix | Cobrança, QR Code, confirmação | Aprovado, expirado, pago antes do vencimento |
| 4. Regras | Limites, teste, downgrade, cancelamento e reativação | Concorrência de profissionais e filiais; trocas agendadas |
| 5. Alertas e telas | Notificações, protótipo, Parceiro e Admin | Cada marco uma vez; QA visual e Android |

Cada etapa passa por lint, typecheck, testes, build e publicação em DEV (`release/init`) somente com autorização. Atualizar `produto.md`, `banco.md` e `seguranca_e_integracoes.md` junto do código.

## 5. Decisões aprovadas pelo PO em 2026-12-01

1. Troca imediata só quando plano e ciclo são iguais ou maiores (e ao menos um aumenta). Se algum diminuir, agenda para o fim do período.
2. A mesma pessoa em matriz e filial conta uma vez no limite. O dono conta como profissional enquanto estiver ativo.
3. Quem já está acima do limite não tem profissional desativado; apenas não adiciona outro.
4. Assinar Solo no teste exige já estar dentro de 1 profissional.
5. Cartão recusado na primeira cobrança ao fim do teste também tem 7 dias. Pix e teste sem assinatura não têm tolerância.
6. Os 30 dias extras no semestral deixam de ser prometidos como automáticos (`produto.md`) e seguem como benefício concedido pelo Admin.
7. Diferença de upgrade abaixo do mínimo aceito pelo Mercado Pago é cobrada no valor mínimo.

## 6. Riscos

- Comportamento do sandbox do Mercado Pago em Assinaturas e Pix pode limitar os testes.
- Reajuste do `preapproval` após a primeira fatura pode falhar; a conciliação precisa repetir até confirmar.
- `preapproval` órfão no DEV (barbearia-01) continua cobrando até ser cancelado, com autorização.
- Publicação na Play Store pode exigir regras próprias de cobrança; tratar antes do lançamento mobile.
- Arrependimento de 7 dias: confirmar com advogado ou contador.
