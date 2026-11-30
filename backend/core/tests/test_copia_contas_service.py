"""Testes do serviço que copia as despesas de um mês para os meses seguintes.

Contrato (ver docs/contas.md, seção "Copiar mês"):
- a origem são despesas avulsas do mês: sem cartão, sem recorrência e sem evento;
- cada item escolhe o valor: o da origem, a média com meses anteriores
  escolhidos à mão, ou um valor digitado;
- cada mês de destino ganha uma conta nova pendente, ou atualiza o valor de uma
  conta existente que o usuário escolheu substituir;
- qualquer item inválido aborta a cópia inteira.
"""

from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase

from core.models import CartaoCredito, Categoria, Conta, Evento, LancamentoRecorrente
from core.services.copia_contas_service import (
    CopiaInvalida,
    ItemCopia,
    copiar_contas,
)

User = get_user_model()


class CopiaContasServiceTests(TestCase):
    """Cobre criação, substituição, média e as validações da cópia."""

    def setUp(self):
        """Cria um usuário com uma despesa avulsa em nov/26."""
        self.user = User.objects.create_user(
            username="bia", password="senha-bem-comprida-123", email="bia@exemplo.com",
        )
        self.moradia = Categoria.objects.create(
            usuario=self.user, nome="Moradia", tipo=Categoria.TIPO_DESPESA,
        )
        self.luz = self._despesa("Luz", "100.00", date(2026, 11, 30))

    def _despesa(self, descricao, valor, vencimento, **extra):
        """Cria uma despesa do usuário de teste.

        Returns:
            Conta: A despesa criada.
        """
        return Conta.objects.create(
            usuario=extra.pop("usuario", self.user),
            tipo=Conta.TIPO_DESPESA,
            descricao=descricao,
            valor=Decimal(valor),
            data_prevista=vencimento,
            categoria=self.moradia,
            **extra,
        )

    def _copiar(self, itens, mes_final=date(2026, 12, 1), usuario=None, excluir=()):
        """Executa a cópia de nov/26 até o mês final.

        Returns:
            ResultadoCopia: O resultado do serviço.
        """
        return copiar_contas(
            usuario=usuario or self.user,
            origem=date(2026, 11, 1),
            mes_final=mes_final,
            itens=itens,
            excluir=excluir,
        )

    # --- Criação -----------------------------------------------------------

    def test_cria_conta_pendente_no_proximo_mes_com_mesmo_dia(self):
        """O caso principal: uma cópia para dez/26 com o valor da origem."""
        self.luz.marcar_realizada(date(2026, 11, 30))

        resultado = self._copiar([ItemCopia(conta_id=self.luz.id)])

        copia = Conta.objects.get(data_prevista=date(2026, 12, 30))
        self.assertEqual(resultado.criadas, 1)
        self.assertEqual(resultado.substituidas, 0)
        self.assertEqual(copia.descricao, "Luz")
        self.assertEqual(copia.valor, Decimal("100.00"))
        self.assertEqual(copia.categoria, self.moradia)
        self.assertEqual(copia.tipo, Conta.TIPO_DESPESA)
        self.assertFalse(copia.transacao_realizada)
        self.assertIsNone(copia.data_realizacao)

    def test_cria_uma_conta_por_mes_ate_o_mes_final(self):
        """De nov/26 até mar/27 são quatro meses de destino."""
        resultado = self._copiar([ItemCopia(conta_id=self.luz.id)], mes_final=date(2027, 3, 1))

        datas = list(
            Conta.objects.filter(descricao="Luz").exclude(id=self.luz.id)
            .order_by("data_prevista").values_list("data_prevista", flat=True)
        )
        self.assertEqual(resultado.criadas, 4)
        self.assertEqual(
            datas,
            [date(2026, 12, 30), date(2027, 1, 30), date(2027, 2, 28), date(2027, 3, 30)],
        )

    def test_dia_31_vira_ultimo_dia_do_mes_curto(self):
        """Vencimento no dia 31 cai no último dia dos meses mais curtos."""
        aluguel = self._despesa("Aluguel", "2000.00", date(2026, 10, 31))

        copiar_contas(
            usuario=self.user, origem=date(2026, 10, 1), mes_final=date(2026, 11, 1),
            itens=[ItemCopia(conta_id=aluguel.id)],
        )

        self.assertTrue(Conta.objects.filter(descricao="Aluguel", data_prevista=date(2026, 11, 30)).exists())

    def test_valor_manual_substitui_o_da_origem(self):
        """Valor digitado vale para todas as cópias do item."""
        self._copiar([ItemCopia(conta_id=self.luz.id, modo_valor="manual", valor_manual="135.90")])

        self.assertEqual(Conta.objects.get(data_prevista=date(2026, 12, 30)).valor, Decimal("135.90"))

    # --- Média -------------------------------------------------------------

    def test_media_de_tres_meses_com_fontes_escolhidas(self):
        """Média 3 = origem + os dois meses anteriores escolhidos."""
        setembro = self._despesa("Energia", "80.00", date(2026, 9, 28))
        outubro = self._despesa("Conta de luz", "91.00", date(2026, 10, 29))

        self._copiar([ItemCopia(
            conta_id=self.luz.id, modo_valor="media3", fontes_media=[setembro.id, outubro.id],
        )])

        # (80 + 91 + 100) / 3 = 90,333... → 90,33
        self.assertEqual(Conta.objects.get(data_prevista=date(2026, 12, 30)).valor, Decimal("90.33"))

    def test_media_considera_so_os_meses_escolhidos_e_arredonda_meio_centavo_para_cima(self):
        """Sem fonte em setembro, a média 3 usa só outubro e novembro."""
        outubro = self._despesa("Luz", "100.01", date(2026, 10, 29))

        self._copiar([ItemCopia(conta_id=self.luz.id, modo_valor="media3", fontes_media=[outubro.id])])

        # (100,01 + 100,00) / 2 = 100,005 → 100,01
        self.assertEqual(Conta.objects.get(data_prevista=date(2026, 12, 30)).valor, Decimal("100.01"))

    def test_media_sem_fontes_usa_o_valor_da_origem(self):
        """Média escolhida sem nenhum mês anterior é a própria origem."""
        self._copiar([ItemCopia(conta_id=self.luz.id, modo_valor="media2")])

        self.assertEqual(Conta.objects.get(data_prevista=date(2026, 12, 30)).valor, Decimal("100.00"))

    def test_media2_rejeita_fonte_de_dois_meses_antes(self):
        """Média 2 só aceita fonte do mês imediatamente anterior."""
        setembro = self._despesa("Luz", "80.00", date(2026, 9, 28))

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id, modo_valor="media2", fontes_media=[setembro.id])])

    def test_media_rejeita_duas_fontes_no_mesmo_mes(self):
        """Cada mês anterior contribui com no máximo uma conta."""
        a = self._despesa("Luz", "80.00", date(2026, 10, 2))
        b = self._despesa("Luz", "90.00", date(2026, 10, 20))

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id, modo_valor="media3", fontes_media=[a.id, b.id])])

    def test_media_rejeita_fonte_de_outro_usuario(self):
        """Uma fonte alheia não pode vazar valor para a média."""
        outro = User.objects.create_user(username="caio", password="senha-bem-comprida-123", email="c@exemplo.com")
        alheia = self._despesa("Luz", "999.00", date(2026, 10, 29), usuario=outro)

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id, modo_valor="media2", fontes_media=[alheia.id])])

    # --- Substituição ------------------------------------------------------

    def test_substituir_atualiza_so_o_valor_da_conta_existente(self):
        """A conta escolhida mantém id e vencimento; muda só o valor."""
        existente = self._despesa("Energia elétrica", "70.00", date(2026, 12, 5))

        resultado = self._copiar([ItemCopia(
            conta_id=self.luz.id, modo_valor="manual", valor_manual="120.00",
            substituicoes={"2026-12": existente.id},
        )])

        existente.refresh_from_db()
        self.assertEqual(resultado.criadas, 0)
        self.assertEqual(resultado.substituidas, 1)
        self.assertEqual(existente.valor, Decimal("120.00"))
        self.assertEqual(existente.data_prevista, date(2026, 12, 5))
        self.assertEqual(existente.descricao, "Energia elétrica")
        self.assertEqual(Conta.objects.filter(data_prevista__month=12).count(), 1)

    def test_substituir_ocorrencia_de_recorrencia_altera_so_ela(self):
        """Ocorrência de recorrência pode ser substituída; a regra fica intacta."""
        regra = LancamentoRecorrente.objects.create(
            usuario=self.user, tipo=LancamentoRecorrente.TIPO_DESPESA, descricao="Internet",
            categoria=self.moradia, valor=Decimal("99.00"), frequencia=LancamentoRecorrente.FREQ_MENSAL,
            data_inicio=date(2026, 12, 10),
        )
        ocorrencia = self._despesa("Internet", "99.00", date(2026, 12, 10), recorrencia=regra)

        self._copiar([ItemCopia(
            conta_id=self.luz.id, modo_valor="manual", valor_manual="110.00",
            substituicoes={"2026-12": ocorrencia.id},
        )])

        ocorrencia.refresh_from_db()
        regra.refresh_from_db()
        self.assertEqual(ocorrencia.valor, Decimal("110.00"))
        self.assertEqual(regra.valor, Decimal("99.00"))

    def test_recriar_exclui_a_escolhida_e_cria_nova_como_a_origem(self):
        """Excluir e recriar: some a existente, entra uma cópia com data e descrição da origem."""
        existente = self._despesa("Energia elétrica", "70.00", date(2026, 12, 5))

        resultado = self._copiar([ItemCopia(
            conta_id=self.luz.id, substituicoes={"2026-12": existente.id}, recriar=("2026-12",),
        )])

        self.assertFalse(Conta.objects.filter(id=existente.id).exists())
        nova = Conta.objects.get(data_prevista__month=12)
        self.assertEqual((nova.descricao, nova.valor, nova.data_prevista), ("Luz", Decimal("100.00"), date(2026, 12, 30)))
        self.assertFalse(nova.transacao_realizada)
        self.assertEqual((resultado.criadas, resultado.substituidas, resultado.excluidas), (1, 0, 1))

    def test_recriar_vale_so_para_os_meses_marcados(self):
        """Sem o mês em `recriar`, a escolha continua só atualizando o valor."""
        dezembro = self._despesa("Luz", "70.00", date(2026, 12, 5))
        janeiro = self._despesa("Luz", "75.00", date(2027, 1, 5))

        resultado = self._copiar([ItemCopia(
            conta_id=self.luz.id, substituicoes={"2026-12": dezembro.id, "2027-01": janeiro.id},
            recriar=("2027-01",),
        )], mes_final=date(2027, 1, 1))

        dezembro.refresh_from_db()
        self.assertEqual(dezembro.valor, Decimal("100.00"))
        self.assertFalse(Conta.objects.filter(id=janeiro.id).exists())
        self.assertEqual((resultado.criadas, resultado.substituidas, resultado.excluidas), (1, 1, 1))

    def test_recriar_rejeita_ocorrencia_de_recorrencia(self):
        """Ocorrência de recorrência só pode ter o valor atualizado."""
        regra = LancamentoRecorrente.objects.create(
            usuario=self.user, tipo=LancamentoRecorrente.TIPO_DESPESA, descricao="Internet",
            valor=Decimal("99.00"), frequencia=LancamentoRecorrente.FREQ_MENSAL, data_inicio=date(2026, 12, 10),
        )
        ocorrencia = self._despesa("Internet", "99.00", date(2026, 12, 10), recorrencia=regra)

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(
                conta_id=self.luz.id, substituicoes={"2026-12": ocorrencia.id}, recriar=("2026-12",),
            )])
        self.assertTrue(Conta.objects.filter(id=ocorrencia.id).exists())

    def test_recriar_exige_conta_escolhida_no_mes(self):
        """Marcar recriar sem apontar a conta existente não faz sentido."""
        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id, recriar=("2026-12",))])

    def test_recriar_aborta_tudo_se_outro_item_falhar(self):
        """Tudo ou nada vale também para a exclusão."""
        agua = self._despesa("Água", "50.00", date(2026, 11, 10))
        existente = self._despesa("Luz", "70.00", date(2026, 12, 5))
        paga = self._despesa("Água", "45.00", date(2026, 12, 10))
        paga.marcar_realizada(date(2026, 12, 10))

        with self.assertRaises(CopiaInvalida):
            self._copiar([
                ItemCopia(conta_id=self.luz.id, substituicoes={"2026-12": existente.id}, recriar=("2026-12",)),
                ItemCopia(conta_id=agua.id, substituicoes={"2026-12": paga.id}),
            ])
        self.assertTrue(Conta.objects.filter(id=existente.id).exists())

    # --- Excluir contas já lançadas ---------------------------------------

    def test_exclui_as_contas_marcadas_e_cria_as_copias(self):
        """As marcadas somem; as cópias entram como novas."""
        antiga = self._despesa("Energia", "70.00", date(2026, 12, 5))
        outra = self._despesa("Gás", "40.00", date(2026, 12, 15))
        fica = self._despesa("Seguro", "90.00", date(2026, 12, 20))

        resultado = self._copiar([ItemCopia(conta_id=self.luz.id)], excluir=[antiga.id, outra.id])

        self.assertFalse(Conta.objects.filter(id__in=[antiga.id, outra.id]).exists())
        self.assertTrue(Conta.objects.filter(id=fica.id).exists())
        self.assertTrue(Conta.objects.filter(descricao="Luz", data_prevista=date(2026, 12, 30)).exists())
        self.assertEqual((resultado.criadas, resultado.substituidas, resultado.excluidas), (1, 0, 2))

    def test_excluir_rejeita_conta_paga_recorrente_de_cartao_ou_fora_do_periodo(self):
        """Só despesa avulsa, pendente e de um mês de destino pode ser excluída."""
        paga = self._despesa("Paga", "10.00", date(2026, 12, 5))
        paga.marcar_realizada(date(2026, 12, 5))
        regra = LancamentoRecorrente.objects.create(
            usuario=self.user, tipo=LancamentoRecorrente.TIPO_DESPESA, descricao="Internet",
            valor=Decimal("99.00"), frequencia=LancamentoRecorrente.FREQ_MENSAL, data_inicio=date(2026, 12, 10),
        )
        recorrente = self._despesa("Internet", "99.00", date(2026, 12, 10), recorrencia=regra)
        cartao = CartaoCredito.objects.create(
            usuario=self.user, nome="Nubank", limite=Decimal("1000"), dia_fechamento=1, dia_vencimento=8,
        )
        fatura = self._despesa("Fatura", "500.00", date(2026, 12, 8), cartao=cartao, eh_fatura_cartao=True)
        janeiro = self._despesa("Janeiro", "10.00", date(2027, 1, 5))

        for alvo in (paga, recorrente, fatura, janeiro, self.luz):
            with self.subTest(alvo=alvo.descricao), self.assertRaises(CopiaInvalida):
                self._copiar([ItemCopia(conta_id=self.luz.id)], excluir=[alvo.id])
        self.assertEqual(Conta.objects.filter(id__in=[paga.id, recorrente.id, fatura.id, janeiro.id]).count(), 4)

    def test_excluir_rejeita_conta_de_outro_usuario(self):
        """Ninguém exclui conta alheia pela cópia."""
        outro = User.objects.create_user(username="gil", password="senha-bem-comprida-123", email="g@exemplo.com")
        alheia = self._despesa("Luz", "70.00", date(2026, 12, 5), usuario=outro)

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id)], excluir=[alheia.id])
        self.assertTrue(Conta.objects.filter(id=alheia.id).exists())

    def test_excluir_rejeita_conta_escolhida_em_substituicao(self):
        """A mesma conta não pode ser substituída e excluída ao mesmo tempo."""
        existente = self._despesa("Energia", "70.00", date(2026, 12, 5))

        with self.assertRaises(CopiaInvalida):
            self._copiar(
                [ItemCopia(conta_id=self.luz.id, substituicoes={"2026-12": existente.id})], excluir=[existente.id],
            )

    def test_rejeita_substituir_conta_paga(self):
        """Lançamento realizado nunca é alterado pela cópia."""
        paga = self._despesa("Luz", "70.00", date(2026, 12, 5))
        paga.marcar_realizada(date(2026, 12, 5))

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id, substituicoes={"2026-12": paga.id})])

    def test_rejeita_substituir_conta_de_outro_mes(self):
        """A conta substituída precisa estar no mês informado."""
        janeiro = self._despesa("Luz", "70.00", date(2027, 1, 5))

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id, substituicoes={"2026-12": janeiro.id})])

    def test_rejeita_substituicao_em_mes_fora_do_periodo(self):
        """O mês da substituição precisa ser um dos meses de destino."""
        fevereiro = self._despesa("Luz", "70.00", date(2027, 2, 5))

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id, substituicoes={"2027-02": fevereiro.id})])

    def test_rejeita_mesma_conta_substituida_por_dois_itens(self):
        """Uma conta existente só pode ser escolhida uma vez por mês."""
        agua = self._despesa("Água", "50.00", date(2026, 11, 10))
        existente = self._despesa("Luz", "70.00", date(2026, 12, 5))

        with self.assertRaises(CopiaInvalida):
            self._copiar([
                ItemCopia(conta_id=self.luz.id, substituicoes={"2026-12": existente.id}),
                ItemCopia(conta_id=agua.id, substituicoes={"2026-12": existente.id}),
            ])

    def test_rejeita_substituir_fatura_de_cartao(self):
        """Fatura de cartão não entra na cópia, nem como alvo."""
        cartao = CartaoCredito.objects.create(
            usuario=self.user, nome="Nubank", limite=Decimal("1000"), dia_fechamento=1, dia_vencimento=8,
        )
        fatura = self._despesa("Fatura Nubank - 12/2026", "500.00", date(2026, 12, 8),
                               cartao=cartao, eh_fatura_cartao=True)

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id, substituicoes={"2026-12": fatura.id})])

    # --- Validação da origem e do período ----------------------------------

    def test_rejeita_origem_de_cartao(self):
        """Fatura de cartão não é copiável."""
        cartao = CartaoCredito.objects.create(
            usuario=self.user, nome="Inter", limite=Decimal("1000"), dia_fechamento=1, dia_vencimento=8,
        )
        fatura = self._despesa("Fatura Inter - 11/2026", "500.00", date(2026, 11, 8),
                               cartao=cartao, eh_fatura_cartao=True)

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=fatura.id)])

    def test_rejeita_origem_recorrente(self):
        """A regra já gera os meses futuros; copiar duplicaria."""
        regra = LancamentoRecorrente.objects.create(
            usuario=self.user, tipo=LancamentoRecorrente.TIPO_DESPESA, descricao="Academia",
            valor=Decimal("120.00"), frequencia=LancamentoRecorrente.FREQ_MENSAL, data_inicio=date(2026, 11, 5),
        )
        ocorrencia = self._despesa("Academia", "120.00", date(2026, 11, 5), recorrencia=regra)

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=ocorrencia.id)])

    def test_rejeita_origem_de_evento(self):
        """Despesa de evento é pontual e fica fora do orçamento."""
        evento = Evento.objects.create(usuario=self.user, nome="Viagem")
        passagem = self._despesa("Passagem", "900.00", date(2026, 11, 3), evento=evento)

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=passagem.id)])

    def test_rejeita_origem_fora_do_mes_de_origem(self):
        """O item precisa pertencer ao mês de origem informado."""
        outubro = self._despesa("Água", "50.00", date(2026, 10, 10))

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=outubro.id)])

    def test_rejeita_origem_de_outro_usuario(self):
        """Ninguém copia conta alheia."""
        outro = User.objects.create_user(username="duda", password="senha-bem-comprida-123", email="d@exemplo.com")

        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id)], usuario=outro)

    def test_rejeita_mes_final_nao_posterior_a_origem(self):
        """O mês final precisa vir depois da origem."""
        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id)], mes_final=date(2026, 11, 1))

    def test_rejeita_mais_de_doze_meses(self):
        """Mesmo horizonte da recorrência: até 12 meses depois da origem."""
        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id)], mes_final=date(2027, 12, 1))

    def test_aceita_exatamente_doze_meses(self):
        """O limite é inclusivo."""
        resultado = self._copiar([ItemCopia(conta_id=self.luz.id)], mes_final=date(2027, 11, 1))

        self.assertEqual(resultado.criadas, 12)

    def test_rejeita_valor_manual_invalido(self):
        """Valor manual precisa ser positivo."""
        for valor in ("0", "-5", "abc", None, "1e30", "10000000000.00", "NaN"):
            with self.subTest(valor=valor), self.assertRaises(CopiaInvalida):
                self._copiar([ItemCopia(conta_id=self.luz.id, modo_valor="manual", valor_manual=valor)])

    def test_rejeita_modo_de_valor_desconhecido(self):
        """Só origem, media2, media3 e manual são aceitos."""
        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id, modo_valor="media6")])

    def test_rejeita_item_repetido(self):
        """A mesma conta de origem não entra duas vezes."""
        with self.assertRaises(CopiaInvalida):
            self._copiar([ItemCopia(conta_id=self.luz.id), ItemCopia(conta_id=self.luz.id)])

    def test_rejeita_lista_vazia(self):
        """Sem itens não há o que copiar."""
        with self.assertRaises(CopiaInvalida):
            self._copiar([])

    # --- Tudo ou nada ------------------------------------------------------

    def test_item_invalido_aborta_a_copia_inteira_e_lista_os_erros(self):
        """Nada é gravado se um item falhar; os erros dizem qual."""
        agua = self._despesa("Água", "50.00", date(2026, 11, 10))
        paga = self._despesa("Água", "45.00", date(2026, 12, 10))
        paga.marcar_realizada(date(2026, 12, 10))

        with self.assertRaises(CopiaInvalida) as ctx:
            self._copiar([
                ItemCopia(conta_id=self.luz.id),
                ItemCopia(conta_id=agua.id, substituicoes={"2026-12": paga.id}),
            ])

        self.assertEqual(Conta.objects.filter(data_prevista__month=12).count(), 1)
        self.assertTrue(any("Água" in erro for erro in ctx.exception.erros))
