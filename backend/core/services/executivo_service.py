"""Movimento de caixa e de investimentos para o dashboard executivo, em duas consultas.

O dashboard executivo pede, para cada mês da série, liquidez acumulada, receitas e
despesas de caixa, compras, vendas, proventos do mês e proventos acumulados. Feito
com uma agregação por número, eram cerca de oito consultas por mês. Aqui o movimento
é lido uma vez, agrupado por dia e tipo, e cada número sai de somas em memória.

O agrupamento é por **dia**, e não por mês, porque o último ponto da série é "hoje":
a liquidez e os proventos acumulados precisam respeitar a data exata (`<= dt`), como
em `saldo_liquidez_ate`, enquanto os totais do mês cobrem o mês inteiro.
"""

from __future__ import annotations

from bisect import bisect_right
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from itertools import accumulate

from django.db.models import Q, Sum

from core.models import Conta
from investimento.models import Transacao

ZERO = Decimal(0)


@dataclass(frozen=True)
class _SerieDiaria:
    """Valores por dia, com soma acumulada para consulta "até a data"."""

    dias: list[date] = field(default_factory=list)
    acumulado: list[Decimal] = field(default_factory=list)
    por_mes: dict[tuple[int, int], Decimal] = field(default_factory=dict)

    @classmethod
    def de(cls, valores_por_dia: dict[date, Decimal]) -> _SerieDiaria:
        dias = sorted(valores_por_dia)
        por_mes: dict[tuple[int, int], Decimal] = {}
        for dia in dias:
            chave = (dia.year, dia.month)
            por_mes[chave] = por_mes.get(chave, ZERO) + valores_por_dia[dia]
        return cls(
            dias=dias,
            acumulado=list(accumulate((valores_por_dia[d] for d in dias), initial=ZERO))[1:],
            por_mes=por_mes,
        )

    def ate(self, dia: date) -> Decimal:
        """Soma de todos os dias até `dia`, inclusive."""
        posicao = bisect_right(self.dias, dia)
        return self.acumulado[posicao - 1] if posicao else ZERO

    def no_mes(self, dia: date) -> Decimal:
        """Soma do mês civil de `dia`, inteiro."""
        return self.por_mes.get((dia.year, dia.month), ZERO)


@dataclass(frozen=True)
class MovimentoExecutivo:
    """Séries de caixa e de investimentos de um usuário, prontas para consulta por data."""

    receitas: _SerieDiaria
    despesas: _SerieDiaria
    compras: _SerieDiaria
    vendas: _SerieDiaria
    proventos: _SerieDiaria

    @classmethod
    def do_usuario(cls, usuario) -> MovimentoExecutivo:
        """Lê o movimento do usuário em duas consultas agrupadas."""
        caixa: dict[str, dict[date, Decimal]] = {Conta.TIPO_RECEITA: {}, Conta.TIPO_DESPESA: {}}
        # Mesmo recorte de `saldo_liquidez_ate`: compra de cartão só entra pela fatura
        linhas_caixa = (
            Conta.objects.filter(usuario=usuario, transacao_realizada=True, data_realizacao__isnull=False)
            .filter(Q(cartao__isnull=True) | Q(eh_fatura_cartao=True))
            .values("data_realizacao", "tipo")
            .annotate(total=Sum("valor"))
            .order_by()
        )
        for linha in linhas_caixa:
            if linha["tipo"] in caixa:
                caixa[linha["tipo"]][linha["data_realizacao"]] = linha["total"] or ZERO

        tipos_inv = (Transacao.TIPO_COMPRA, Transacao.TIPO_VENDA, Transacao.TIPO_DIVIDENDO)
        investimentos: dict[str, dict[date, Decimal]] = {tipo: {} for tipo in tipos_inv}
        linhas_inv = (
            Transacao.objects.filter(usuario=usuario, tipo__in=tipos_inv)
            .values("data", "tipo")
            .annotate(total=Sum("valor_total"))
            .order_by()
        )
        for linha in linhas_inv:
            investimentos[linha["tipo"]][linha["data"]] = linha["total"] or ZERO

        return cls(
            receitas=_SerieDiaria.de(caixa[Conta.TIPO_RECEITA]),
            despesas=_SerieDiaria.de(caixa[Conta.TIPO_DESPESA]),
            compras=_SerieDiaria.de(investimentos[Transacao.TIPO_COMPRA]),
            vendas=_SerieDiaria.de(investimentos[Transacao.TIPO_VENDA]),
            proventos=_SerieDiaria.de(investimentos[Transacao.TIPO_DIVIDENDO]),
        )

    def liquidez_ate(self, dia: date) -> float:
        """Caixa realizado acumulado até `dia` — o mesmo número de `saldo_liquidez_ate`."""
        return round(float(self.receitas.ate(dia) - self.despesas.ate(dia)), 2)
