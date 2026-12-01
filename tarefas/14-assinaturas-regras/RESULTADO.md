# Task 14: Resultado

## Reativação e desistência (2026-12-01, aprovado pelo PO)

- Migration `20261202100000_reativacao_desistencia.sql`: cobrança agendada começa no fim do período pago; tolerância de 7 dias para cobrança agendada; `registrar_desistencia_assinatura` (só backend).
- Edge Function: ação `desistir` cancela a renovação no Mercado Pago, devolve cada pagamento aprovado (`POST /v1/payments/{id}/refunds`) e só então registra no banco. Se a devolução falhar, nada muda no banco e pode-se repetir.
- `api/desistir-assinatura.js`: prazo de 7 dias a partir da contratação (`criado_em`).
- `api/reativar-assinatura.js`: renovação nova com `start_date` no fim do período atual, cartão digitado; nada cobrado agora.
- Tela: "Desistir e receber de volta" (dentro do prazo) e "Reativar renovação" (renovação cancelada, período ainda ativo).
- Ensaio no DEV em transação revertida: reativação, tolerância, pagamento que começa no fim do período anterior e desistência: OK.
- Não testado no Mercado Pago: devolução real, `start_date` futuro na renovação e o valor mínimo de validação. Testes automatizados: 355 aprovados, typecheck, lint e build aprovados.
- Ainda não publicado. Antes de publicar: aplicar a migration, publicar a Edge Function e publicar o app.

## Cartão: decisão de 2026-12-01 (aprovada pelo PO)

- Contratação, upgrade e troca de plano usam sempre cartão digitado (token de uso único, com CVV).
- Cartão salvo removido: o Mercado Pago não aceita cartão salvo para criar assinatura nesse fluxo (CC_VAL_433 nos testes; a documentação só descreve token gerado no formulário).
- Tela mostra só o cartão da renovação (bandeira e últimos dígitos).
- Novo botão **Trocar cartão** da renovação: `PUT /preapproval/{id}` com `card_token_id`, sem cobrança (`api/trocar-cartao-renovacao.js`).
- Removidas: `listar-cartoes`, `salvar-cartao`, `remover-cartao`, `tornar-cartao-principal` e o componente de cartão salvo.
- Helper `api/_cartao-assinatura.js` descobre o cartão associado com novas consultas (o Mercado Pago associa de forma assíncrona).
- Testes: 355 aprovados, typecheck, lint e build aprovados. Ainda não publicado.

## Etapa 2 (cartão), 2026-12-01

Implementada e **publicada no DEV** com autorização do PO (migration `20261201160000`, função `mercadopago-webhook` e app pela `release/init`).

### Conferência no DEV
- Função: GET 200; ação sem autorização e rotina com segredo errado 401; chave de serviço aceita.
- Rotina disparada pelo banco: resposta 200, `{"conferidas":0,"falhas":0}`. `pg_cron` ativo e Vault com URL e segredo.
- Nenhuma cobrança feita no Mercado Pago.

### Entregue
- Migration `20261201160000_assinatura_cartao_transicoes.sql`: RPCs de pagamento aprovado, recusado, estorno e recorrência (só backend); uma assinatura em andamento por barbearia; status por pagamento; eventos do webhook com `recebido`, `processado` e `erro`. A RPC antiga deixa de ativar sem pagamento.
- `supabase/functions/_shared`: conciliação e webhook na Edge Function `mercadopago-webhook`, única porta de transição. A rota de webhook da Vercel só repassa; o backend da Vercel chama a função com a chave de serviço.
- `api/assinar-com-cartao.js`: ciclo anual, `simular`, agendamento no teste com `start_date`, upgrade com crédito pelas datas reais, recusa de redução, limite de profissionais no teste, sem liberar acesso.
- Rotina horária por `pg_cron` (substitui o cron da Vercel); cancelamento e exclusão de cartão encerram toda assinatura em aberto.
- Notificações passam a ser informadas ao Mercado Pago no endereço da função.

### Decisão do PO (2026-12-01)
Webhook pelo Supabase, mantendo a configuração atual do Mercado Pago, sem mudança no painel. Hoje não há `MERCADO_PAGO_WEBHOOK_SECRET` (nem no Supabase nem na Vercel): a assinatura da notificação só é conferida se o segredo existir. Substitui o item "segredo obrigatório" do plano.

### Verificação
- RPCs e rotina ensaiadas no DEV em transação revertida; nada ficou gravado.
- 356 testes, typecheck, lint e build aprovados. A função não foi executada em Deno (não instalado localmente).
- Token do Mercado Pago e chave de serviço da função conferidos como iguais aos do ambiente local, sem exibir valores.

### Não provado
- Sandbox do Mercado Pago: `start_date` futuro, reajuste após a primeira fatura, frequência de 12 meses e valor mínimo (adotado R$ 1,00).
- Telas: sem alteração visual; anual, estado pendente e Pro no teste ficam para a Etapa 5.

### Ordem de publicação
1. Aplicar a migration.
2. Publicar a função: `supabase functions deploy mercadopago-webhook --no-verify-jwt`.
3. Cadastrar `BARZZO_CONCILIACAO_URL` no Vault.
4. Commit e publicação pela `release/init`.

### Observação
Ao trocar um pedido agendado, o anterior é cancelado antes de o novo ser autorizado; se o novo falhar, é preciso assinar de novo.

## Etapa 1 (base), 2026-12-01

Implementada e **aplicada no Supabase DEV** com autorização do PO. Commit e publicação do app em DEV (`release/init`) autorizados pelo PO em 2026-12-01. APK Android não gerado nesta etapa.

### Aplicação no DEV
- Migrations `20261201120000` e `20261201120100` (a limpeza, antes em `etapa-1-limpeza-assinaturas.sql`) aplicadas por `supabase db push`.
- `bandoleiros`: `vencida`, sem operar. Demais unidades operando.
- `barbearia-01`: 1 assinatura `ativa` (semestral, R$ 800, até 2027-03-27); 13 canceladas pela limpeza e 2 mensais já encerradas marcadas como `vencida`. Nenhuma linha apagada.
- Preços anuais gravados, índice único e rotina `pg_cron` ativos. Busca anônima não retorna `bandoleiros`; `situacao_assinatura` recusa anônimo (401).
- Até publicar o app, o Admin publicado não consegue **reativar** uma barbearia suspensa (usa atualização direta, que a proteção ignora).

As seções "Pendente de autorização" 1 e 2 abaixo estão concluídas.

### Entregue
- Migration `20261201120000_assinatura_base_acesso.sql`: `planos.preco_anual`; ciclo `anual`; status `agendada`; `carencia_ate`; funções `calcular_situacao_assinatura`, `barbearia_pode_operar`, `situacao_assinatura`, sincronização e `pg_cron` a cada 15 minutos; suspensão exclusiva do Admin; bloqueio de novos agendamentos, busca e horários.
- RPC de pagamento: ciclo anual, uma assinatura ativa por vez, status da barbearia derivado, evento sem pagamento não cria nem reativa período.
- Métricas do Admin contam `ativo` e rateiam o anual.
- Admin suspende e reativa por `definir_suspensao_barbearia`; Cliente, Parceiro e Landing tratam o bloqueio.
- Tipos, MRR e validação de plano com o ciclo anual.

### Verificação
- Ensaio da migration no DEV dentro de transação revertida, com asserções de vencimento, busca, bloqueio de agendamento, suspensão, filial, tolerância, evento sem pagamento, ciclo anual e permissões: aprovado. Conferido depois que nada ficou gravado.
- 347 testes, typecheck, lint e build aprovados.
- Sem validação visual no navegador ou no Android.

### Pendente de autorização
1. Aplicar a migration no DEV. Efeito imediato: `bandoleiros` (teste vencido em 2026-11-22) fica bloqueada.
2. Executar `etapa-1-limpeza-assinaturas.sql`: `barbearia-01` tem 16 assinaturas `ativa`; 15 passam a `cancelada`.
3. Commit e publicação em DEV. A migration vem antes do app, porque o Admin passa a usar a RPC nova.

### Limites conhecidos (Etapa 2)
- Assinatura ainda é ativada antes do pagamento aprovado quando o evento não traz fatura.
- Contestação grava `inadimplente`, e a sincronização devolve `ativo` se o período seguir válido: tratar estorno e contestação no webhook.
- Cancelamento de assinatura antiga ainda desliga `recorrencia_ativa`, o que retira a tolerância da nova.
- A contratação anual ainda não existe na API nem na tela.
- `preapproval` autorizado sem vínculo local (`barbearia-01`) segue ativo no Mercado Pago.
