"""Testes da ação `POST /contas-pagar/copiar/` e do campo `recorrencia` em Contas a Pagar.

As regras de negócio estão em test_copia_contas_service.py; aqui fica o contrato
HTTP: formato do payload, mensagens de erro em 400 e isolamento entre usuários.
"""

from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from core.models import Categoria, ConfigUsuario, Conta, LancamentoRecorrente

User = get_user_model()


class CopiarContasAPITests(APITestCase):
    """Cobre o endpoint de cópia de contas entre meses."""

    def setUp(self):
        """Autentica um usuário com uma despesa avulsa em nov/26."""
        self.user = User.objects.create_user(
            username="eva", password="senha-bem-comprida-123", email="eva@exemplo.com",
        )
        ConfigUsuario.objects.get_or_create(usuario=self.user)
        self.client.force_authenticate(user=self.user)
        self.url = reverse("api-financeiro-contas-pagar-copiar")
        categoria = Categoria.objects.create(usuario=self.user, nome="Moradia", tipo=Categoria.TIPO_DESPESA)
        self.luz = Conta.objects.create(
            usuario=self.user, tipo=Conta.TIPO_DESPESA, descricao="Luz",
            valor=Decimal("100.00"), data_prevista=date(2026, 11, 15), categoria=categoria,
        )

    def _payload(self, **extra):
        """Monta um corpo válido copiando a luz de nov/26 até jan/27.

        Returns:
            dict: Corpo pronto para envio.
        """
        base = {"origem": "2026-11", "mes_final": "2027-01", "itens": [{"conta_id": self.luz.id}]}
        base.update(extra)
        return base

    def test_copia_e_devolve_os_totais(self):
        """Caminho feliz: 201 com quantas contas foram criadas, substituídas e excluídas."""
        resposta = self.client.post(self.url, self._payload(), format="json")

        self.assertEqual(resposta.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resposta.data, {"criadas": 2, "substituidas": 0, "excluidas": 0})
        self.assertEqual(Conta.objects.filter(descricao="Luz").count(), 3)

    def test_aceita_media_valor_manual_e_substituicao_no_payload(self):
        """Os campos opcionais do item chegam ao serviço."""
        existente = Conta.objects.create(
            usuario=self.user, tipo=Conta.TIPO_DESPESA, descricao="Energia",
            valor=Decimal("70.00"), data_prevista=date(2026, 12, 3),
        )
        itens = [{
            "conta_id": self.luz.id, "modo_valor": "manual", "valor_manual": "150.00",
            "fontes_media": [], "substituicoes": {"2026-12": existente.id, "2027-01": None},
        }]

        resposta = self.client.post(self.url, self._payload(itens=itens), format="json")

        existente.refresh_from_db()
        self.assertEqual(resposta.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resposta.data, {"criadas": 1, "substituidas": 1, "excluidas": 0})
        self.assertEqual(existente.valor, Decimal("150.00"))

    def test_aceita_recriar_no_payload(self):
        """`recriar` lista os meses em que a conta escolhida é excluída e recriada."""
        existente = Conta.objects.create(
            usuario=self.user, tipo=Conta.TIPO_DESPESA, descricao="Energia",
            valor=Decimal("70.00"), data_prevista=date(2026, 12, 3),
        )
        itens = [{"conta_id": self.luz.id, "substituicoes": {"2026-12": existente.id}, "recriar": ["2026-12"]}]

        resposta = self.client.post(self.url, self._payload(itens=itens), format="json")

        self.assertEqual(resposta.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resposta.data, {"criadas": 2, "substituidas": 0, "excluidas": 1})
        self.assertFalse(Conta.objects.filter(id=existente.id).exists())

    def test_aceita_lista_de_contas_a_excluir(self):
        """`excluir` no topo do payload apaga contas já lançadas nos meses de destino."""
        antiga = Conta.objects.create(
            usuario=self.user, tipo=Conta.TIPO_DESPESA, descricao="Energia",
            valor=Decimal("70.00"), data_prevista=date(2026, 12, 3),
        )

        resposta = self.client.post(self.url, self._payload(excluir=[antiga.id]), format="json")

        self.assertEqual(resposta.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resposta.data, {"criadas": 2, "substituidas": 0, "excluidas": 1})
        self.assertFalse(Conta.objects.filter(id=antiga.id).exists())

    def test_erro_de_negocio_vira_400_com_lista_de_erros(self):
        """Mês final antes da origem: nada é gravado e a mensagem volta."""
        resposta = self.client.post(self.url, self._payload(mes_final="2026-10"), format="json")

        self.assertEqual(resposta.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(resposta.data["erros"])
        self.assertEqual(Conta.objects.count(), 1)

    def test_payload_malformado_vira_400(self):
        """Mês fora do formato AAAA-MM e itens que não são lista."""
        casos = [
            self._payload(origem="11/2026"),
            self._payload(mes_final=None),
            self._payload(itens="tudo"),
            self._payload(itens=[{"modo_valor": "origem"}]),
            self._payload(itens=[{"conta_id": "abc"}]),
            self._payload(itens=[{"conta_id": self.luz.id, "fontes_media": "1,2"}]),
            self._payload(itens=[{"conta_id": self.luz.id, "substituicoes": [1]}]),
            self._payload(itens=[{"conta_id": self.luz.id, "recriar": "2026-12"}]),
            self._payload(excluir="1,2"),
            self._payload(excluir=["abc"]),
        ]
        for payload in casos:
            with self.subTest(payload=payload):
                resposta = self.client.post(self.url, payload, format="json")
                self.assertEqual(resposta.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertTrue(resposta.data["erros"])

    def test_nao_copia_conta_de_outro_usuario(self):
        """O id de origem de outro usuário é tratado como inexistente."""
        outro = User.objects.create_user(username="fabio", password="senha-bem-comprida-123", email="f@exemplo.com")
        self.client.force_authenticate(user=outro)

        resposta = self.client.post(self.url, self._payload(), format="json")

        self.assertEqual(resposta.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Conta.objects.count(), 1)

    def test_exige_autenticacao(self):
        """Sem login, nada acontece."""
        self.client.force_authenticate(user=None)

        resposta = self.client.post(self.url, self._payload(), format="json")

        self.assertEqual(resposta.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_listagem_expoe_a_recorrencia(self):
        """A tela de cópia precisa saber quais contas já são recorrentes."""
        regra = LancamentoRecorrente.objects.create(
            usuario=self.user, tipo=LancamentoRecorrente.TIPO_DESPESA, descricao="Internet",
            valor=Decimal("99.00"), frequencia=LancamentoRecorrente.FREQ_MENSAL, data_inicio=date(2026, 11, 10),
        )
        Conta.objects.create(
            usuario=self.user, tipo=Conta.TIPO_DESPESA, descricao="Internet",
            valor=Decimal("99.00"), data_prevista=date(2026, 11, 10), recorrencia=regra,
        )

        resposta = self.client.get(reverse("api-financeiro-contas-pagar-list"), {"mes": 11, "ano": 2026})

        linhas = resposta.data["results"] if isinstance(resposta.data, dict) else resposta.data
        por_descricao = {linha["descricao"]: linha["recorrencia"] for linha in linhas}
        self.assertEqual(por_descricao, {"Luz": None, "Internet": regra.id})
