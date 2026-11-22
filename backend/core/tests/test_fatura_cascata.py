"""Custo em consultas de salvar uma compra de cartão.

Cada compra salva dispara `post_save`, que atualiza o carimbo de `ConfigUsuario` e
reconsolida a fatura do mês. A cascata fazia um `get_or_create` + `save` no carimbo,
carregava usuário e cartão só para filtrar a soma e fazia um `save()` completo da fatura — que disparava
outro `post_save` e repetia o carimbo. Importações de fatura criam uma compra por
linha, então o custo se multiplica.
"""

import datetime
from decimal import Decimal

from django.db import connection
from django.test.utils import CaptureQueriesContext

from core.models import ConfigUsuario, Conta
from core.tests.test_fatura_service import FaturaBaseTestCase

VENCIMENTO = datetime.date(2026, 4, 5)


class CascataDaCompraDeCartaoTests(FaturaBaseTestCase):
    """Comportamento preservado com menos consultas."""

    def setUp(self):
        super().setUp()
        self.criar_compra(VENCIMENTO, "100.00")  # cria a fatura do mês

    def _fatura(self) -> Conta:
        return Conta.objects.get(usuario=self.user, cartao=self.cartao, eh_fatura_cartao=True)

    def test_compra_em_fatura_existente_custa_poucas_consultas(self):
        with CaptureQueriesContext(connection) as ctx:
            self.criar_compra(VENCIMENTO, "50.00")

        consultas = [q["sql"] for q in ctx.captured_queries]
        # Busca da fatura no save, INSERT, carimbo, fatura do dia, contagem do mês
        # (aviso de duplicada, ver docs/fatura-cartao.md), soma e UPDATE do valor
        self.assertLessEqual(len(consultas), 7, "\n".join(consultas))

    def test_fatura_continua_somando_as_compras(self):
        self.criar_compra(VENCIMENTO, "50.00")

        self.assertEqual(self._fatura().valor, Decimal("150.00"))

    def test_carimbo_da_configuracao_avanca(self):
        antes = ConfigUsuario.objects.get(usuario=self.user).atualizada_em

        self.criar_compra(VENCIMENTO, "50.00")

        self.assertGreater(ConfigUsuario.objects.get(usuario=self.user).atualizada_em, antes)

    def test_configuracao_e_criada_se_nao_existir(self):
        ConfigUsuario.objects.filter(usuario=self.user).delete()

        self.criar_compra(VENCIMENTO, "50.00")

        self.assertTrue(ConfigUsuario.objects.filter(usuario=self.user).exists())
