# Performance do banco

Este documento registra o inventário de acesso ao banco feito em 2026-11-22: o que foi
otimizado, como foi medido e o que ficou para depois. Serve de ponto de partida para
a próxima rodada, para que ninguém precise refazer o levantamento.

---

## Como medir: N contra 2N

O teste que protege uma listagem ou um relatório contra N+1 **não fixa um número de
consultas**. Ele mede a mesma requisição duas vezes, com N itens e com mais itens, e
exige que as duas contagens sejam iguais. Um número fixo quebra toda vez que alguém
acrescenta uma consulta legítima e constante. A comparação só quebra quando o custo
passa a crescer com os dados, que é o defeito que interessa pegar.

O padrão está em:

- `investimento/tests/test_carteiras.py`: `test_listar_carteiras_nao_multiplica_consultas`;
- `investimento/tests/test_listagens_queries.py`: ativos, ativos por carteira,
  transações, posições e balanceamento;
- `core/tests/test_dashboard_executivo.py`: 1 mês contra 3 meses.

Para escritas, o teste mede o que **não** pode acontecer. Por exemplo,
`investimento/tests/test_historico_incremental.py` exige zero `INSERT`/`UPDATE` na
tabela de snapshots num GET repetido.

---

## O que foi feito

| Ponto | Antes | Depois |
|---|---|---|
| GET do dashboard de investimentos e dashboard executivo (`CarteiraHistoricoService.atualizar`) | regravava todas as linhas dia×carteira a cada chamada | grava só as linhas que mudaram; sem mudança, nenhuma escrita (ver `docs/carteiras.md`) |
| Série diária dos snapshots | lida 2× por request | memorizada por instância |
| Relatório anual (DRE) | montava o dashboard de investimentos inteiro para ler um número | `DashboardInvestimentoService.rentabilidade_total()` |
| `GET investimentos/ativos/` | 4 consultas de cotação + 1 de histórico por ativo | constante (`investimento/querysets.py`) |
| `GET investimentos/transacoes/` e `posicoes/` | ativo e carteira aninhados consultavam por linha (≈8 por item) | constante, por `Prefetch` com querysets anotados |
| `GET investimentos/balanceamento/` | cotação e valor a mercado por posição; 3 consultas na carteira em foco | constante |
| `GET dashboard/executivo/` | ≈8 agregações por mês (96 com 12 meses) | 2 consultas agrupadas por dia e tipo (`core/services/executivo_service.py`) |
| Salvar compra de cartão | 12 consultas (carimbo de config 2×, usuário e cartão carregados só para filtrar, `save()` da fatura disparando outro `post_save`) | 7 |

### Decisões que não são óbvias

- **As anotações só entram na ação `list`.** Ações como `atualizar` buscam o ativo pelo
  `get_queryset`, gravam uma cotação nova e serializam a mesma instância. Com a
  anotação, a resposta mostraria a cotação antiga. Fora das listagens, as properties
  de `Ativo` continuam consultando o banco.
- **`Ativo.cotacao_atual` testa `"cotacao_recente" in self.__dict__`**, e não
  `getattr(..., None)`. Um ativo sem cotação também vem anotado, com `None`, e precisa
  ser distinguido de um ativo que não foi anotado.
- **O aviso de faturas duplicadas no mês continua.** Ele custa uma consulta por compra,
  mas é o que torna uma duplicata visível (ver `docs/fatura-cartao.md`).

---

## O que ficou para depois

Os itens abaixo estão em ordem aproximada de impacto. Os números de linha são de
2026-11-22.

1. **Importação de fatura e conciliação em lote.**
   - `core/views/ferramentas_api.py:128-171` faz, por linha, um `exists()` de
     duplicata e um `Conta.objects.create` que dispara a cascata de signals.
   - `:382-442` faz, por linha, `get` da linha do extrato, `get_or_create` da categoria
     e `save()` completo.
   - Caminho: buscar as duplicatas de uma vez (um set de tuplas), `bulk_create` das
     novas e `atualizar_valor_fatura` uma vez por fatura afetada.
2. **`select_related` nas listas do core.**
   - ContasPagar (`core/views/api.py`, `ContasPagarViewSet`): `categoria`, `evento`,
     mais `qtd_compras_vinculadas` anotado.
   - Receitas: `categoria`, `recorrencia`.
   - Transações: `categoria`, `evento`.
   - Contas: `categoria`, `cartao`, `evento`.
   - `EventoSerializer`: anotar os totais em vez de fazer 4 consultas por evento.
3. **Filtros por mês que não usam índice.** `data_prevista__month=` vira
   `EXTRACT(MONTH ...)`. O extrato mensal (`TransacoesViewSet`) filtra por
   `Coalesce(data_realizacao, data_prevista)__month/__year` e varre todas as contas do
   usuário. Caminho: intervalos `__gte`/`__lt`.
4. **Índices.**
   - `Conta(cartao, eh_fatura_cartao, data_prevista)`, usado em todo save de compra de
     cartão e em toda linha de fatura.
   - `Transacao(usuario, tipo, data)`, usado em sinais, metas e no dashboard executivo.
5. **Restore de backup** (`core/services/import_service.py`): `update_or_create` por
   linha. Caminho: `bulk_create(update_conflicts=True)`, como já faz
   `calculators.gravar_serie_cotacoes`.
6. **Recálculo em cascata no delete.** Excluir um ativo ou o usuário apaga N transações
   e recalcula o preço médio N vezes (`investimento/signals.py`).
7. **Configuração.**
   - `CONN_MAX_AGE=60` e `CONN_HEALTH_CHECKS=True` (hoje abre uma conexão por request).
   - Um logger opcional de `django.db.backends`, ligado por variável de ambiente.
8. **Dashboard principal** (`core/services/dashboard_helper.py`).
   - Receita e despesa são duas agregações sobre o mesmo queryset, em vários lugares.
     Basta um `aggregate` com `filter=Q(...)`.
   - `despesas_por_categoria` faz uma consulta por fatura do mês.
