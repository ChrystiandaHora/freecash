"""Testes do dashboard executivo (`/api/dashboard/executivo/`).

O endpoint monta, por mês, liquidez acumulada, receitas e despesas de caixa, aportes,
proventos do mês e proventos acumulados. Fazia isso com cerca de oito agregações por
mês — 96 consultas com 12 meses e centenas com `?meses=all`. A caracterização abaixo
fixa os números com valores calculados à mão; o teste de contagem garante que pedir
mais meses não custa mais consultas.
"""

from datetime import date
from decimal import Decimal

from dateutil.relativedelta import relativedelta
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from core.models import Conta
from investimento.models import Ativo, Carteira, Transacao

User = get_user_model()


class DashboardExecutivoTests(APITestCase):
    """Três meses de movimento: m2 (dois meses atrás), m1 (mês passado) e m0 (o atual)."""

    def setUp(self):
        self.user = User.objects.create_user(username="executivo", password="senha-forte-123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(self.user)}")

        hoje = timezone.localdate()
        # Dia 1 de cada mês: nunca cai no futuro, nem no mês corrente
        self.m0 = date(hoje.year, hoje.month, 1)
        self.m1 = self.m0 - relativedelta(months=1)
        self.m2 = self.m0 - relativedelta(months=2)

        self._conta(Conta.TIPO_RECEITA, "1000.00", self.m2)
        self._conta(Conta.TIPO_DESPESA, "300.00", self.m1)
        # Prevista e não realizada: não entra no caixa
        Conta.objects.create(
            usuario=self.user, tipo=Conta.TIPO_DESPESA, descricao="pendente",
            valor=Decimal("999"), data_prevista=self.m1,
        )

        self.ativo = Ativo.objects.create(usuario=self.user, ticker="ITSA4", nome="Itaúsa")
        self.carteira = Carteira.padrao_de(self.user)
        self._ordem(Transacao.TIPO_COMPRA, "50", "500.00", self.m2)
        self._ordem(Transacao.TIPO_VENDA, "10", "100.00", self.m1)
        self._ordem(Transacao.TIPO_DIVIDENDO, "0", "20.00", self.m1)
        self._ordem(Transacao.TIPO_DIVIDENDO, "0", "30.00", self.m0)

    def _conta(self, tipo: str, valor: str, quando: date) -> Conta:
        return Conta.objects.create(
            usuario=self.user, tipo=tipo, descricao=f"{tipo}-{valor}", valor=Decimal(valor),
            data_prevista=quando, transacao_realizada=True, data_realizacao=quando,
        )

    def _ordem(self, tipo: str, quantidade: str, total: str, quando: date) -> Transacao:
        quantidade_dec = Decimal(quantidade)
        total_dec = Decimal(total)
        return Transacao.objects.create(
            usuario=self.user, ativo=self.ativo, carteira=self.carteira, tipo=tipo, data=quando,
            quantidade=quantidade_dec,
            preco_unitario=(total_dec / quantidade_dec) if quantidade_dec else total_dec,
            valor_total=total_dec,
        )

    def _get(self, meses: str):
        resposta = self.client.get(reverse("api-dashboard-executivo"), {"meses": meses})
        self.assertEqual(resposta.status_code, 200, resposta.content)
        return resposta.json()

    def test_valores_por_mes(self):
        payload = self._get("all")

        # A tabela vem do mais recente para o mais antigo
        m0, m1, m2 = payload["tabela_dre"]
        self.assertEqual(
            (m2["receitas"], m2["despesas"], m2["saldo"], m2["aportes"], m2["proventos"], m2["proventos_acumulados"]),
            (1000.0, 0.0, 1000.0, 500.0, 0.0, 0.0),
        )
        self.assertEqual(
            (m1["receitas"], m1["despesas"], m1["saldo"], m1["aportes"], m1["proventos"], m1["proventos_acumulados"]),
            (0.0, 300.0, -300.0, -100.0, 20.0, 20.0),
        )
        self.assertEqual(
            (m0["receitas"], m0["despesas"], m0["saldo"], m0["aportes"], m0["proventos"], m0["proventos_acumulados"]),
            (0.0, 0.0, 0.0, 0.0, 30.0, 50.0),
        )
        self.assertEqual(payload["liquidez"], [1000.0, 700.0, 700.0])
        self.assertEqual(payload["proventos_acumulados"], [0.0, 20.0, 50.0])
        self.assertEqual(payload["kpis"]["total_liquidez"], 700.0)
        self.assertEqual(payload["kpis"]["saving_rate_medio"], 100.0)

    def test_corte_de_meses_mantem_os_acumulados(self):
        """Com `meses=1`, só o mês atual aparece, mas liquidez e proventos seguem acumulados desde o início."""
        payload = self._get("1")

        self.assertEqual(len(payload["tabela_dre"]), 1)
        self.assertEqual(payload["liquidez"], [700.0])
        self.assertEqual(payload["proventos_acumulados"], [50.0])

    def test_mais_meses_nao_custam_mais_consultas(self):
        self._get("all")  # deixa os snapshots gravados; a comparação mede só a leitura

        with CaptureQueriesContext(connection) as um_mes:
            self._get("1")
        with CaptureQueriesContext(connection) as tres_meses:
            self._get("all")

        self.assertEqual(len(tres_meses.captured_queries), len(um_mes.captured_queries))
