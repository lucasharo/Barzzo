# Task 14: Assinaturas (regras novas e correções)

Estado: PRONTA_PARA_DESENVOLVIMENTO. Plano aprovado pelo PO em 2026-12-01, com as decisões da seção 5 do `PLANO_TECNICO.md`, e Task 14 liberada à frente da 13. Nada implementado.

## Contexto

A cobrança da assinatura ainda não funciona de ponta a ponta. Regras definidas pelo PO em 2026-12-01.

## Regras de negócio

| Tema | Regra |
|---|---|
| Ciclos | Mensal, semestral e anual, à vista, sem parcelamento |
| Preços | Solo 49,90 / 249 / 499; Pro 99,90 / 499 / 999; Growth 189,90 / 949 / 1.899; Rede 349,90 / 1.749 / 3.499 |
| Pagamento | Cartão e Pix pelo Mercado Pago, sem exigir conta do comprador |
| Teste | 30 dias, sem cartão, com os limites do Pro |
| Assinar no teste | Solo ou Pro: o teste continua e o período pago começa depois. Growth ou Rede: cobra na hora, começa na hora e encerra o teste |
| Profissionais | Solo 1; Pro 5; Growth 15 somando matriz e filial; Rede sem limite |
| Filiais | Solo 0; Pro 0; Growth 1; Rede sem limite |
| Upgrade | Preço novo menos o valor não usado, pago na hora, com ciclo novo a partir de hoje. Vale para troca de ciclo |
| Downgrade | Só após o período pago, sem devolução. Exige estar dentro dos limites do plano menor |
| Fim do teste | Sem tolerância |
| Cartão recusado | Até 7 dias de tolerância |
| Bloqueio | Some da busca e não cria agendamentos; vê os dados e pode pagar |
| Alertas | Push e central interna: 7, 3 e 1 dia antes, no dia e na falha de pagamento |

## Fora do escopo

Parcelamento, e-mail, pagamento de serviços, Google Play Billing e publicação em Produção.

## Critérios de aceite

1. Barbearia sem teste, período pago ou tolerância válidos não aparece na busca e não recebe agendamento, inclusive por chamada direta à API.
2. Nenhum acesso pago é liberado sem pagamento aprovado confirmado no Mercado Pago.
3. Cartão e Pix funcionam nos três ciclos, sem conta no Mercado Pago.
4. Evento repetido não duplica período; evento que falhou é reprocessado.
5. Upgrade cobra a diferença correta; se o pagamento falhar, a assinatura anterior permanece intacta.
6. Downgrade é agendado, aplicado no fim do período e recusado acima dos limites.
7. Limites de profissionais e filiais são garantidos no banco, inclusive com criações simultâneas.
8. Cada alerta chega uma única vez por marco, no app e por push.
9. Cada barbearia tem no máximo uma assinatura vigente, e cancelar no Barzzo cancela no Mercado Pago.
10. Interface em pt-BR; lint, typecheck, testes e build aprovados.
