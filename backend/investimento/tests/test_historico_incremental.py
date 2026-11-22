"""Testes da gravação incremental dos snapshots de carteira.

`CarteiraHistoricoService.atualizar()` roda em todo GET do dashboard de investimentos
(e o telão faz esse GET em ciclo). Ela recalcula a série inteira em memória, mas só
pode gravar as linhas cujo valor mudou — reescrever o histórico a cada leitura era o
custo mais alto do backend. Os testes cobrem as duas metades da promessa: nada é
gravado quando nada mudou, e o que mudou fica igual a um recálculo do zero.
"""

from datetime import timedelta
from decimal import Decimal

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from investimento.models import CarteiraHistorico, Cotacao
from investimento.services.carteira_historico_service import CarteiraHistoricoService
from investimento.tests.test_carteiras import CarteiraBaseTestCase

TABELA = CarteiraHistorico._meta.db_table
CAMPOS = (
    "carteira_id", "data", "patrimonio", "total_compras", "total_vendas",
    "total_dividendos", "rentabilidade", "rentabilidade_percentual",
)


def _escritas_no_historico(queries) -> list[str]:
    """Filtra os INSERT/UPDATE/DELETE capturados que tocam a tabela de snapshots."""
    return [
        q["sql"] for q in queries
        if TABELA in q["sql"] and q["sql"].lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE"))
    ]


class HistoricoIncrementalTests(CarteiraBaseTestCase):
    """Recalcular sempre, gravar só a diferença."""

    def setUp(self):
        """Monta 30 dias de histórico em duas carteiras, com uma cotação no meio."""
        super().setUp()
        self.hoje = timezone.localdate()
        self.comprar(self.xp, 100, "30.00", data=self.hoje - timedelta(days=30))
        self.comprar(self.inter, 50, "40.00", data=self.hoje - timedelta(days=20))
        Cotacao.objects.create(ativo=self.ativo, data=self.hoje - timedelta(days=10), valor=Decimal("35"))
        self.service = CarteiraHistoricoService(self.user)
        self.service.atualizar()

    def _snapshot(self) -> list[tuple]:
        return list(CarteiraHistorico.objects.filter(usuario=self.user).order_by("carteira_id", "data").values_list(*CAMPOS))

    def _recalculo_do_zero(self) -> list[tuple]:
        """Apaga os snapshots, regera tudo e devolve o resultado — a referência de verdade."""
        CarteiraHistorico.objects.filter(usuario=self.user).delete()
        CarteiraHistoricoService(self.user).atualizar()
        return self._snapshot()

    def test_segunda_atualizacao_sem_mudanca_nao_grava_nada(self):
        """Sem transação ou cotação nova, a série recalculada é igual à gravada."""
        with CaptureQueriesContext(connection) as ctx:
            resultado = self.service.atualizar()

        self.assertEqual(_escritas_no_historico(ctx.captured_queries), [])
        self.assertEqual((resultado.created, resultado.updated), (0, 0))

    def test_transacao_retroativa_fica_igual_ao_recalculo_do_zero(self):
        """Uma compra no passado muda os dias seguintes; o resultado precisa bater com a referência."""
        self.comprar(self.xp, 10, "25.00", data=self.hoje - timedelta(days=15))

        resultado = self.service.atualizar()
        incremental = self._snapshot()

        self.assertEqual(resultado.created, 0)
        # Só a XP mudou, e só a partir do dia da compra (inclusive).
        self.assertEqual(resultado.updated, 16)
        self.assertEqual(incremental, self._recalculo_do_zero())

    def test_cotacao_nova_atualiza_so_os_dias_afetados(self):
        """Cotação de hoje só altera o patrimônio do último dia de cada carteira."""
        Cotacao.objects.create(ativo=self.ativo, data=self.hoje, valor=Decimal("38"))

        resultado = self.service.atualizar()

        self.assertEqual(resultado.updated, 2)
        self.assertEqual(self._snapshot(), self._recalculo_do_zero())

    def test_get_repetido_do_dashboard_nao_reescreve_o_historico(self):
        """O telão chama o dashboard em ciclo: a partir da segunda leitura, só SELECT."""
        self.client.get("/api/investimentos/dashboard/")

        with CaptureQueriesContext(connection) as ctx:
            resposta = self.client.get("/api/investimentos/dashboard/")

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(_escritas_no_historico(ctx.captured_queries), [])
