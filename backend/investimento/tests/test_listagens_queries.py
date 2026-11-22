"""Número de consultas das listagens de investimento não pode crescer com o número de linhas.

`AtivoSerializer` expõe cotação, valor a mercado, rentabilidade e as últimas cotações;
transações e posições aninham o ativo e a carteira. Cada um desses campos, lido de
uma property ou de um method field, era uma consulta por linha — 5 a 9 por item, ou
milhares numa listagem de transações. Os testes comparam a mesma listagem com N e 2N
itens, em vez de fixar um número mágico (mesmo padrão de `test_carteiras.py`).
"""

from datetime import timedelta
from decimal import Decimal

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from investimento.models import Ativo, Cotacao, Transacao
from investimento.tests.test_carteiras import CarteiraBaseTestCase


class ListagensSemNMaisUmTests(CarteiraBaseTestCase):
    """Listar 2N itens custa o mesmo número de consultas que listar N."""

    def setUp(self):
        super().setUp()
        self.hoje = timezone.localdate()
        self._seq = 0
        self._popular(2)

    def _popular(self, quantidade: int) -> None:
        """Cria ativos com cotação e compras nas duas carteiras."""
        for _ in range(quantidade):
            self._seq += 1
            ativo = Ativo.objects.create(usuario=self.user, ticker=f"TST{self._seq}", nome=f"Teste {self._seq}")
            for dias in (2, 1):
                Cotacao.objects.create(ativo=ativo, data=self.hoje - timedelta(days=dias), valor=Decimal("12.5"))
            for carteira in (self.xp, self.inter):
                Transacao.objects.create(
                    usuario=self.user, ativo=ativo, carteira=carteira, tipo=Transacao.TIPO_COMPRA,
                    data=self.hoje - timedelta(days=3), quantidade=Decimal("10"),
                    preco_unitario=Decimal("10"), valor_total=Decimal("100"),
                )

    def _consultas(self, url: str) -> int:
        with CaptureQueriesContext(connection) as ctx:
            resposta = self.client.get(url)
        self.assertEqual(resposta.status_code, 200, resposta.content)
        return len(ctx.captured_queries)

    def _assert_constante(self, url: str) -> None:
        com_n = self._consultas(url)
        self._popular(4)
        self.assertEqual(self._consultas(url), com_n, f"{url} cresce com o número de linhas")

    def test_listagem_de_ativos(self):
        self._assert_constante("/api/investimentos/ativos/")

    def test_listagem_de_ativos_filtrada_por_carteira(self):
        self._assert_constante(f"/api/investimentos/ativos/?carteira={self.xp.id}")

    def test_listagem_de_transacoes(self):
        self._assert_constante("/api/investimentos/transacoes/")

    def test_listagem_de_posicoes(self):
        self._assert_constante("/api/investimentos/posicoes/")

    def test_balanceamento_da_carteira(self):
        self._assert_constante(f"/api/investimentos/balanceamento/?carteira={self.xp.id}")

    def test_payload_do_ativo_aninhado_continua_completo(self):
        """O ativo dentro da transação mantém cotação, rentabilidade e série — o contrato não muda."""
        transacao = self.client.get("/api/investimentos/transacoes/").json()
        linhas = transacao["results"] if isinstance(transacao, dict) else transacao
        ativo = linhas[0]["ativo_detalhe"]
        carteira = linhas[0]["carteira_detalhe"]

        self.assertEqual(Decimal(ativo["cotacao_atual"]), Decimal("12.5"))
        self.assertEqual(len(ativo["historico_cotacoes"]), 2)
        self.assertLess(ativo["historico_cotacoes"][0]["data"], ativo["historico_cotacoes"][1]["data"])
        self.assertIn("valor_investido", carteira)
        self.assertIn("pode_excluir", carteira)
        self.assertFalse(carteira["pode_excluir"])
