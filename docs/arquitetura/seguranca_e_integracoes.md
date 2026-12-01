# Segurança e integrações

## RLS
Obrigatório em tabelas expostas. Políticas devem checar propriedade/vínculo, não apenas authenticated. Testar tenant A contra B em toda entidade privada.

## Autorização
Não usar metadata editável pelo usuário para permissão. Papéis vêm de registros controlados.

## Storage
Supabase Storage. Políticas por usuário/tenant. Imagens: validar, orientar, redimensionar, comprimir e só então enviar. Substituição deve evitar referência quebrada.

## Chaves
Frontend: somente públicas/publishable.
Backend: segredos apenas no ambiente seguro.
Nunca versionar .env.local.

## Supabase
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_CHAVE_PUBLICA
SUPABASE_CHAVE_SECRETA

## Firebase FCM
NEXT_PUBLIC_FIREBASE_API_KEY
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
NEXT_PUBLIC_FIREBASE_PROJECT_ID
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
NEXT_PUBLIC_FIREBASE_APP_ID
NEXT_PUBLIC_FIREBASE_VAPID_KEY
FIREBASE_PROJECT_ID
FIREBASE_CLIENT_EMAIL
FIREBASE_PRIVATE_KEY

Firebase Storage não será usado.

## Mercado Pago

Mercado Pago faz parte do MVP **somente para cobrança da assinatura da barbearia**.

Credenciais previstas:
- VITE_MERCADO_PAGO_PUBLIC_KEY (Parceiro Vite)
- MERCADO_PAGO_ACCESS_TOKEN
- MERCADO_PAGO_CLIENT_ID
- MERCADO_PAGO_CLIENT_SECRET

Regras de Segurança e Tokenização:
- **Tokenização Segura no Frontend:** Número, validade e CVV são coletados nos campos seguros em iframe do SDK Mercado Pago.js CardForm. O Barzzo recebe apenas o token efêmero.
- **Isolamento de Dados Sensíveis:** O backend do Barzzo e o banco de dados PostgreSQL **nunca** recebem, processam ou armazenam números completos de cartão ou códigos de segurança.
- **Renovação nativa:** O backend cria a assinatura em `POST /preapproval`, com `card_token_id`, `status: authorized` e recorrência derivada do plano no banco. O Mercado Pago controla agenda, tentativas e cobranças automáticas. O Barzzo não faz renovações pelo cron nem cobra assinaturas em `/v1/payments`.
- **Primeira cobrança de cartão novo:** O mesmo token efêmero gerado pelo CardForm é enviado diretamente a `POST /preapproval`, que cria a assinatura e associa o cartão. Não se salva o cartão antes da cobrança, pois os tokens de cartão são de uso único. Assim, o titular informa o CVV uma única vez.
- **Primeira cobrança de cartão salvo:** O Parceiro coleta o CVV em campo seguro do Mercado Pago (`fields.createCardToken({ cardId })`) e envia o token efêmero com o ID do cartão selecionado. O backend confirma que o cartão pertence ao cofre da barbearia e usa esse token validado em `POST /preapproval`; não gera o token de primeira cobrança sem CVV no servidor.
- **Cartão principal:** O backend gera um token de uso único a partir do `card_id` do cofre do cliente e atualiza a assinatura por `PUT /preapproval/{id}` com `card_token_id`. O identificador do cartão salvo nunca é enviado como token de pagamento.
- **Continuidade da assinatura:** A tabela `public.assinaturas` mantém o ID da assinatura Mercado Pago e as referências da cadeia quando aplicáveis. O webhook `subscription_authorized_payment` consulta `/authorized_payments/{id}`; apenas faturas aprovadas estendem o período local. O evento de autorização da assinatura sincroniza o vínculo e os eventos repetidos são idempotentes.
- **Credenciais de teste:** Para cobranças de teste, use as credenciais da aba de teste e cartões oficiais. O e-mail do comprador precisa pertencer a um usuário de teste válido; em ambientes não produtivos, usa-se o e-mail do formulário seguro ou do cofre do Mercado Pago. Em Produção, usa-se o e-mail da barbearia. A configuração Vercel de DEV deve permanecer separada da Produção; o prefixo da chave não determina o ambiente.
- **Armazenamento de Cartões Salvos:** Os dados do cartão ficam no cofre de clientes do Mercado Pago. `public.barbearias` guarda somente o ID do cliente, o ID do cartão principal, os quatro últimos dígitos, a bandeira e o estado da recorrência.
- **Controle de Acesso (RLS):** Cartões salvos são protegidos por RLS para acesso exclusivo do dono/gerente da barbearia proprietária.
- **Processamento de Assinaturas:** Credenciais privadas do Mercado Pago permanecem unicamente nas funções/backend e nunca são expostas aos clientes ou parceiros.
- **Webhooks Idempotentes e Assíncronos:**
  - **Endpoint:** `/api/webhooks/mercadopago` (Serverless Function em `apps/parceiro/api/webhooks/mercadopago.js`).
  - **Finalidade:** Receber confirmações de vínculo, cobranças recorrentes e cancelamentos/pausas de assinatura.
  - **Eventos Monitorados:** `subscription_preapproval` e `subscription_authorized_payment`. O tópico `payment` é usado para eventos financeiros legados e não ativa em duplicidade cobranças vinculadas a uma assinatura nativa.
  - **Garantia de Idempotência:** Cada evento recebido é verificado e registrado em `public.eventos_webhook_mercadopago` por seu identificador único (`evento_id`). O ID de cada pagamento recorrente também é único em `public.assinaturas_pagamentos`, impedindo que eventos repetidos estendam o acesso duas vezes.
  - **Validação de Autenticidade:** O endpoint consulta a API oficial do Mercado Pago usando o `MERCADO_PAGO_ACCESS_TOKEN` para checar o status legítimo do pagamento antes de alterar qualquer estado no sistema.
  - **Ativação Segura:** Dispara a RPC atômica `processar_confirmacao_pagamento_assinatura` atualizando `assinaturas` e `barbearias` sem risco de duplicidade de faturamento.
  - **Configuração de Produção:** Cadastrar a URL `https://<dominio-parceiro>/api/webhooks/mercadopago` no Painel de Desenvolvedores do Mercado Pago selecionando os tópicos de Pagamentos e Assinaturas.

Regras de Negócio de Assinaturas:
- **Bloqueio de Regressão de Plano (Downgrade):** É terminantemente proibido o downgrade de plano durante a vigência de um ciclo ativo já faturado. Caso o parceiro deseje alterar para um plano menor ou cancelar, a mudança só se efetiva após o término do período pago. Upgrades têm cobrança imediata e aplicação instantânea.
- **Desconto em Ciclo/Plano Maior:** Ciclos maiores (semestral e anual) contemplam descontos percentuais automáticos sobre a mensalidade equivalente, além de bônus de trial estendido (+30 dias no plano semestral), incentivando a retenção e diminuindo atrito financeiro.
- Cobranças de cortes, serviços e produtos de clientes **não** passam pelo Barzzo no MVP;
- Manter o domínio de assinatura completamente separado de qualquer pagamento de atendimento operacional.

## Auditoria
Ações administrativas e sensíveis devem ser registradas em logs_auditoria.
