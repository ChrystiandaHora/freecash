"""Lançamento de receita já recebida pela API de Receitas.

A criação aceita `realizada` só para receita única com data de hoje ou passada:
receita futura marcada como recebida infla o saldo com dinheiro que não entrou.
"""
import datetime

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from core.models import Conta

User = get_user_model()

URL_RECEITAS = "/api/financeiro/receitas/"


class CriarReceitaRecebidaTestCase(APITestCase):
    def setUp(self) -> None:
        self.user = User.objects.create_user(username="recebedor", password="senha-forte-123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(self.user)}")
        self.hoje = timezone.localdate()

    def _payload(self, data: datetime.date, **extra) -> dict:
        return {
            "descricao": "Freela de dezembro",
            "valor": 800.00,
            "data_recebimento": data.isoformat(),
            "categoria": "Freelance",
            "tipo": "unica",
            **extra,
        }

    def test_receita_sem_realizada_nasce_prevista(self) -> None:
        resposta = self.client.post(URL_RECEITAS, self._payload(self.hoje), format="json")

        self.assertEqual(resposta.status_code, status.HTTP_201_CREATED)
        self.assertFalse(resposta.data["realizada"])
        self.assertIsNone(resposta.data["data_realizacao"])

    def test_receita_realizada_hoje_nasce_recebida_na_data_informada(self) -> None:
        resposta = self.client.post(
            URL_RECEITAS, self._payload(self.hoje, realizada=True), format="json"
        )

        self.assertEqual(resposta.status_code, status.HTTP_201_CREATED)
        self.assertTrue(resposta.data["realizada"])
        self.assertEqual(resposta.data["data_realizacao"], self.hoje.isoformat())

    def test_receita_realizada_no_passado_usa_a_data_informada_como_recebimento(self) -> None:
        ontem = self.hoje - datetime.timedelta(days=1)

        resposta = self.client.post(URL_RECEITAS, self._payload(ontem, realizada=True), format="json")

        self.assertEqual(resposta.status_code, status.HTTP_201_CREATED)
        conta = Conta.objects.get(pk=resposta.data["id"])
        self.assertTrue(conta.transacao_realizada)
        self.assertEqual(conta.data_realizacao, ontem)

    def test_receita_realizada_com_data_futura_e_recusada(self) -> None:
        amanha = self.hoje + datetime.timedelta(days=1)

        resposta = self.client.post(URL_RECEITAS, self._payload(amanha, realizada=True), format="json")

        self.assertEqual(resposta.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("realizada", resposta.data)
        self.assertFalse(Conta.objects.filter(usuario=self.user).exists())

    def test_receita_recorrente_realizada_e_recusada(self) -> None:
        payload = self._payload(self.hoje, realizada=True, tipo="recorrente", recorrencia="mensal")

        resposta = self.client.post(URL_RECEITAS, payload, format="json")

        self.assertEqual(resposta.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("realizada", resposta.data)
        self.assertFalse(Conta.objects.filter(usuario=self.user).exists())

    def test_transacao_realizada_crua_no_payload_e_ignorada(self) -> None:
        amanha = self.hoje + datetime.timedelta(days=1)
        payload = self._payload(
            amanha, transacao_realizada=True, data_realizacao=amanha.isoformat()
        )

        resposta = self.client.post(URL_RECEITAS, payload, format="json")

        self.assertEqual(resposta.status_code, status.HTTP_201_CREATED)
        self.assertFalse(resposta.data["realizada"])
        self.assertIsNone(resposta.data["data_realizacao"])

    def test_realizada_com_valor_invalido_e_recusada(self) -> None:
        resposta = self.client.post(
            URL_RECEITAS, self._payload(self.hoje, realizada="talvez"), format="json"
        )

        self.assertEqual(resposta.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("realizada", resposta.data)


class EditarReceitaNaoMexeNoRecebimentoTestCase(APITestCase):
    """Na edição, o recebimento só muda pelo endpoint de liquidar/desfazer."""

    def setUp(self) -> None:
        self.user = User.objects.create_user(username="editor", password="senha-forte-123")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(self.user)}")
        self.hoje = timezone.localdate()
        self.amanha = self.hoje + datetime.timedelta(days=1)

    def _criar(self, data: datetime.date, realizada: bool = False) -> Conta:
        return Conta.objects.create(
            usuario=self.user,
            tipo=Conta.TIPO_RECEITA,
            descricao="Salário",
            valor=5000,
            data_prevista=data,
            transacao_realizada=realizada,
            data_realizacao=data if realizada else None,
        )

    def _payload(self, data: datetime.date, **extra) -> dict:
        return {
            "descricao": "Salário ajustado",
            "valor": 5100.00,
            "data_recebimento": data.isoformat(),
            "categoria": "Salário",
            **extra,
        }

    def test_put_com_transacao_realizada_crua_nao_marca_como_recebida(self) -> None:
        receita = self._criar(self.amanha)
        payload = self._payload(
            self.amanha, transacao_realizada=True, data_realizacao=self.amanha.isoformat()
        )

        resposta = self.client.put(f"{URL_RECEITAS}{receita.id}/", payload, format="json")

        self.assertEqual(resposta.status_code, status.HTTP_200_OK)
        receita.refresh_from_db()
        self.assertFalse(receita.transacao_realizada)
        self.assertIsNone(receita.data_realizacao)

    def test_put_com_realizada_nao_marca_como_recebida(self) -> None:
        receita = self._criar(self.hoje)

        resposta = self.client.put(
            f"{URL_RECEITAS}{receita.id}/", self._payload(self.hoje, realizada=True), format="json"
        )

        self.assertEqual(resposta.status_code, status.HTTP_200_OK)
        receita.refresh_from_db()
        self.assertFalse(receita.transacao_realizada)

    def test_patch_com_transacao_realizada_crua_nao_marca_como_recebida(self) -> None:
        receita = self._criar(self.amanha)

        resposta = self.client.patch(
            f"{URL_RECEITAS}{receita.id}/", {"transacao_realizada": True}, format="json"
        )

        self.assertEqual(resposta.status_code, status.HTTP_200_OK)
        receita.refresh_from_db()
        self.assertFalse(receita.transacao_realizada)

    def test_put_nao_desfaz_recebimento_de_receita_ja_recebida(self) -> None:
        ontem = self.hoje - datetime.timedelta(days=1)
        receita = self._criar(ontem, realizada=True)
        payload = self._payload(ontem, transacao_realizada=False, data_realizacao=None)

        resposta = self.client.put(f"{URL_RECEITAS}{receita.id}/", payload, format="json")

        self.assertEqual(resposta.status_code, status.HTTP_200_OK)
        receita.refresh_from_db()
        self.assertTrue(receita.transacao_realizada)
        self.assertEqual(receita.data_realizacao, ontem)
        self.assertEqual(receita.descricao, "Salário ajustado")
