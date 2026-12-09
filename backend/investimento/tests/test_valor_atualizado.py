"""Valor atualizado de renda fixa informado pelo usuário.

CDB e Tesouro não têm cotação em bolsa: sem o valor informado, o painel os mostra pelo
custo e o ganho de capital deles fica em zero para sempre (ver
docs/cotacoes-e-preco-medio.md).
"""

import datetime
from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from investimento.models import Ativo, Carteira, Cotacao, Transacao
from investimento.services.dashboard_service import DashboardInvestimentoService
from investimento.services.valor_atualizado import (
    ValorAtualizadoInvalido,
    aceita_valor_manual,
    registrar_valor_atualizado,
)


def _comprar(ativo, carteira, data, quantidade, preco):
    quantidade, preco = Decimal(quantidade), Decimal(preco)
    return Transacao.objects.create(
        usuario=ativo.usuario,
        ativo=ativo,
        carteira=carteira,
        tipo=Transacao.TIPO_COMPRA,
        data=data,
        quantidade=quantidade,
        preco_unitario=preco,
        valor_total=quantidade * preco,
    )


class AceitaValorManualTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="rf_regra", password="senha_segura_123")

    def _ativo(self, ticker, tipo_fiscal, cnpj=""):
        return Ativo.objects.create(usuario=self.user, ticker=ticker, tipo_fiscal=tipo_fiscal, cnpj=cnpj)

    def test_aceita_cdb_e_tesouro(self):
        self.assertTrue(aceita_valor_manual(self._ativo("CDB TESTE", "RF")))
        self.assertTrue(aceita_valor_manual(self._ativo("Tesouro 2050", "RF")))

    def test_recusa_renda_fixa_negociada_em_bolsa(self):
        # Fundo de infraestrutura é RF para o IR, mas tem cotação no TradingView
        self.assertFalse(aceita_valor_manual(self._ativo("JURO11", "RF")))

    def test_recusa_renda_fixa_cotada_pela_cvm(self):
        self.assertFalse(aceita_valor_manual(self._ativo("FUNDO DI", "RF", cnpj="34774662000130")))

    def test_recusa_renda_variavel(self):
        self.assertFalse(aceita_valor_manual(self._ativo("PETR4", "ACAO")))


class RegistrarValorAtualizadoTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="rf_registro", password="senha_segura_123")
        self.carteira = Carteira.padrao_de(self.user)
        self.hoje = timezone.localdate()
        self.cdb = Ativo.objects.create(usuario=self.user, ticker="CDB TESTE", tipo_fiscal="RF")
        _comprar(self.cdb, self.carteira, self.hoje - datetime.timedelta(days=100), "3000", "1")

    def test_grava_a_cotacao_por_titulo_sem_perder_centavos(self):
        cotacao = registrar_valor_atualizado(self.cdb, Decimal("3121.07"), self.hoje)

        self.assertEqual(cotacao.valor, Decimal("1.04035667"))
        self.cdb.refresh_from_db()
        self.assertEqual(self.cdb.valor_total_atual.quantize(Decimal("0.01")), Decimal("3121.07"))

    def test_divide_pela_quantidade_que_havia_na_data(self):
        data = self.hoje - datetime.timedelta(days=10)
        _comprar(self.cdb, self.carteira, self.hoje - datetime.timedelta(days=2), "1000", "1")

        cotacao = registrar_valor_atualizado(self.cdb, Decimal("3000.00"), data)

        self.assertEqual(cotacao.valor, Decimal("1"))

    def test_desconta_as_vendas_ate_a_data(self):
        Transacao.objects.create(
            usuario=self.user, ativo=self.cdb, carteira=self.carteira, tipo=Transacao.TIPO_VENDA,
            data=self.hoje - datetime.timedelta(days=5), quantidade=Decimal("1500"),
            preco_unitario=Decimal("1.02"), valor_total=Decimal("1530.00"),
        )

        cotacao = registrar_valor_atualizado(self.cdb, Decimal("1560.53"), self.hoje)

        self.assertEqual(cotacao.valor, Decimal("1.04035333"))

    def test_informar_de_novo_no_mesmo_dia_substitui(self):
        registrar_valor_atualizado(self.cdb, Decimal("3100.00"), self.hoje)
        registrar_valor_atualizado(self.cdb, Decimal("3121.07"), self.hoje)

        self.assertEqual(Cotacao.objects.filter(ativo=self.cdb).count(), 1)

    def test_recusa_data_futura(self):
        with self.assertRaises(ValorAtualizadoInvalido):
            registrar_valor_atualizado(self.cdb, Decimal("3121.07"), self.hoje + datetime.timedelta(days=1))

    def test_recusa_valor_zero_ou_negativo(self):
        for valor in (Decimal("0"), Decimal("-1")):
            with self.subTest(valor=valor), self.assertRaises(ValorAtualizadoInvalido):
                registrar_valor_atualizado(self.cdb, valor, self.hoje)

    def test_recusa_preco_por_titulo_que_nao_cabe_na_cotacao(self):
        tesouro = Ativo.objects.create(usuario=self.user, ticker="Tesouro 2035", tipo_fiscal="RF")
        _comprar(tesouro, self.carteira, self.hoje - datetime.timedelta(days=10), "0.01", "1000")

        # Valor digitado com zeros a mais: sem a trava, virava erro de banco (500)
        with self.assertRaises(ValorAtualizadoInvalido):
            registrar_valor_atualizado(tesouro, Decimal("10000000000000"), self.hoje)

    def test_recusa_data_sem_posicao(self):
        with self.assertRaises(ValorAtualizadoInvalido):
            registrar_valor_atualizado(self.cdb, Decimal("100"), self.hoje - datetime.timedelta(days=200))

    def test_recusa_ativo_com_cotacao_de_mercado(self):
        juro = Ativo.objects.create(usuario=self.user, ticker="JURO11", tipo_fiscal="RF")
        _comprar(juro, self.carteira, self.hoje - datetime.timedelta(days=30), "4", "100")

        with self.assertRaises(ValorAtualizadoInvalido):
            registrar_valor_atualizado(juro, Decimal("400"), self.hoje)

    def test_entra_no_ganho_de_capital_do_painel(self):
        registrar_valor_atualizado(self.cdb, Decimal("3121.07"), self.hoje)

        dados = DashboardInvestimentoService(self.user).obter_dados_dashboard()

        ganho = dados["total_patrimonio"] - dados["total_investido"]
        self.assertEqual(ganho.quantize(Decimal("0.01")), Decimal("121.07"))


class ValorAtualizadoActionTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="rf_api", password="senha_segura_123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(self.user)}")
        self.hoje = timezone.localdate()
        self.cdb = Ativo.objects.create(usuario=self.user, ticker="CDB TESTE", tipo_fiscal="RF")
        _comprar(self.cdb, Carteira.padrao_de(self.user), self.hoje - datetime.timedelta(days=100), "3000", "1")
        self.url = reverse("api-ativo-valor-atualizado", kwargs={"pk": self.cdb.id})

    def test_grava_e_devolve_a_cotacao(self):
        response = self.client.post(self.url, {"valor": "3121.07", "data": str(self.hoje)}, format="json")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["data"], str(self.hoje))
        self.assertEqual(Decimal(response.data["cotacao"]), Decimal("1.04035667"))

    def test_sem_data_usa_hoje(self):
        response = self.client.post(self.url, {"valor": "3121.07"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(Cotacao.objects.filter(ativo=self.cdb, data=self.hoje).exists())

    def test_regra_de_negocio_vira_400_com_mensagem(self):
        amanha = self.hoje + datetime.timedelta(days=1)

        response = self.client.post(self.url, {"valor": "3121.07", "data": str(amanha)}, format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("error", response.data)

    def test_valor_ausente_vira_400(self):
        response = self.client.post(self.url, {"data": str(self.hoje)}, format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("valor", response.data)

    def test_ativo_de_outro_usuario_vira_404(self):
        outro = User.objects.create_user(username="rf_api_outro", password="senha_segura_123")
        alheio = Ativo.objects.create(usuario=outro, ticker="CDB ALHEIO", tipo_fiscal="RF")
        url = reverse("api-ativo-valor-atualizado", kwargs={"pk": alheio.id})

        response = self.client.post(url, {"valor": "100"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(Cotacao.objects.filter(ativo=alheio).exists())

    def test_listagem_diz_quem_aceita_valor_manual(self):
        Ativo.objects.create(usuario=self.user, ticker="PETR4", tipo_fiscal="ACAO")

        response = self.client.get(reverse("api-ativo-list"))

        aceita = {a["ticker"]: a["aceita_valor_manual"] for a in response.data}
        self.assertEqual(aceita, {"CDB TESTE": True, "PETR4": False})
