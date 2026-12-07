# Contas a pagar, receitas e recorrência

Referência para quem for mexer em lançamento financeiro, liquidação ou regra de
recorrência. Para o caso específico de cartão, ver
[fatura-cartao.md](fatura-cartao.md).

---

## Um modelo só: `Conta`

Receita, despesa e fatura de cartão são a mesma tabela, separadas por `tipo` (`R`, `D`,
`I`) e por flags. As telas de Contas a Pagar, Receitas, Kanban, Calendário, Extrato e
Horizonte de Saldos são todas recortes de `Conta`.

O nome engana: **`Conta` é um lançamento, não uma conta bancária**. Conta bancária não
existe como domínio — `ContasBancariasViewSet` é um alias que faz CRUD de
`CartaoCredito`, e o saldo é derivado dos lançamentos, não guardado.

Um modelo só evita a duplicação que apareceria em três: a mesma lógica de liquidação, de
recorrência e de projeção valeria para receita e para despesa, e divergiria com o tempo.

---

## Previsto e realizado são campos diferentes

| Campo | O que significa |
|---|---|
| `data_prevista` | Quando **deveria** entrar ou sair. Sempre preenchido |
| `transacao_realizada` | Se já entrou ou saiu |
| `data_realizacao` | Quando de fato aconteceu. Só existe se realizada |

Os três estão indexados, porque toda consulta de saldo, projeção e calendário passa por
eles.

A distinção é o que permite projetar. Um lançamento previsto para daqui a dois meses é
compromisso conhecido; o mesmo lançamento liquidado é dinheiro que já se moveu. O
Horizonte de Saldos trata os dois de modo oposto: o realizado entra na âncora do saldo, o
previsto entra no fluxo futuro.

**Pendência vencida é o terceiro caso.** Um lançamento com `data_prevista` no passado e
nunca liquidado é dinheiro que ainda vai sair; ele entra no **primeiro dia** da projeção,
não distribuído adiante — espalhá-lo esconderia que já venceu.

O status que a interface mostra — Atrasado, Pendente, Vence Hoje, Pago — é derivado desses
três campos, e não persistido. Não há coluna de estado a manter em sincronia.

---

## A recorrência tem um motor só

`LancamentoRecorrente` cobre **receita e despesa**, com um campo `tipo`. Antes ele se
chamava `ReceitaRecorrente` e só cobria entradas — e enquanto foi assim, qualquer projeção
de longo prazo era sistematicamente otimista: salário fixo era materializado doze meses à
frente, aluguel e assinaturas só existiam nos meses lançados à mão. Com salário de 8 mil e
aluguel de 3 mil, a curva subia 8 mil por mês em vez de 5 mil.

Generalizar a regra existente, em vez de criar um `DespesaRecorrente` paralelo, manteve
**um único motor de geração** — e um único lugar para corrigir cada defeito de geração de
ocorrência.

> A renomeação quebrou o formato de backup da época (`.fcbk`), resolvida com mapas de
> compatibilidade: `ReceitaRecorrente` → `LancamentoRecorrente` e
> `Conta.receita_recorrente` → `Conta.recorrencia`. Os mapas saíram com o `.fcbk`; ver
> [backup.md](backup.md) antes de renomear de novo.

Frequências: mensal, quinzenal, semanal e anual. `data_fim` é opcional — sem ela a regra
não tem prazo.

---

## As ocorrências são materializadas, não calculadas

`gerar_ocorrencias` cria `Conta` de verdade para cada repetição. Não há "lançamento
virtual" que exista só na projeção.

Isso é o que permite tratar cada ocorrência como um lançamento normal: liquidar uma sem
liquidar as outras, mudar o valor de um mês só, apagar a de dezembro. Uma série calculada
na hora não teria onde guardar essas exceções.

O preço é que a projeção só enxerga o que já foi materializado — por isso
`horizonte_saldos` chama `garantir_horizonte` antes de ler.

**A geração é idempotente e barata em repetição.** Ela parte da última ocorrência
existente (`Max("data_prevista")`) e usa `get_or_create`, então uma janela já coberta custa
um agregado por regra e nenhuma escrita.

---

## Editar a regra não reescreve o passado

`propagar_edicao` atualiza a regra e propaga **apenas** para ocorrências que sejam ao mesmo
tempo:

- `transacao_realizada=False` — e
- `data_prevista >= hoje`

Mudar o valor do aluguel a partir de agora não pode reescrever o que já foi pago: os meses
passados registram o que de fato saiu, e alterá-los faria o saldo histórico deixar de bater
com o extrato do banco.

`pausar_regra` interrompe a geração sem apagar as ocorrências já criadas.

---

## Liquidar tem endpoint próprio

`/api/planejamento/lancamentos/<id>/liquidar/` existe separado da ação `pagar` do
`ContasPagarViewSet` porque aquela tela lista só despesas. Calendário e Extrato mostram os
dois tipos, e precisam de um caminho que sirva a ambos.

É também por isso que o rótulo do botão muda com o tipo: **"Marcar como pago"** para
despesa, **"Marcar como recebido"** para receita. Um verbo único não descreveria os dois
casos.

Desfazer a liquidação existe (`desfazerLiquidacao`) e tem um efeito colateral que a
interface precisa explicar: o Extrato lista receitas e **apenas despesas já pagas**, então
desfazer uma despesa faz a linha sair da tela. Sem dizer isso, o usuário vê o registro
sumir e conclui que apagou algo.

### Receita lançada já recebida

Receita nasce **Prevista**. Há dois caminhos para recebê-la: o botão "Marcar como
recebido" (na tela Receitas, no Extrato e no Calendário) ou a caixa **"Já recebida"** do
formulário de Nova Receita, que envia `realizada: true` no `POST /api/financeiro/receitas/`.

A caixa tem três travas, repetidas no frontend ([lib/receitas.js](../frontend/src/lib/receitas.js))
e no backend (`_aplicar_recebimento_na_criacao` em [views/api.py](../backend/core/views/api.py)):

- **Só receita única.** A recorrente gera ocorrências futuras, e cada uma é recebida no seu mês.
- **Só na criação.** Na edição o recebimento é pelo botão, que também sabe desfazer.
- **Data de hoje ou passada.** A data informada vira a `data_realizacao`. Receita futura
  marcada como recebida põe no saldo dinheiro que não entrou; foi o erro do importador
  antigo que deixou receitas de set–dez/26 como recebidas.

O backend descarta `transacao_realizada` e `data_realizacao` crus no `POST` e também no
`PUT`/`PATCH` da receita (`_descartar_campos_de_recebimento`): o estado só muda pela caixa
na criação ou por liquidar/desfazer, para nenhum cliente contornar a trava de data. Na
edição, `realizada` é ignorado.

---

## Copiar mês

`POST /api/financeiro/contas-pagar/copiar/` ([copia_contas_service.py](../backend/core/services/copia_contas_service.py),
tela `/contas-pagar/copiar`) repete as despesas avulsas de um mês nos meses seguintes. É
o caminho para contas fixas cujo valor muda e que o usuário não quer amarrar a uma regra
de recorrência.

```json
{
  "origem": "2026-11",
  "mes_final": "2027-02",
  "excluir": [40, 41],
  "itens": [{
    "conta_id": 12,
    "modo_valor": "origem | media2 | media3 | manual",
    "valor_manual": "135.90",
    "fontes_media": [8, 10],
    "substituicoes": {"2026-12": 31},
    "recriar": ["2026-12"]
  }]
}
```

Resposta `201 {"criadas", "substituidas", "excluidas"}`, ou `400 {"erros": [...]}`, que
lista um erro por problema encontrado.

**O que pode ser origem.** Pode ser origem uma despesa do mês sem cartão (nem compra,
nem fatura), sem evento e sem recorrência:
- A fatura varia a cada mês e é lançada quando fecha.
- Despesa de evento é pontual e fica fora do orçamento.
- Ocorrência de recorrência já é projetada pela própria regra, e copiá-la duplicaria os
  meses futuros.

**Valor.** O valor das cópias pode vir de três lugares:
- **Origem:** o valor do mês de origem.
- **Manual:** um valor digitado.
- **Média:** a média da origem com os lançamentos que o usuário aponta nos meses
  anteriores. São até um mês anterior em `media2` e até dois em `media3`, no máximo um
  lançamento por mês. A média usa só os meses apontados e arredonda meio centavo para
  cima.

Não há reconhecimento automático de "mesma conta" entre meses. Ele exigiria comparar
descrição e categoria, e erraria em silêncio quando o usuário renomeia uma conta. Por
isso a escolha é sempre explícita. Pelo mesmo motivo, isso não contraria a regra "gasto
variável futuro não é estimado" (seção seguinte): quem decide copiar e com qual média é
o usuário, e o resultado é um lançamento que ele assumiu.

**Substituir.** Em cada mês de destino, o usuário pode apontar uma conta já lançada.
Nesse caso, só o `valor` dela muda: o vencimento, a descrição e o id ficam como estão.
O alvo precisa:
- estar naquele mês;
- não estar pago;
- não ser de cartão nem de evento.

Cada conta pode ser escolhida uma vez só. Ocorrência de recorrência pode ser alvo, e
muda só aquela ocorrência. Se a regra for editada depois, `propagar_edicao` pode
sobrescrever esse valor; a tela avisa.

**Excluir e recriar.** Os meses listados em `recriar` mudam o que acontece com a conta
escolhida: em vez de ter o valor atualizado, ela é **excluída**, e uma cópia nova é
criada no lugar, com a data, a descrição e a categoria da origem. Ocorrência de
recorrência não pode ser recriada, só ter o valor atualizado. Excluí-la deixaria a
regra incoerente, e `estender_horizonte_se_necessario` poderia gerá-la de novo. Para
tirar a conta, pausa-se ou encerra-se a regra.

**Excluir contas já lançadas.** Com muitas contas, ligar uma a uma em `substituicoes` é
trabalhoso. Por isso o payload aceita, no topo, `excluir: [id]`, uma lista de contas
dos meses de destino a apagar antes de criar as cópias. A tela mostra essas contas
como checkboxes por mês, todos desmarcados por padrão, com "excluir todas deste mês" e
"excluir todas". Uma conta pode ser excluída se:
- está pendente;
- não é de cartão, de evento nem de recorrência (pelo motivo acima);
- está num dos meses de destino;
- não está escolhida em `substituicoes` (substituir e excluir ao mesmo tempo é
  contraditório).

Contas pagas nunca aparecem. Tudo entra na mesma transação e na mesma trava das
substituições.

**Criar.** A conta nova sai com a descrição e a categoria da origem, pendente, no mesmo
dia do mês. O dia 31 vira o último dia dos meses curtos (`add_months`). Não há vínculo
com a origem.

**Tudo ou nada.** Validação e gravação rodam na mesma transação, com os alvos travados
por `select_for_update`. Uma conta paga entre a prévia e a confirmação derruba a cópia
inteira, em vez de gravar metade. O mês final vai até 12 meses depois da origem, o mesmo
horizonte da recorrência.

---

## O que ficou de fora, e por quê

**Orçamento não existe.** Não há modelo, endpoint nem tela. O sistema registra o que
aconteceu e projeta o que está lançado; ele não sabe quanto você *pretendia* gastar com
alimentação, e portanto não avisa que passou. Um card de orçamento com número inventado
chegou a existir no frontend e foi removido — mostrar um limite fabricado como se o usuário
o tivesse definido é pior que não ter o recurso.

**Dívida com juros não é projetada.** Um financiamento aparece só pelas parcelas lançadas
como `Conta`. Não há saldo devedor que evolua, nem amortização.

**Gasto variável futuro não é estimado.** A projeção não extrapola média de gastos passados.
É deliberado: a extrapolação teria a mesma aparência de um compromisso real, e o usuário não
teria como distinguir o que assumiu do que o sistema supôs. O caminho para cobrir gasto
variável é cadastrá-lo como despesa fixa quando ele de fato for recorrente.

**Não há limite por categoria.** Mesma razão do orçamento: exigiria um domínio próprio, com
modelo, CRUD e tela.
