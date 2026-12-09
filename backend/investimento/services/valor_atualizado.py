"""Valor atualizado de renda fixa, informado pelo usuário.

CDB, LCI e Tesouro não têm cotação em bolsa nem cota na CVM: nenhuma das fontes de
`atualizar_cotacoes` os alcança, e sem cotação o painel os mostra pelo custo — o
rendimento acumulado nunca aparecia no patrimônio nem no ganho de capital.

O usuário informa o valor da **posição inteira** numa data, o mesmo número que a
corretora e a B3 mostram, e ele vira uma `Cotacao` por título. Guardar como cotação, e
não como um valor à parte, é o que faz painel, histórico, telão e relatórios passarem a
enxergá-lo sem nenhuma mudança neles (ver docs/cotacoes-e-preco-medio.md).
"""

import re
from datetime import date
from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

from investimento.models import Ativo, Cotacao, Transacao
from investimento.sinais import TipoFiscal

# Ticker de bolsa (JURO11, PETR4, GMAT3F): esse tem cotação de mercado, e o valor
# informado seria sobrescrito pela próxima atualização
TICKER_NEGOCIADO = re.compile(r"^[A-Z]{4}\d{1,2}F?$")

CASAS_COTACAO = Decimal("0.00000001")
# `Cotacao.valor` é numeric(19, 8): sobram 11 dígitos inteiros
LIMITE_COTACAO = Decimal(10) ** 11


class ValorAtualizadoInvalido(ValueError):
    """O valor informado não pode virar cotação; a mensagem vai para o usuário."""


def aceita_valor_manual(ativo: Ativo) -> bool:
    """Diz se o ativo depende do usuário para ter valor a mercado.

    Returns:
        bool: True para renda fixa sem ticker de bolsa e sem CNPJ de fundo.
    """
    if ativo.tipo_fiscal != TipoFiscal.RENDA_FIXA or ativo.cnpj:
        return False
    return not TICKER_NEGOCIADO.match((ativo.ticker or "").strip().upper())


def quantidade_em(ativo: Ativo, data: date) -> Decimal:
    """Quantidade consolidada do ativo ao fim de `data`.

    Transferências ficam de fora: as duas pernas se anulam no consolidado.
    """
    totais = Transacao.objects.filter(ativo=ativo, data__lte=data).aggregate(
        compras=Sum("quantidade", filter=Q(tipo=Transacao.TIPO_COMPRA)),
        vendas=Sum("quantidade", filter=Q(tipo=Transacao.TIPO_VENDA)),
    )
    return (totais["compras"] or Decimal(0)) - (totais["vendas"] or Decimal(0))


def registrar_valor_atualizado(ativo: Ativo, valor_total: Decimal, data: date | None = None) -> Cotacao:
    """Grava o valor da posição em `data` como a cotação por título daquele dia.

    O preço por título é o valor dividido pela quantidade **daquela data**, e não pela
    de hoje: um valor de semanas atrás, antes de um aporte, dividido pela posição atual
    sairia menor do que foi.

    Args:
        ativo: Ativo de renda fixa do usuário.
        valor_total: Valor atualizado da posição inteira, em reais.
        data: Data de referência do valor. Padrão: hoje.

    Returns:
        Cotacao: A cotação criada ou substituída naquela data.

    Raises:
        ValorAtualizadoInvalido: Ativo com cotação de mercado, valor não positivo,
            data futura ou sem posição na data.
    """
    data = data or timezone.localdate()
    if not aceita_valor_manual(ativo):
        raise ValorAtualizadoInvalido(
            f"{ativo.ticker} tem cotação de mercado; o valor dele vem da atualização de cotações."
        )
    if valor_total <= 0:
        raise ValorAtualizadoInvalido("Informe um valor maior que zero.")
    if data > timezone.localdate():
        raise ValorAtualizadoInvalido("A data do valor não pode estar no futuro.")

    quantidade = quantidade_em(ativo, data)
    if quantidade <= 0:
        raise ValorAtualizadoInvalido(f"Não havia posição de {ativo.ticker} em {data:%d/%m/%Y}.")

    preco_por_titulo = (valor_total / quantidade).quantize(CASAS_COTACAO)
    if preco_por_titulo >= LIMITE_COTACAO:
        raise ValorAtualizadoInvalido("O valor por título ficou grande demais; confira o valor informado.")

    cotacao, _ = Cotacao.objects.update_or_create(
        ativo=ativo, data=data, defaults={"valor": preco_por_titulo}
    )
    return cotacao
