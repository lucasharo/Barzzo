# Task 14: Resultado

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
