"""Querysets prontos para serializar ativos e carteiras sem uma consulta por linha.

`AtivoSerializer` e `CarteiraSerializer` leem campos que, no modelo, são properties ou
method fields com consulta própria (cotação mais recente, últimas cotações, custo e
contagem de posições). Numa listagem, isso multiplicava as consultas pelo número de
linhas — e transações e posições aninham os dois serializers. Estes helpers anotam e
pré-carregam esses valores; o modelo e o serializer leem a anotação quando ela existe
e só consultam por conta própria fora das listagens.
"""

from decimal import Decimal

from django.db.models import (
    Count,
    DecimalField,
    Exists,
    ExpressionWrapper,
    F,
    OuterRef,
    Prefetch,
    Q,
    QuerySet,
    Subquery,
    Sum,
)
from django.db.models.functions import Coalesce

from investimento.models import Ativo, Carteira, Cotacao, Transacao

# Dois meses de pregão; mesmo corte de `AtivoSerializer.LIMITE_HISTORICO_COTACOES`
LIMITE_HISTORICO_COTACOES = 45


def ultima_cotacao(ref: str = "pk") -> QuerySet:
    """Cotações do ativo referenciado, da mais recente para a mais antiga (para Subquery)."""
    return Cotacao.objects.filter(ativo_id=OuterRef(ref)).order_by("-data", "-criada_em")


def ativos_com_cotacao(queryset: QuerySet) -> QuerySet:
    """Anota `cotacao_recente`, lida por `Ativo.cotacao_atual` e derivados, e a classe do ativo."""
    return queryset.select_related("subcategoria__categoria__classe").annotate(
        cotacao_recente=Subquery(ultima_cotacao().values("valor")[:1])
    )


def ativos_para_serializar(queryset: QuerySet) -> QuerySet:
    """Anota `cotacao_recente` e pré-carrega as últimas cotações e os relacionamentos.

    O prefetch fatiado (`[:45]` por ativo) vira uma única consulta com window function.

    Args:
        queryset: Ativos já filtrados por usuário.

    Returns:
        QuerySet: O mesmo recorte, com tudo o que `AtivoSerializer` lê.
    """
    return (
        ativos_com_cotacao(queryset)
        .select_related("detalhe_renda_fixa")
        .prefetch_related(
            Prefetch(
                "cotacoes",
                queryset=Cotacao.objects.order_by("-data")[:LIMITE_HISTORICO_COTACOES],
                to_attr="cotacoes_recentes",
            )
        )
    )


def carteiras_anotadas(queryset: QuerySet) -> QuerySet:
    """Anota custo, contagem de posições abertas e existência de ordens por carteira.

    Args:
        queryset: Carteiras já filtradas por usuário.

    Returns:
        QuerySet: Carteiras com `valor_investido`, `ativos_com_posicao` e `tem_transacoes`.
    """
    custo = ExpressionWrapper(
        F("posicoes__quantidade") * F("posicoes__preco_medio"),
        output_field=DecimalField(max_digits=19, decimal_places=4),
    )
    return queryset.annotate(
        valor_investido=Coalesce(Sum(custo), Decimal(0)),
        ativos_com_posicao=Count("posicoes", filter=Q(posicoes__quantidade__gt=0), distinct=True),
        tem_transacoes=Exists(Transacao.objects.filter(carteira=OuterRef("pk"))),
    )


def prefetch_ativo_e_carteira(user) -> tuple[Prefetch, Prefetch]:
    """Prefetches de `ativo` e `carteira` para transações e posições.

    `select_related` traria as linhas, mas não as anotações — e sem elas o ativo e a
    carteira aninhados voltam a consultar por item.
    """
    return (
        Prefetch("ativo", queryset=ativos_para_serializar(Ativo.objects.filter(usuario=user))),
        Prefetch("carteira", queryset=carteiras_anotadas(Carteira.objects.filter(usuario=user))),
    )
