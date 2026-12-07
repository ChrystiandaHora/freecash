"""
ViewSets da REST API para Lançamentos Financeiros e Dashboard.

Contém a inteligência que processa requisições HTTP do frontend React, aplicando
regras rígidas de isolamento de usuário autenticado (IsAuthenticated) e chamando
serviços de apoio para cadastros em lote, liquidação e consolidação de gráficos.
"""

import calendar
import logging
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.db import transaction
from django.db.models import Sum, Q, F, Value
from django.db.models.functions import Coalesce, Greatest
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import viewsets, permissions, serializers, status
from rest_framework.decorators import action
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from core.throttles import AuthScopedRateThrottle
from core.views.cookies import clear_refresh_cookie, set_refresh_cookie
from core.models import (
    AporteMeta, Categoria, Conta, CartaoCredito, Evento, MetaFinanceira, PlanoMetas
)
from core.serializers import (
    CategoriaSerializer,
    ContaSerializer,
    CartaoCreditoSerializer,
    ContasPagarAPISerializer,
    EventoSerializer,
    CustomTokenObtainPairSerializer,
    AporteMetaSerializer,
    MetaFinanceiraSerializer,
    PlanoMetasSerializer,
    ReceitasAPISerializer,
    TransacaoAPISerializer,
    CartaoCreditoAPISerializer,
    ComprasCartaoAPISerializer,
)
from core.services import metas_service
from core.services.categoria_service import resolver_categoria_por_nome
from core.services.executivo_service import MovimentoExecutivo
from core.services.dashboard_helper import (
    totals_for_range_competencia,
    pct_change,
    serie_por_dia_competencia,
    serie_fluxo_projetado_competencia,
    breakdown_despesas_competencia,
    resumo_ultimos_3_meses_competencia,
    clamp_int,
    make_periodo,
    make_periodo_custom,
    saldo_liquidez_ate,
    gastos_eventos_fora_orcamento,
)

logger = logging.getLogger("core")

# Categorias listadas em "Maiores Gastos" antes de agrupar o resto em "Outros"
CATEGORIAS_NO_RANKING = 6


class CategoriaViewSet(viewsets.ModelViewSet):
    """ViewSet REST para operações de CRUD de Categoria financeira do usuário.

    Garante o isolamento por usuário autenticado.
    """
    serializer_class = CategoriaSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Retorna o conjunto de categorias pertencentes ao usuário autenticado.

        Returns:
            QuerySet: Filtro de categorias do usuário.
        """
        return Categoria.objects.filter(usuario=self.request.user)

    def perform_create(self, serializer):
        """Salva a nova categoria atribuindo o usuário autenticado da requisição."""
        serializer.save(usuario=self.request.user)


class EventoViewSet(viewsets.ModelViewSet):
    """ViewSet REST para operações de CRUD de Eventos fora do orçamento.

    Permite gerenciar ocasiões extraordinárias (viagens, reformas, casamentos)
    e acompanhar o orçamento vs. total realizado por categoria.
    """
    serializer_class = EventoSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Retorna os eventos pertencentes ao usuário logado."""
        return Evento.objects.filter(usuario=self.request.user).order_by('-inicio', 'nome')

    def perform_create(self, serializer):
        """Associa o evento ao usuário autenticado."""
        serializer.save(usuario=self.request.user)

    @action(detail=True, methods=['get'])
    def resumo(self, request, pk=None):
        """Retorna detalhes do evento com gastos agregados por categoria e lançamentos."""
        evento = self.get_object()
        contas = evento.contas.select_related('categoria').order_by('-data_prevista', '-id')

        por_categoria = (
            contas.values('categoria__nome')
            .annotate(total=Sum('valor'))
            .order_by('-total')
        )
        total_realizado = float(
            contas.filter(transacao_realizada=True).aggregate(t=Sum('valor'))['t'] or 0
        )
        total_previsto = float(
            contas.aggregate(t=Sum('valor'))['t'] or 0
        )
        saldo_restante = (
            round(float(evento.orcamento) - total_previsto, 2)
            if evento.orcamento is not None
            else None
        )

        return Response({
            'evento': EventoSerializer(evento, context={'request': request}).data,
            'total_realizado': total_realizado,
            'total_previsto': total_previsto,
            'saldo_restante': saldo_restante,
            'categorias': [
                {
                    'categoria': row['categoria__nome'] or 'Sem categoria',
                    'total': float(row['total'] or 0),
                }
                for row in por_categoria
            ],
            'lancamentos': ContasPagarAPISerializer(
                contas, many=True, context={'request': request}
            ).data,
        }, status=status.HTTP_200_OK)


class CartaoCreditoViewSet(viewsets.ModelViewSet):
    """ViewSet REST para operações de CRUD do modelo CartaoCredito.

    Garante acesso apenas a cartões ativos do usuário proprietário.
    """
    serializer_class = CartaoCreditoSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Retorna os cartões de crédito ativos vinculados ao usuário autenticado.

        Returns:
            QuerySet: Cartões ativos do usuário.
        """
        return CartaoCredito.objects.filter(usuario=self.request.user, ativo=True)

    def perform_create(self, serializer):
        """Associa o usuário autenticado como proprietário ao criar o cartão."""
        serializer.save(usuario=self.request.user)


class ContaViewSet(viewsets.ModelViewSet):
    """ViewSet REST para operações padrão de CRUD de Conta (lançamentos financeiros).

    Permite filtragem opcional por tipo (Receita/Despesa) e por estado de liquidação.
    """
    serializer_class = ContaSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Retorna as contas do usuário autenticado aplicando filtros dinâmicos de query.

        Query Params suportados:
            tipo (str, optional): 'R' para receita, 'D' para despesa, 'I' para investimentos.
            realizada (str, optional): 'true'/'1' ou 'false'/'0' para estado de liquidação.

        Returns:
            QuerySet: Contas filtradas do usuário.
        """
        from django.db.models import Q
        queryset = Conta.objects.filter(usuario=self.request.user).filter(
            Q(cartao__isnull=True) | Q(eh_fatura_cartao=True)
        )
        tipo = self.request.query_params.get('tipo')
        realizada = self.request.query_params.get('realizada')
        data_inicio = self.request.query_params.get('data_inicio')
        data_fim = self.request.query_params.get('data_fim')
        
        if tipo:
            queryset = queryset.filter(tipo=tipo)
        if realizada is not None:
            realizada_bool = realizada.lower() in ['true', '1']
            queryset = queryset.filter(transacao_realizada=realizada_bool)
        if data_inicio:
            queryset = queryset.filter(data_prevista__gte=data_inicio)
        if data_fim:
            queryset = queryset.filter(data_prevista__lte=data_fim)
            
        return queryset

    def perform_create(self, serializer):
        """Salva a nova conta associando-a ao usuário autenticado."""
        serializer.save(usuario=self.request.user)


class SaldoAtualAPIView(APIView):
    """Endpoint que devolve o dinheiro em caixa hoje (liquidez realizada).

    Serve de âncora para a projeção do simulador: sem ele a curva diária partiria
    de zero e o "saldo" exibido seria apenas o fluxo líquido acumulado a partir de
    hoje, e não o saldo real da conta.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        """Processa a requisição GET retornando a liquidez acumulada até uma data.

        O parâmetro `ate` existe porque quem projeta precisa ancorar na véspera do
        início da janela, e não em hoje: os lançamentos já realizados entre o começo
        da janela e hoje seriam contados duas vezes — uma no saldo, outra na curva.

        Args:
            request: Requisição HTTP autenticada, com `ate` (YYYY-MM-DD)
                opcional na query string. Datas inválidas caem em hoje.

        Returns:
            Response: Dicionário com a data de referência e o saldo em caixa.
        """
        hoje = timezone.localdate()

        ate = hoje
        ate_raw = request.GET.get("ate")
        if ate_raw:
            parsed = parse_date(ate_raw)
            if parsed is not None:
                ate = parsed

        return Response({
            "data_referencia": ate.isoformat(),
            "saldo": saldo_liquidez_ate(request.user, ate),
        })


class DashboardAPIView(APIView):
    """Endpoint unificado que alimenta o painel de controle principal (Dashboard) do React.

    Calcula e formata agregados diários, séries mensais projetadas de fluxo de caixa,
    distribuição de gastos por categoria e balanço de status de contas (pagas/atrasadas).
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        """Processa a requisição GET retornando o payload completo do dashboard financeiro.

        Returns:
            Response: Dicionário contendo estatísticas, séries temporais e listas do dashboard.
        """
        usuario = request.user
        hoje = timezone.localdate()

        mes_raw = request.GET.get("mes")
        ano_raw = request.GET.get("ano")

        if mes_raw and ano_raw:
            try:
                mes = int(mes_raw)
                ano = int(ano_raw)
                if 1 <= mes <= 12 and 1900 <= ano <= 2100:
                    periodo = make_periodo_custom(ano, mes)
                else:
                    raise ValueError
            except ValueError:
                periodo = make_periodo(hoje, 0)
        else:
            periodo_idx = clamp_int(request.GET.get("periodo"), default=0, min_v=0, max_v=2)
            periodo = make_periodo(hoje, periodo_idx)

        # Totais do período por COMPETÊNCIA (data_prevista)
        total_receitas, total_despesas = totals_for_range_competencia(
            usuario, periodo.inicio, periodo.fim
        )
        saldo_mes = total_receitas - total_despesas

        # Comparação vs mês anterior também por COMPETÊNCIA
        receitas_prev, despesas_prev = totals_for_range_competencia(
            usuario, periodo.inicio_prev, periodo.inicio
        )
        receitas_pct = pct_change(total_receitas, receitas_prev)
        despesas_pct = pct_change(total_despesas, despesas_prev)

        # Séries diárias por COMPETÊNCIA
        dias_labels, receitas_dias = serie_por_dia_competencia(
            usuario, Conta.TIPO_RECEITA, periodo.inicio, periodo.fim, periodo.ultimo_dia
        )
        _, despesas_dias = serie_por_dia_competencia(
            usuario, Conta.TIPO_DESPESA, periodo.inicio, periodo.fim, periodo.ultimo_dia
        )

        # Séries 6 meses Projetadas (Janela: -2, -1, 0, +1, +2, +3)
        meses_labels, receitas_6m = serie_fluxo_projetado_competencia(
            usuario, Conta.TIPO_RECEITA, periodo.inicio
        )
        _, despesas_6m = serie_fluxo_projetado_competencia(
            usuario, Conta.TIPO_DESPESA, periodo.inicio
        )
        saldos_6m = [r - d for r, d in zip(receitas_6m, despesas_6m, strict=True)]

        # Breakdown por COMPETÊNCIA
        breakdown_items, top_categoria = breakdown_despesas_competencia(
            usuario, periodo.inicio, periodo.fim, total_despesas,
            top_n=CATEGORIAS_NO_RANKING,
        )

        media_gasto_dia = (
            (total_despesas / periodo.ultimo_dia) if periodo.ultimo_dia else 0.0
        )
        taxa_poupanca = (
            (saldo_mes / total_receitas * 100.0) if total_receitas > 0 else None
        )

        resumo_3_meses = resumo_ultimos_3_meses_competencia(usuario, periodo.inicio)
        saldo_prev = receitas_prev - despesas_prev
        saldo_pct = pct_change(saldo_mes, saldo_prev)

        eventos_fora_orcamento = gastos_eventos_fora_orcamento(
            usuario, periodo.inicio, periodo.fim, regime="competencia"
        )
        total_fora_orcamento = sum(e["total"] for e in eventos_fora_orcamento)

        payload = {
            "periodo": periodo.idx,
            "periodo_label": periodo.label,
            "hoje": str(hoje),
            "total_receitas": total_receitas,
            "total_despesas": total_despesas,
            "saldo_mes": saldo_mes,
            "receitas_pct": receitas_pct,
            "despesas_pct": despesas_pct,
            "saldo_pct": saldo_pct,
            "media_gasto_dia": media_gasto_dia,
            "taxa_poupanca": taxa_poupanca,
            "grafico_diario": {
                "labels": dias_labels,
                "receitas": receitas_dias,
                "despesas": despesas_dias,
            },
            "grafico_projetado": {
                "labels": meses_labels,
                "receitas": receitas_6m,
                "despesas": despesas_6m,
                "saldos": saldos_6m,
            },
            "breakdown_despesas": breakdown_items,
            "top_categoria": top_categoria,
            "resumo_3_meses": resumo_3_meses,
            "gastos_fora_orcamento": {
                "total": total_fora_orcamento,
                "eventos": eventos_fora_orcamento,
            },
        }

        return Response(payload, status=status.HTTP_200_OK)


class CookieTokenObtainPairView(TokenObtainPairView):
    """View customizada de autenticação JWT SimpleJWT.

    Realiza o login do usuário gerando tokens de acesso (retornado no payload JSON)
    e de atualização (refresh token, configurado em um cookie seguro HttpOnly).
    """
    serializer_class = CustomTokenObtainPairSerializer
    throttle_classes = [AuthScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request, *args, **kwargs) -> Response:
        """Gera os tokens JWT e define o refresh token em um cookie HttpOnly seguro.

        Returns:
            Response: Dicionário contendo o token de acesso (access token).
        """
        serializer = self.get_serializer(data=request.data)
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError as e:
            # TokenError é exceção do SimpleJWT, não do DRF: não possui `.detail`.
            # Usar e.detail aqui produzia AttributeError e, com ele, uma resposta 500
            # em vez de 401 sempre que o token era inválido, expirado ou revogado.
            raise InvalidToken(str(e)) from e

        data = serializer.validated_data
        response_data = {
            "access": data["access"]
        }
        response = Response(response_data, status=status.HTTP_200_OK)
        return set_refresh_cookie(response, data["refresh"])

class CookieTokenRefreshView(TokenRefreshView):
    """View customizada para renovação de token JWT.

    Extrai o refresh token do cookie seguro HttpOnly ou do corpo da requisição,
    validando-o para gerar e retornar um novo token de acesso (access token).
    """

    def post(self, request, *args, **kwargs) -> Response:
        """Processa a renovação do token de acesso utilizando o refresh token do cookie.

        Returns:
            Response: Novo token de acesso gerado.
        """
        # Extract refresh token from cookies
        refresh_token = request.COOKIES.get(settings.AUTH_COOKIE_NAME)
        if not refresh_token:
            # check body just in case
            refresh_token = request.data.get("refresh")
            
        if not refresh_token:
            return Response({"detail": "Refresh token not found in cookies or body."}, status=status.HTTP_400_BAD_REQUEST)
            
        data = {"refresh": refresh_token}
        serializer = self.get_serializer(data=data)
        
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError as e:
            # TokenError é exceção do SimpleJWT, não do DRF: não possui `.detail`.
            # Usar e.detail aqui produzia AttributeError e, com ele, uma resposta 500
            # em vez de 401 sempre que o token era inválido, expirado ou revogado.
            raise InvalidToken(str(e)) from e
            
        data = serializer.validated_data
        response_data = {
            "access": data["access"]
        }
        response = Response(response_data, status=status.HTTP_200_OK)
        
        # If SimpleJWT rotated the refresh token, set the new one in the cookie
        new_refresh = data.get("refresh")
        if new_refresh:
            set_refresh_cookie(response, new_refresh)
        return response

class CookieTokenClearView(APIView):
    """Endpoint responsável pelo logout do usuário no sistema.

    Revoga o refresh token recebido no cookie (registrando-o na blacklist do
    SimpleJWT) e em seguida remove o cookie, encerrando a sessão de fato.

    Nota sobre o access token: por ser stateless, ele continua válido até expirar
    (15 minutos). Essa janela é inerente a JWT sem introspecção e está documentada
    em `docs/autenticacao.md`.
    """
    permission_classes = []

    def post(self, request) -> Response:
        """Revoga o refresh token e remove o cookie, encerrando a autenticação.

        Returns:
            Response: Confirmação de logout. O logout é sempre reportado como
                bem-sucedido: um token ausente, expirado ou já revogado significa
                que a sessão já não existe, que é exatamente o estado desejado.
        """
        refresh_token = request.COOKIES.get(settings.AUTH_COOKIE_NAME)

        if refresh_token:
            try:
                RefreshToken(refresh_token).blacklist()
            except TokenError:
                # Token expirado, malformado ou já revogado: nada a fazer.
                logger.info("Logout com refresh token inválido ou já revogado.")

        response = Response({"detail": "Logged out successfully."}, status=status.HTTP_200_OK)
        return clear_refresh_cookie(response)


# ─── Integrated REST Endpoints for React Frontend ─────────────────────────────

class CartaoCreditoAPIViewSet(viewsets.ModelViewSet):
    """ViewSet especializado de cartões de crédito para consumo direto do React.

    Serve dados estáticos de limites e informações agregadas como compras recentes.
    """
    serializer_class = CartaoCreditoAPISerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Retorna os cartões de crédito ativos pertencentes ao usuário autenticado.

        Returns:
            QuerySet: Lista de cartões ativos.
        """
        return CartaoCredito.objects.filter(usuario=self.request.user, ativo=True)

    def perform_create(self, serializer):
        """Salva a associação do usuário logado ao criar um novo cartão."""
        serializer.save(usuario=self.request.user)


class ContasPagarViewSet(viewsets.ModelViewSet):
    """ViewSet especializado no gerenciamento de Despesas (Contas a Pagar).

    Disponibiliza CRUD adaptado para o frontend do React, suportando mapeamentos
    de campos personalizados de vencimento e ações customizadas de liquidação e lote.
    """
    serializer_class = ContasPagarAPISerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Filtra as despesas do usuário logado no período especificado de mês e ano.

        Returns:
            QuerySet: Lançamentos de despesas do usuário no mês e ano selecionados.
        """
        # Accounts payable = Despesas Q(cartao__isnull=True) | Q(eh_fatura_cartao=True)
        queryset = Conta.objects.filter(
            usuario=self.request.user,
            tipo=Conta.TIPO_DESPESA
        ).filter(Q(cartao__isnull=True) | Q(eh_fatura_cartao=True))

        # Se for uma ação de detalhe (detalhar, editar, deletar, pagar), não filtra por mês/ano
        if self.action in ['retrieve', 'update', 'partial_update', 'destroy', 'pagar']:
            return queryset.order_by('-data_prevista')

        # Mês/ano são opcionais: se não informados, retorna o histórico completo do usuário
        mes = self.request.query_params.get('mes')
        ano = self.request.query_params.get('ano')

        if mes and ano:
            try:
                queryset = queryset.filter(data_prevista__month=int(mes), data_prevista__year=int(ano))
            except (ValueError, TypeError):
                pass

        return queryset.order_by('-data_prevista')

    def perform_create(self, serializer):
        """Salva a associação do usuário logado ao criar a despesa."""
        serializer.save(usuario=self.request.user)

    def perform_update(self, serializer):
        """Garante a associação do usuário ao atualizar a despesa."""
        serializer.save(usuario=self.request.user)

    def create(self, request, *args, **kwargs) -> Response:
        """Customiza a criação resolvendo a categoria pelo nome e mapeando a data de vencimento.

        Quando `recorrencia` vem preenchida, cria um `LancamentoRecorrente` de
        despesa e gera suas ocorrências, em vez de uma `Conta` avulsa — mesmo
        contrato já usado pelas receitas.

        Returns:
            Response: A despesa criada serializada.
        """
        data = request.data.copy()

        # 1. Map data_vencimento -> data_prevista
        if 'data_vencimento' in data:
            data['data_prevista'] = data['data_vencimento']

        # 2. Resolve or create category name string
        categoria_obj = None
        categoria_nome = data.get('categoria')
        if categoria_nome:
            categoria_obj = resolver_categoria_por_nome(request.user, categoria_nome, Categoria.TIPO_DESPESA)
            data['categoria'] = categoria_obj.id

        # 3. Enforce tipo = Despesa
        data['tipo'] = Conta.TIPO_DESPESA

        # 4. Despesa fixa: cria a regra e materializa as ocorrências.
        # Sem isto, a projeção de saldo de 12 meses só enxergaria as despesas
        # lançadas manualmente mês a mês, e a curva subiria de forma irreal.
        frequencia = data.get('recorrencia')
        if frequencia:
            from datetime import datetime

            from core.models import LancamentoRecorrente
            from core.services.recorrencia_service import criar_regra_e_gerar

            frequencias_validas = dict(LancamentoRecorrente.FREQUENCIA_CHOICES)
            if frequencia not in frequencias_validas:
                return Response(
                    {"recorrencia": [
                        "Frequência inválida. Use: "
                        + ", ".join(frequencias_validas)
                    ]},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if not data.get('data_prevista'):
                return Response(
                    {"data_vencimento": ["Obrigatória para uma despesa recorrente."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            try:
                data_inicio = datetime.strptime(
                    str(data['data_prevista']), "%Y-%m-%d"
                ).date()
            except ValueError:
                return Response(
                    {"data_vencimento": ["Use o formato AAAA-MM-DD."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            data_fim = None
            if data.get('data_fim'):
                try:
                    data_fim = datetime.strptime(
                        str(data['data_fim']), "%Y-%m-%d"
                    ).date()
                except ValueError:
                    return Response(
                        {"data_fim": ["Use o formato AAAA-MM-DD."]},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            _, primeira = criar_regra_e_gerar(
                usuario=request.user,
                descricao=data.get('descricao', ''),
                categoria=categoria_obj,
                valor=data.get('valor'),
                frequencia=frequencia,
                data_inicio=data_inicio,
                data_fim=data_fim,
                tipo=LancamentoRecorrente.TIPO_DESPESA,
            )
            return Response(
                ContasPagarAPISerializer(
                    primeira, context={'request': request}
                ).data,
                status=status.HTTP_201_CREATED,
            )
        
        # Validate using standard serializer
        serializer = ContaSerializer(data=data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        
        response_serializer = ContasPagarAPISerializer(serializer.instance, context={'request': request})
        headers = self.get_success_headers(serializer.data)
        return Response(response_serializer.data, status=status.HTTP_201_CREATED, headers=headers)

    def update(self, request, *args, **kwargs) -> Response:
        """Customiza a atualização mapeando categoria pelo nome e data de vencimento.

        Para faturas consolidadas de cartão (eh_fatura_cartao=True), o campo `valor`
        não pode ser alterado manualmente — ele é sempre calculado automaticamente
        pelo sistema de signals.

        Returns:
            Response: Despesa atualizada serializada.
        """
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        data = request.data.copy()

        # Faturas consolidadas de cartão: proíbe alteração manual do valor e vencimento.
        # Mantemos os valores originais no payload para passar na validação de campos obrigatórios do DRF.
        if instance.eh_fatura_cartao:
            data['valor'] = instance.valor
            data['data_prevista'] = instance.data_prevista
            data['data_vencimento'] = instance.data_prevista

        # 1. Map data_vencimento -> data_prevista
        if 'data_vencimento' in data:
            data['data_prevista'] = data['data_vencimento']
            
        # 2. Resolve or create category name string
        categoria_nome = data.get('categoria')
        if categoria_nome:
            categoria_obj = resolver_categoria_por_nome(request.user, categoria_nome, Categoria.TIPO_DESPESA)
            data['categoria'] = categoria_obj.id
            
        # 3. Enforce tipo = Despesa
        data['tipo'] = Conta.TIPO_DESPESA
            
        # Validate using standard serializer
        serializer = ContaSerializer(instance, data=data, partial=partial, context={'request': request})
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        
        response_serializer = ContasPagarAPISerializer(serializer.instance, context={'request': request})
        return Response(response_serializer.data, status=status.HTTP_200_OK)

    def destroy(self, request, *args, **kwargs) -> Response:
        """Exclui a despesa; se for uma fatura de cartão, remove também suas compras.

        Uma fatura consolidada é apenas o agregado das compras individuais do
        cartão naquele vencimento. Excluir só a fatura deixaria as compras órfãs
        (invisíveis em Contas a Pagar, mas ainda somando no cartão) e o signal de
        consolidação recriaria a fatura no próximo salvamento. Por isso a
        exclusão de uma fatura remove o período inteiro.

        Returns:
            Response: 204 sem conteúdo em caso de sucesso.
        """
        instance = self.get_object()

        if instance.eh_fatura_cartao:
            from core.services.fatura_service import excluir_fatura
            excluir_fatura(instance)
        else:
            instance.delete()

        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['put'])
    def pagar(self, request, pk=None) -> Response:
        """Liquida a despesa marcando-a como paga na data atual.

        Returns:
            Response: Despesa paga serializada.
        """
        conta = self.get_object()
        conta.marcar_realizada()
        return Response(ContasPagarAPISerializer(conta, context={'request': request}).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['put'], url_path='desfazer-pagamento')
    def desfazer_pagamento(self, request, pk=None) -> Response:
        """Reverte o status de pago da despesa, retornando-a a pendente.

        Returns:
            Response: Despesa revertida serializada.
        """
        conta = self.get_object()
        conta.desmarcar_realizada()
        return Response(ContasPagarAPISerializer(conta, context={'request': request}).data, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='lote')
    def lote(self, request) -> Response:
        """Registra múltiplos lançamentos de despesa simultaneamente de forma atômica.

        Args:
            request: Requisição contendo 'itens' (lista de despesas) e 'todas_pagas'.

        Returns:
            Response: Confirmação do total de despesas criadas ou lista detalhada de erros.
        """
        usuario = request.user
        itens = request.data.get('itens', [])
        todas_pagas = request.data.get('todas_pagas', False)
        
        if not isinstance(itens, list) or not itens:
            return Response({"detail": "Uma lista de itens é necessária."}, status=status.HTTP_400_BAD_REQUEST)
            
        # Find default expense category
        default_cat = Categoria.objects.filter(
            usuario=usuario, tipo=Categoria.TIPO_DESPESA, is_default=True
        ).first()
        
        if not default_cat:
            default_cat = Categoria.objects.filter(
                usuario=usuario, tipo=Categoria.TIPO_DESPESA
            ).first()
            
        contas_para_criar = []
        erros = []
        
        for idx, item in enumerate(itens, 1):
            desc = item.get('descricao', '').strip()
            val_raw = item.get('valor')
            dt_raw = item.get('data_vencimento', '').strip()
            
            # Skip completely empty lines
            if not desc and val_raw is None and not dt_raw:
                continue
                
            if not desc:
                erros.append(f"Linha {idx}: Descrição é obrigatória.")
                continue
            if val_raw is None or str(val_raw).strip() == '':
                erros.append(f"Linha {idx}: Valor é obrigatório.")
                continue
            if not dt_raw:
                erros.append(f"Linha {idx}: Data é obrigatória.")
                continue
                
            try:
                # Parse valor
                val_str = str(val_raw).replace('.', '').replace(',', '.') if ',' in str(val_raw) else str(val_raw)
                valor = Decimal(val_str).quantize(Decimal("0.01"))
                if valor <= 0:
                    erros.append(f"Linha {idx}: Valor deve ser maior que zero.")
                    continue
            except Exception:
                erros.append(f"Linha {idx}: Valor inválido.")
                continue
                
            try:
                # Parse date
                from datetime import datetime
                data_parsed = None
                for fmt in ("%Y-%m-%d", "%d/%m/%Y"):
                    try:
                        data_parsed = datetime.strptime(dt_raw, fmt).date()
                        break
                    except ValueError:
                        continue
                if not data_parsed:
                    erros.append(f"Linha {idx}: Data inválida. Use AAAA-MM-DD.")
                    continue
            except Exception:
                erros.append(f"Linha {idx}: Data inválida.")
                continue
                
            # If the item specifies a custom category name, let's create/fetch it
            cat_nome = item.get('categoria', '').strip()
            if cat_nome:
                categoria_obj = resolver_categoria_por_nome(usuario, cat_nome, Categoria.TIPO_DESPESA)
            else:
                categoria_obj = default_cat
                
            contas_para_criar.append(
                Conta(
                    usuario=usuario,
                    tipo=Conta.TIPO_DESPESA,
                    descricao=desc,
                    valor=valor,
                    data_prevista=data_parsed,
                    categoria=categoria_obj,
                    transacao_realizada=todas_pagas,
                    data_realizacao=data_parsed if todas_pagas else None
                )
            )
            
        if erros:
            return Response({"erros": erros}, status=status.HTTP_400_BAD_REQUEST)
            
        if not contas_para_criar:
            return Response({"detail": "Nenhum lançamento preenchido."}, status=status.HTTP_400_BAD_REQUEST)
            
        with transaction.atomic():
            Conta.objects.bulk_create(contas_para_criar)
            
        return Response({"msg": f"{len(contas_para_criar)} contas registradas com sucesso!"}, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'], url_path='copiar')
    def copiar(self, request) -> Response:
        """Copia despesas avulsas de um mês para os meses seguintes (ver docs/contas.md, "Copiar mês").

        Returns:
            Response: 201 com os totais `criadas`, `substituidas` e `excluidas`, ou 400 com `erros`.
        """
        from core.services.copia_contas_service import CopiaInvalida, copiar_contas, interpretar_payload

        try:
            resultado = copiar_contas(request.user, **interpretar_payload(request.data))
        except CopiaInvalida as exc:
            return Response({"erros": exc.erros}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            {"criadas": resultado.criadas, "substituidas": resultado.substituidas, "excluidas": resultado.excluidas},
            status=status.HTTP_201_CREATED,
        )


CAMPOS_DE_RECEBIMENTO = ('transacao_realizada', 'data_realizacao')


def _descartar_campos_de_recebimento(data) -> None:
    """Remove do payload os campos crus de recebimento.

    O estado recebido/previsto só muda pela caixa `realizada` na criação (com trava
    de data) ou pelos endpoints de liquidar/desfazer, nunca por escrita direta.

    Args:
        data: Cópia mutável do payload.
    """
    for campo in CAMPOS_DE_RECEBIMENTO:
        data.pop(campo, None)


def _aplicar_recebimento_na_criacao(data) -> str | None:
    """Traduz o `realizada` do formulário de receita para os campos do modelo.

    É a única porta para criar receita já recebida: `transacao_realizada` e
    `data_realizacao` crus no payload são descartados, para que nenhum cliente
    contorne a trava de data. A data de recebimento é a própria `data_prevista`.

    Recusa receita recorrente (a regra gera ocorrências futuras, que não podem
    nascer recebidas) e data futura — receita futura marcada como recebida põe
    no saldo dinheiro que ainda não entrou.

    Args:
        data: Cópia mutável do payload, já com `data_prevista` mapeada.

    Returns:
        Mensagem de erro para o campo `realizada`, ou None se o payload é válido.
    """
    _descartar_campos_de_recebimento(data)

    try:
        realizada = serializers.BooleanField().to_internal_value(data.pop('realizada', False))
    except serializers.ValidationError:
        return "Informe verdadeiro ou falso."
    if not realizada:
        return None

    if data.get('tipo') == 'recorrente':
        return (
            "Receita recorrente não pode ser lançada como recebida; "
            "marque cada ocorrência ao receber."
        )

    data_recebimento = parse_date(str(data.get('data_prevista') or ''))
    if data_recebimento is None:
        # Sem data válida o serializer recusa com a mensagem do próprio campo
        return None
    if data_recebimento > timezone.localdate():
        return "Receita com data futura não pode ser lançada como recebida."

    data['transacao_realizada'] = True
    data['data_realizacao'] = data_recebimento.isoformat()
    return None


class ReceitasViewSet(viewsets.ModelViewSet):
    """ViewSet especializado no gerenciamento de Receitas (Contas a Receber).

    Controla lançamentos de entrada financeira do usuário, filtrados por período mensal.
    """
    serializer_class = ReceitasAPISerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Filtra as receitas do usuário logado no período especificado de mês e ano.

        Antes de filtrar, estende a geração de ocorrências de receitas recorrentes
        ativas do usuário caso o período pedido ultrapasse o horizonte já gerado.

        Returns:
            QuerySet: Receitas filtradas do usuário.
        """
        queryset = Conta.objects.filter(
            usuario=self.request.user,
            tipo=Conta.TIPO_RECEITA
        )

        # Se for uma ação de detalhe (detalhar, editar, deletar), não filtra por mês/ano
        if self.action in ['retrieve', 'update', 'partial_update', 'destroy']:
            return queryset.order_by('-data_prevista')

        from django.utils import timezone
        from core.services.recorrencia_service import estender_horizonte_se_necessario

        mes = self.request.query_params.get('mes')
        ano = self.request.query_params.get('ano')

        # Estende o horizonte de ocorrências recorrentes sempre a partir do mês/ano
        # atuais (ou do período pedido, se informado), independentemente de filtrar o queryset.
        today = timezone.localdate()
        try:
            horizonte_mes = int(mes) if mes else today.month
            horizonte_ano = int(ano) if ano else today.year
            estender_horizonte_se_necessario(self.request.user, horizonte_mes, horizonte_ano)
        except (ValueError, TypeError):
            pass

        # Mês/ano são opcionais: se não informados, retorna o histórico completo do usuário
        if mes and ano:
            try:
                queryset = queryset.filter(data_prevista__month=int(mes), data_prevista__year=int(ano))
            except (ValueError, TypeError):
                pass

        return queryset.order_by('-data_prevista')

    def perform_create(self, serializer):
        """Salva a associação do usuário logado ao criar a receita."""
        serializer.save(usuario=self.request.user)

    def perform_update(self, serializer):
        """Salva o usuário autenticado na receita atualizada."""
        serializer.save(usuario=self.request.user)

    def create(self, request, *args, **kwargs) -> Response:
        """Customiza a criação mapeando a data de recebimento e resolvendo a categoria.

        Quando `tipo == 'recorrente'`, cria uma `LancamentoRecorrente` e gera suas
        ocorrências iniciais em vez de uma `Conta` avulsa.

        Returns:
            Response: Receita criada serializada.
        """
        data = request.data.copy()

        # 1. Map data_recebimento -> data_prevista
        if 'data_recebimento' in data:
            data['data_prevista'] = data['data_recebimento']

        erro_recebimento = _aplicar_recebimento_na_criacao(data)
        if erro_recebimento:
            return Response({"realizada": [erro_recebimento]}, status=status.HTTP_400_BAD_REQUEST)

        # 2. Resolve or create category name string
        categoria_obj = None
        categoria_nome = data.get('categoria')
        if categoria_nome:
            categoria_obj = resolver_categoria_por_nome(request.user, categoria_nome, Categoria.TIPO_RECEITA)
            data['categoria'] = categoria_obj.id

        if data.get('tipo') == 'recorrente':
            from core.services.recorrencia_service import criar_regra_e_gerar
            from datetime import datetime

            frequencia = data.get('recorrencia')
            if not frequencia:
                return Response(
                    {"recorrencia": "Obrigatório quando tipo='recorrente'."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            data_inicio = datetime.strptime(data['data_prevista'], "%Y-%m-%d").date()
            data_fim = (
                datetime.strptime(data['data_fim'], "%Y-%m-%d").date()
                if data.get('data_fim') else None
            )
            regra, primeira_ocorrencia = criar_regra_e_gerar(
                usuario=request.user,
                descricao=data.get('descricao', ''),
                categoria=categoria_obj,
                valor=Decimal(str(data['valor'])),
                frequencia=frequencia,
                data_inicio=data_inicio,
                data_fim=data_fim,
            )
            response_serializer = ReceitasAPISerializer(primeira_ocorrencia, context={'request': request})
            return Response(response_serializer.data, status=status.HTTP_201_CREATED)

        # 3. Enforce tipo = Receita
        data['tipo'] = Conta.TIPO_RECEITA

        # Validate using standard serializer
        serializer = ContaSerializer(data=data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)

        response_serializer = ReceitasAPISerializer(serializer.instance, context={'request': request})
        headers = self.get_success_headers(serializer.data)
        return Response(response_serializer.data, status=status.HTTP_201_CREATED, headers=headers)

    def update(self, request, *args, **kwargs) -> Response:
        """Customiza a atualização mapeando categoria pelo nome e data de recebimento.

        Quando `tipo == 'recorrente'`, atualiza (ou cria) a `LancamentoRecorrente`
        vinculada e propaga os novos valores para ocorrências futuras não
        realizadas, sem afetar histórico já liquidado.

        Returns:
            Response: Receita atualizada serializada.
        """
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        data = request.data.copy()

        # 1. Map data_recebimento -> data_prevista
        if 'data_recebimento' in data:
            data['data_prevista'] = data['data_recebimento']

        # Na edição o recebimento só muda por liquidar/desfazer (ver docs/contas.md)
        _descartar_campos_de_recebimento(data)

        # 2. Resolve or create category name string
        categoria_obj = None
        categoria_nome = data.get('categoria')
        if categoria_nome:
            categoria_obj = resolver_categoria_por_nome(request.user, categoria_nome, Categoria.TIPO_RECEITA)
            data['categoria'] = categoria_obj.id

        # 3. Enforce tipo = Receita
        data['tipo'] = Conta.TIPO_RECEITA

        # Validate using standard serializer
        serializer = ContaSerializer(instance, data=data, partial=partial, context={'request': request})
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)

        if request.data.get('tipo') == 'recorrente':
            from core.services.recorrencia_service import propagar_edicao
            from datetime import datetime

            frequencia = request.data.get('recorrencia')
            data_fim = (
                datetime.strptime(request.data['data_fim'], "%Y-%m-%d").date()
                if request.data.get('data_fim') else None
            )
            if instance.recorrencia_id:
                campos = {"valor": serializer.instance.valor, "descricao": serializer.instance.descricao,
                          "categoria": categoria_obj}
                if frequencia:
                    campos["frequencia"] = frequencia
                campos["data_fim"] = data_fim
                propagar_edicao(instance.recorrencia, **campos)
            elif frequencia:
                from core.models import LancamentoRecorrente
                from core.services.recorrencia_service import gerar_ocorrencias, HORIZONTE_PADRAO_MESES
                from dateutil.relativedelta import relativedelta

                regra = LancamentoRecorrente.objects.create(
                    usuario=request.user,
                    descricao=serializer.instance.descricao,
                    categoria=categoria_obj,
                    valor=serializer.instance.valor,
                    frequencia=frequencia,
                    data_inicio=serializer.instance.data_prevista,
                    data_fim=data_fim,
                )
                # Vincula esta ocorrência já existente ANTES de gerar as futuras,
                # para que `gerar_ocorrencias` a reconheça e não crie uma duplicata
                # na mesma data_inicio.
                serializer.instance.recorrencia = regra
                serializer.instance.save(update_fields=["recorrencia"])
                horizonte = regra.data_inicio + relativedelta(months=HORIZONTE_PADRAO_MESES)
                gerar_ocorrencias(regra, horizonte)

        response_serializer = ReceitasAPISerializer(serializer.instance, context={'request': request})
        return Response(response_serializer.data, status=status.HTTP_200_OK)


class ComprasCartaoViewSet(viewsets.ModelViewSet):
    """ViewSet para gestão completa de compras individuais de cartão de crédito.

    Filtra apenas lançamentos de despesas vinculadas a cartão (eh_fatura_cartao=False
    e cartao is not null). Impede edição ou exclusão de compras que pertencem a faturas
    já liquidadas. O signal `post_save`/`post_delete` cuida automaticamente da
    consolidação da fatura em Contas a Pagar.
    """
    serializer_class = ComprasCartaoAPISerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Retorna compras individuais do usuário filtrando opcionalmente por cartão e período.

        Query Params:
            cartao_uuid (str, optional): UUID do cartão para filtrar.
            mes (int, optional): Mês de referência (data_prevista).
            ano (int, optional): Ano de referência (data_prevista).

        Returns:
            QuerySet: Compras individuais de cartão do usuário.
        """
        queryset = Conta.objects.filter(
            usuario=self.request.user,
            tipo=Conta.TIPO_DESPESA,
            eh_fatura_cartao=False,
            cartao__isnull=False,
        ).select_related('cartao', 'categoria')

        # Detalhe, edição e exclusão não filtram por mês/ano
        if self.action in ['retrieve', 'update', 'partial_update', 'destroy']:
            return queryset.order_by('-data_compra', '-id')

        cartao_uuid = self.request.query_params.get('cartao_uuid')
        mes = self.request.query_params.get('mes')
        ano = self.request.query_params.get('ano')

        if cartao_uuid:
            queryset = queryset.filter(cartao__uuid=cartao_uuid)

        if mes or ano:
            try:
                if mes:
                    queryset = queryset.filter(data_prevista__month=int(mes))
                if ano:
                    queryset = queryset.filter(data_prevista__year=int(ano))
            except (ValueError, TypeError):
                pass

        return queryset.order_by('-data_compra', '-id')

    def _verificar_editavel(self, despesa: Conta) -> Response | None:
        """Verifica se a compra pode ser editada/excluída (fatura não paga).

        Returns:
            Response | None: Resposta de erro 403 se não editável, None se permitido.
        """
        from core.services.fatura_service import despesa_pode_ser_editada
        if not despesa_pode_ser_editada(despesa):
            return Response(
                {'detail': 'Esta compra pertence a uma fatura já paga e não pode ser alterada.'},
                status=status.HTTP_403_FORBIDDEN
            )
        return None

    def _preencher_data_prevista(self, data, request, instance=None) -> dict:
        """Calcula e preenche o campo data_prevista com base na data_compra e cartao."""
        if not data.get('data_prevista'):
            cartao_id = data.get('cartao') or (instance.cartao_id if instance else None)
            data_compra = data.get('data_compra') or (instance.data_compra if instance else None)
            if cartao_id and data_compra:
                try:
                    from core.models import CartaoCredito
                    from core.services.fatura_service import calcular_vencimento_fatura
                    import datetime
                    
                    cartao_obj = CartaoCredito.objects.get(id=cartao_id, usuario=request.user)
                    if isinstance(data_compra, str):
                        data_compra_date = datetime.datetime.strptime(data_compra, "%Y-%m-%d").date()
                    else:
                        data_compra_date = data_compra
                    
                    calculado = calcular_vencimento_fatura(
                        data_compra_date,
                        cartao_obj.dia_fechamento,
                        cartao_obj.dia_vencimento
                    )
                    data['data_prevista'] = calculado.strftime("%Y-%m-%d")
                except Exception:
                    data['data_prevista'] = data_compra.strftime("%Y-%m-%d") if hasattr(data_compra, 'strftime') else data_compra
            elif data_compra:
                data['data_prevista'] = data_compra.strftime("%Y-%m-%d") if hasattr(data_compra, 'strftime') else data_compra
        return data

    def perform_create(self, serializer):
        """Salva a compra associando ao usuário autenticado.

        Compras enviadas sem categoria nascem caracterizadas como gasto de cartão,
        para não aparecerem como "Sem categoria" nos painéis.
        """
        extras = {
            'usuario': self.request.user,
            'tipo': Conta.TIPO_DESPESA,
            'eh_fatura_cartao': False,
        }
        if not serializer.validated_data.get('categoria'):
            from core.services.fatura_service import obter_categoria_cartao
            extras['categoria'] = obter_categoria_cartao(self.request.user)

        serializer.save(**extras)

    def create(self, request, *args, **kwargs) -> Response:
        """Cria uma nova compra individual de cartão.

        Aceita `data_compra` e calcula automaticamente a `data_prevista` (vencimento)
        com base nas configurações do cartão selecionado. O signal sincroniza a fatura.

        Returns:
            Response: Compra criada serializada.
        """
        data = request.data.copy()
        data['tipo'] = Conta.TIPO_DESPESA
        data['eh_fatura_cartao'] = False

        # Preenche data_prevista antes da validação
        data = self._preencher_data_prevista(data, request)

        # Resolve categoria pelo nome se passada como string
        categoria_nome = data.get('categoria_nome') or data.get('categoria')
        if categoria_nome and isinstance(categoria_nome, str):
            cat_obj = resolver_categoria_por_nome(request.user, categoria_nome, Categoria.TIPO_DESPESA)
            data['categoria'] = cat_obj.id

        serializer = ContaSerializer(data=data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)

        response_serializer = ComprasCartaoAPISerializer(
            serializer.instance, context={'request': request}
        )
        headers = self.get_success_headers(serializer.data)
        return Response(response_serializer.data, status=status.HTTP_201_CREATED, headers=headers)

    def update(self, request, *args, **kwargs) -> Response:
        """Atualiza uma compra individual de cartão.

        Impede a edição se a fatura correspondente já estiver paga.

        Returns:
            Response: Compra atualizada serializada.
        """
        partial = kwargs.pop('partial', False)
        instance = self.get_object()

        erro = self._verificar_editavel(instance)
        if erro:
            return erro

        data = request.data.copy()
        data['tipo'] = Conta.TIPO_DESPESA
        data['eh_fatura_cartao'] = False

        # Preenche data_prevista antes da validação
        data = self._preencher_data_prevista(data, request, instance)

        # Resolve categoria pelo nome se passada como string
        categoria_nome = data.get('categoria_nome') or data.get('categoria')
        if categoria_nome and isinstance(categoria_nome, str):
            cat_obj = resolver_categoria_por_nome(request.user, categoria_nome, Categoria.TIPO_DESPESA)
            data['categoria'] = cat_obj.id

        serializer = ContaSerializer(
            instance, data=data, partial=partial, context={'request': request}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save(usuario=request.user)

        response_serializer = ComprasCartaoAPISerializer(
            serializer.instance, context={'request': request}
        )
        return Response(response_serializer.data, status=status.HTTP_200_OK)

    def destroy(self, request, *args, **kwargs) -> Response:
        """Exclui uma compra individual de cartão.

        Impede a exclusão se a fatura correspondente já estiver paga.
        O signal `post_delete` atualiza automaticamente o valor da fatura.

        Returns:
            Response: 204 No Content em caso de sucesso.
        """
        instance = self.get_object()

        erro = self._verificar_editavel(instance)
        if erro:
            return erro

        instance.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class TransacoesViewSet(viewsets.ReadOnlyModelViewSet):
    """ViewSet unificado para visualização do extrato de transações.

    Retorna transações liquidadas (despesas pagas) e entradas de receita ativas,
    ordenando por data de ocorrência real.
    """
    serializer_class = TransacaoAPISerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Retorna despesas pagas e receitas no mês e ano selecionados com anotação dinâmica.

        Returns:
            QuerySet: Lançamentos liquidados do usuário de competência/caixa.
        """
        # 1. Base queryset: exclude credit card invoices and filter by user
        queryset = Conta.objects.filter(
            usuario=self.request.user,
            eh_fatura_cartao=False
        )

        # 2. Exclude unpaid bills (only keep revenues OR paid bills)
        queryset = queryset.filter(
            Q(tipo=Conta.TIPO_RECEITA) | 
            Q(tipo=Conta.TIPO_DESPESA, transacao_realizada=True)
        )

        mes = self.request.query_params.get('mes')
        ano = self.request.query_params.get('ano')

        if not mes or not ano:
            from django.utils import timezone
            today = timezone.localdate()
            if not mes:
                mes = today.month
            if not ano:
                ano = today.year

        # 3. Annotate with dynamic transaction date (data_realizacao if paid, else data_prevista)
        queryset = queryset.annotate(
            data_transacao=Coalesce('data_realizacao', 'data_prevista')
        )

        try:
            mes = int(mes)
            ano = int(ano)
            # 4. Filter using the annotated dynamic transaction date
            queryset = queryset.filter(
                data_transacao__month=mes,
                data_transacao__year=ano
            )
        except (ValueError, TypeError):
            pass

        return queryset.order_by('-data_transacao', '-id')


class RelatoriosDREAPIView(APIView):
    """Emite o relatório de DRE (Demonstração do Resultado do Exercício).

    Emite agregados anuais consolidados contendo o somatório de receitas,
    despesas fixas e variáveis, rentabilidade e dividendos acumulados da carteira.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request) -> Response:
        """Calcula e formata os dados anuais da DRE.

        Returns:
            Response: Payload JSON estruturado com DRE anual de receitas, despesas e investimentos.
        """
        usuario = request.user
        ano = request.GET.get('ano')
        if not ano:
            ano = timezone.localdate().year
        else:
            try:
                ano = int(ano)
            except ValueError:
                ano = timezone.localdate().year

        # Receitas
        receitas_qs = Conta.objects.filter(
            usuario=usuario,
            tipo=Conta.TIPO_RECEITA,
            data_prevista__year=ano
        )
        total_receitas = receitas_qs.aggregate(total=Sum('valor'))['total'] or Decimal('0.00')

        # Despesas
        despesas_qs = Conta.objects.do_orcamento().filter(
            usuario=usuario,
            tipo=Conta.TIPO_DESPESA,
            data_prevista__year=ano,
            eh_fatura_cartao=False
        )
        despesas_fixas = despesas_qs.filter(cartao__isnull=True).aggregate(total=Sum('valor'))['total'] or Decimal('0.00')
        despesas_variaveis = despesas_qs.filter(cartao__isnull=False).aggregate(total=Sum('valor'))['total'] or Decimal('0.00')

        # Investimentos (Dividendos / Rentabilidade)
        dividendos = Decimal('0.00')
        rentabilidade = Decimal('0.00')
        try:
            from investimento.models import Transacao as InvTransacao
            dividendos = InvTransacao.objects.filter(
                usuario=usuario,
                tipo=InvTransacao.TIPO_DIVIDENDO,
                data__year=ano
            ).aggregate(total=Sum('valor_total'))['total'] or Decimal('0.00')

            from investimento.services.dashboard_service import DashboardInvestimentoService
            rentabilidade = DashboardInvestimentoService(usuario).rentabilidade_total()
        except Exception:
            # O relatório segue com investimentos zerados, mas a falha fica registrada
            logger.exception("Falha ao somar investimentos do relatório anual de %s.", ano)

        # Sazonalidade / Mapa de Calor de Gastos dos últimos 6 meses (26 semanas)
        import datetime
        hoje_dt = timezone.localdate()
        seis_meses_atras = hoje_dt - datetime.timedelta(days=180)
        
        gastos_qs = Conta.objects.do_orcamento().filter(
            usuario=usuario,
            tipo=Conta.TIPO_DESPESA,
            data_prevista__gte=seis_meses_atras,
            data_prevista__lte=hoje_dt
        )
        
        dias_semana_nomes = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]
        grid = {d: [0.0] * 26 for d in range(7)}
        semana_labels = []
        for w in range(26):
            semana_inicio = seis_meses_atras + datetime.timedelta(weeks=w)
            semana_labels.append(semana_inicio.strftime("%d/%m"))
            
        for gasto in gastos_qs:
            dt_gasto = gasto.data_prevista
            dias_diff = (dt_gasto - seis_meses_atras).days
            week_idx = dias_diff // 7
            if 0 <= week_idx < 26:
                day_idx = dt_gasto.weekday()
                grid[day_idx][week_idx] += float(gasto.valor)
                
        heatmap_series = []
        for d in range(7):
            data_points = []
            for w in range(26):
                data_points.append({
                    "x": semana_labels[w],
                    "y": round(grid[d][w], 2)
                })
            heatmap_series.append({
                "name": dias_semana_nomes[d],
                "data": data_points
            })

        payload = {
            "receitas": {
                "total_receitas": float(total_receitas),
                "deducoes": 0.0,
            },
            "despesas": {
                "despesas_fixas": float(despesas_fixas),
                "despesas_variaveis": float(despesas_variaveis),
                "total_despesas": float(despesas_fixas + despesas_variaveis),
            },
            "investimentos": {
                "dividendos": float(dividendos),
                "rentabilidade": float(rentabilidade),
            },
            "sazonalidade": {
                "series": heatmap_series
            }
        }
        return Response(payload, status=status.HTTP_200_OK)


class ExecutiveBIDashboardAPIView(APIView):
    """Endpoint unificado para o Dashboard Executivo / BI.

    Agrega o histórico patrimonial mensal dos últimos 12 meses, consolidando a liquidez 
    física (caixa acumulado) com a custódia de investimentos (avaliação a mercado),
    permitindo traçar a curva real de evolução do patrimônio líquido (Net Worth).
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request) -> Response:
        """Calcula e formata a série mensal e indicadores de saúde patrimonial do usuário.

        Returns:
            Response: Dicionário contendo labels de meses, séries de liquidez, custódia, DRE e KPIs.
        """
        from datetime import datetime
        from investimento.services.carteira_historico_service import CarteiraHistoricoService
        usuario = request.user
        
        # 1. Certifica que os snapshots de investimentos estão atualizados
        inv_service = CarteiraHistoricoService(usuario)
        inv_service.atualizar()
        
        # 2. Obtém a série mensal de investimentos filtrando pela quantidade de meses
        meses_param = request.GET.get('meses')
        if meses_param:
            if meses_param.lower() == 'all':
                meses_val = None
            else:
                try:
                    meses_val = int(meses_param)
                except ValueError:
                    meses_val = 12
        else:
            meses_val = 12

        series_inv = inv_service.series_mensal(meses=meses_val)
        # Todo o movimento em duas consultas; cada mês abaixo sai de somas em memória
        movimento = MovimentoExecutivo.do_usuario(usuario)
        
        # Se não houver histórico de investimentos, gera os últimos N meses com base em hoje
        if not series_inv:
            from dateutil.relativedelta import relativedelta
            hoje = timezone.localdate()
            series_inv = []
            limit_months = meses_val if meses_val is not None else 12
            for i in range(limit_months - 1, -1, -1):
                d = hoje - relativedelta(months=i)
                ultimo_dia_mes = calendar.monthrange(d.year, d.month)[1]
                series_inv.append({
                    "data": f"{d.year}-{d.month:02d}-{ultimo_dia_mes:02d}",
                    "patrimonio": 0.0,
                    "investido": 0.0
                })
        
        meses_labels = []
        liquidez_values = []
        custodia_values = []
        patrimonio_liquido_values = []
        
        meses_nomes_pt = [
            "", "Jan", "Fev", "Mar", "Abr", "Mai", "Jun", 
            "Jul", "Ago", "Set", "Out", "Nov", "Dez"
        ]
        
        for item in series_inv:
            dt_str = item["data"]
            dt = datetime.strptime(dt_str, "%Y-%m-%d").date()
            
            # Label ex: "Set/25"
            label = f"{meses_nomes_pt[dt.month]}/{str(dt.year)[2:]}"
            meses_labels.append(label)
            
            # Custódia (Investimento a mercado)
            custodia = float(item.get("patrimonio", 0))
            custodia_values.append(custodia)
            
            # Liquidez Física (Acumulado de caixa até este mês)
            liquidez = movimento.liquidez_ate(dt)
            liquidez_values.append(liquidez)
            
            # Patrimônio Líquido Real = Liquidez Física + Custódia
            patrimonio_liquido_values.append(liquidez + custodia)
            
        # Evolução mensal do patrimônio líquido
        evolucao_mensal = [0.0]
        for i in range(1, len(patrimonio_liquido_values)):
            evolucao_mensal.append(patrimonio_liquido_values[i] - patrimonio_liquido_values[i-1])
            
        # DRE resumida e aportes dos últimos 12 meses
        tabela_dre = []
        proventos_acumulados_series = []
        for item in series_inv:
            dt_str = item["data"]
            dt = datetime.strptime(dt_str, "%Y-%m-%d").date()
            label = f"{meses_nomes_pt[dt.month]}/{str(dt.year)[2:]}"
            
            # Receitas e despesas realizadas DE FATO dentro deste mês
            rec_mes = float(movimento.receitas.no_mes(dt))
            desp_mes = float(movimento.despesas.no_mes(dt))
            saldo_mes = rec_mes - desp_mes

            # Aportes líquidos e proventos do mês; o acumulado (snowball) vai até a data do ponto
            aportes_mes = float(movimento.compras.no_mes(dt)) - float(movimento.vendas.no_mes(dt))
            proventos_mes = float(movimento.proventos.no_mes(dt))
            proventos_acum_mes = float(movimento.proventos.ate(dt))

            proventos_acumulados_series.append(proventos_acum_mes)
            
            tabela_dre.append({
                "mes": label,
                "receitas": rec_mes,
                "despesas": desp_mes,
                "saldo": saldo_mes,
                "aportes": aportes_mes,
                "proventos": proventos_mes,
                "proventos_acumulados": proventos_acum_mes
            })
            
        # Métricas Consolidadas / KPIs
        total_liquidez = liquidez_values[-1] if liquidez_values else 0.0
        total_custodia = custodia_values[-1] if custodia_values else 0.0
        total_patrimonio_liquido = patrimonio_liquido_values[-1] if patrimonio_liquido_values else 0.0
        
        # Saving Rate médio
        saving_rates = []
        for row in tabela_dre:
            if row["receitas"] > 0:
                saving_rates.append((row["saldo"] / row["receitas"]) * 100.0)
        saving_rate_medio = sum(saving_rates) / len(saving_rates) if saving_rates else 0.0
        
        payload = {
            "meses": meses_labels,
            "liquidez": liquidez_values,
            "custodia": custodia_values,
            "patrimonio_liquido": patrimonio_liquido_values,
            "proventos_acumulados": proventos_acumulados_series,
            "evolucao_mensal": evolucao_mensal,
            "tabela_dre": tabela_dre[::-1],  # Mais recente primeiro para a tabela do UI
            "kpis": {
                "total_liquidez": total_liquidez,
                "total_custodia": total_custodia,
                "total_patrimonio_liquido": total_patrimonio_liquido,
                "saving_rate_medio": saving_rate_medio
            }
        }
        return Response(payload, status=status.HTTP_200_OK)



class MetaFinanceiraViewSet(viewsets.ModelViewSet):
    """ViewSet REST das metas financeiras do usuário autenticado.

    Cobre o CRUD das metas (padrão e personalizadas) e expõe duas ações extras:
    a geração/recálculo das metas padrão a partir do plano e o registro de
    aportes no histórico.
    """
    serializer_class = MetaFinanceiraSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """Retorna as metas do usuário autenticado com os aportes pré-carregados.

        Returns:
            QuerySet: Metas do usuário, ordenadas conforme o modelo.
        """
        return MetaFinanceira.objects.filter(
            usuario=self.request.user
        ).prefetch_related('aportes')

    def get_serializer_context(self):
        """Injeta as origens automáticas de progresso no contexto do serializador.

        Resolvidas uma vez por requisição: metas com `origem_acumulado` igual a
        'carteira' ou 'aportes_mes' leem o progresso daqui, e calcular isso por
        instância geraria uma consulta por meta.

        Returns:
            dict: Contexto padrão acrescido de `valores_externos`.
        """
        context = super().get_serializer_context()
        context['valores_externos'] = metas_service.valores_externos(self.request.user)
        return context

    def perform_create(self, serializer):
        """Salva a nova meta atribuindo o usuário autenticado."""
        serializer.save(usuario=self.request.user)

    @action(detail=False, methods=['post'], url_path='gerar-padrao')
    def gerar_padrao(self, request) -> Response:
        """Cria ou recalcula as quatro metas padrão derivadas do plano do usuário.

        A operação é idempotente e preserva o valor já acumulado em cada meta,
        de modo que ajustar a renda não apaga o progresso registrado.

        Args:
            request: Requisição autenticada, sem corpo obrigatório.

        Returns:
            Response: Lista das metas padrão atualizadas, ou 400 se o plano
            ainda não tiver renda e custo de vida preenchidos.
        """
        plano, _ = PlanoMetas.objects.get_or_create(usuario=request.user)

        if plano.renda_mensal is None or plano.custo_vida_mensal is None:
            return Response(
                {'detail': 'Informe a renda mensal e o custo de vida antes de gerar as metas.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        metas = metas_service.gerar_metas_padrao(request.user, plano)
        serializer = self.get_serializer(metas, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @action(detail=False, methods=['put'], url_path='multiplicadores')
    def multiplicadores(self, request) -> Response:
        """Ajusta de uma vez os multiplicadores das metas derivadas de uma base.

        Recebe um mapa de tipo da meta para o novo fator, por exemplo
        `{"patrimonio_renda": "150", "reserva_emergencia": "12"}`, e recalcula
        os valores-alvo correspondentes. Aplicado em transação para que uma
        entrada inválida não deixe metade dos multiplicadores atualizados.

        Returns:
            Response: Todas as metas do usuário já atualizadas, ou 400 com os
            erros por tipo de meta.
        """
        entradas = request.data or {}
        if not isinstance(entradas, dict) or not entradas:
            return Response(
                {'detail': 'Envie um mapa de tipo da meta para o multiplicador.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        metas = {m.tipo: m for m in self.get_queryset()}
        erros = {}
        pendentes = []

        for tipo, valor in entradas.items():
            meta = metas.get(tipo)
            if meta is None:
                erros[tipo] = 'Meta não encontrada.'
                continue
            if meta.base_calculo == MetaFinanceira.BASE_MANUAL:
                erros[tipo] = 'Esta meta usa valor manual e não tem multiplicador.'
                continue
            try:
                multiplicador = Decimal(str(valor))
            except (InvalidOperation, TypeError):
                erros[tipo] = 'Informe um número válido.'
                continue
            if multiplicador <= 0:
                erros[tipo] = 'O multiplicador deve ser maior que zero.'
                continue
            pendentes.append((meta, multiplicador))

        if erros:
            return Response(erros, status=status.HTTP_400_BAD_REQUEST)

        plano, _ = PlanoMetas.objects.get_or_create(usuario=request.user)
        with transaction.atomic():
            for meta, multiplicador in pendentes:
                meta.multiplicador = multiplicador
                meta.valor_alvo = metas_service.calcular_valor_alvo(
                    {'base_calculo': meta.base_calculo, 'multiplicador': multiplicador},
                    plano.renda_mensal,
                    plano.custo_vida_mensal,
                )
                meta.save(update_fields=['multiplicador', 'valor_alvo', 'atualizada_em'])

        serializer = self.get_serializer(self.get_queryset(), many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='aportes')
    def aportes(self, request, pk: str = None) -> Response:
        """Registra um aporte na meta e soma o valor no acumulado.

        Args:
            request: Requisição com `valor` e, opcionalmente, `data` e `observacao`.

        Returns:
            Response: A meta atualizada, já com o novo aporte no histórico.
        """
        meta = self.get_object()
        serializer = AporteMetaSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            serializer.save(meta=meta)
            # F() evita perder aportes concorrentes que outra requisição tenha somado.
            MetaFinanceira.objects.filter(pk=meta.pk).update(
                valor_acumulado=F('valor_acumulado') + serializer.validated_data['valor']
            )

        # Relê pelo queryset em vez de `refresh_from_db` para que o `prefetch`
        # dos aportes já inclua o registro recém-criado.
        meta = self.get_queryset().get(pk=meta.pk)
        return Response(self.get_serializer(meta).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['delete'], url_path=r'aportes/(?P<aporte_id>[^/.]+)')
    def remover_aporte(self, request, pk: str = None, aporte_id: str = None) -> Response:
        """Exclui um aporte e desconta o valor do acumulado da meta.

        Necessário para corrigir um lançamento errado: sem isso, um aporte
        digitado com o valor trocado ficaria somado para sempre.

        Returns:
            Response: A meta atualizada, ou 404 se o aporte não pertencer a ela.
        """
        meta = self.get_object()
        aporte = get_object_or_404(AporteMeta, pk=aporte_id, meta=meta)
        valor = aporte.valor

        with transaction.atomic():
            aporte.delete()
            # `Greatest` evita acumulado negativo caso o valor tenha sido
            # ajustado manualmente para baixo depois do aporte.
            MetaFinanceira.objects.filter(pk=meta.pk).update(
                valor_acumulado=Greatest(
                    F('valor_acumulado') - valor, Value(Decimal('0.00'))
                )
            )

        meta = self.get_queryset().get(pk=meta.pk)
        return Response(self.get_serializer(meta).data, status=status.HTTP_200_OK)


class PlanoMetasAPIView(APIView):
    """Endpoint da base de cálculo do planejamento de metas.

    Entrega os valores salvos pelo usuário junto das médias sugeridas pelos
    lançamentos já cadastrados, para que a tela possa oferecer o preenchimento
    automático sem sobrescrever o que foi digitado manualmente.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request) -> Response:
        """Retorna o plano salvo, as médias sugeridas e o gasto do mês corrente.

        Returns:
            Response: Payload com `plano`, `sugestoes` e `gasto_essencial_mes`.
        """
        plano, _ = PlanoMetas.objects.get_or_create(usuario=request.user)
        renda_media, custo_medio = metas_service.medias_mensais(
            request.user, plano.meses_referencia
        )

        return Response({
            'plano': PlanoMetasSerializer(plano).data,
            'sugestoes': {
                'renda_mensal': renda_media,
                'custo_vida_mensal': custo_medio,
                'meses': plano.meses_referencia,
            },
            'gasto_essencial_mes': metas_service.gasto_essencial_do_mes(request.user),
            'multiplicadores_padrao': metas_service.multiplicadores_padrao(),
        }, status=status.HTTP_200_OK)

    def put(self, request) -> Response:
        """Atualiza a base de cálculo do usuário.

        Returns:
            Response: O plano atualizado, ou 400 com os erros de validação.
        """
        plano, _ = PlanoMetas.objects.get_or_create(usuario=request.user)
        serializer = PlanoMetasSerializer(plano, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_200_OK)
