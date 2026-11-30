"""
Serializadores do Django REST Framework para o Módulo Core.

Traduz e valida os payloads trafegados entre o cliente React e os modelos relacionais
PostgreSQL, aplicando lógica sob medida de cálculo de faturas de cartão de crédito
e formatação de datas de vencimento.
"""

from django.db.models import Sum
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from .models import (
    AporteMeta,
    Categoria,
    Conta,
    CartaoCredito,
    Evento,
    ExtratoImportado,
    LinhaExtrato,
    MetaFinanceira,
    PlanoMetas,
)

class CategoriaSerializer(serializers.ModelSerializer):
    """Serializador do modelo Categoria do Django REST Framework.

    Responsável por serializar e desserializar registros de Categoria financeira,
    aplicando controle de apenas-leitura em metadados gerados pelo sistema.
    """
    class Meta:
        model = Categoria
        fields = ['id', 'uuid', 'nome', 'tipo', 'is_default', 'criada_em', 'atualizada_em']
        read_only_fields = ['id', 'uuid', 'is_default', 'criada_em', 'atualizada_em']


class CartaoCreditoSerializer(serializers.ModelSerializer):
    """Serializador padrão do modelo CartaoCredito.

    Garante o mapeamento dos campos básicos do cartão, como limite, dia de
    fechamento, vencimento de faturas e integridade dos UUIDs.
    """
    class Meta:
        model = CartaoCredito
        fields = [
            'id', 'uuid', 'nome', 'bandeira', 'ultimos_digitos', 
            'limite', 'dia_fechamento', 'dia_vencimento', 'ativo', 
            'criada_em', 'atualizada_em'
        ]
        read_only_fields = ['id', 'uuid', 'criada_em', 'atualizada_em']


class EventoSerializer(serializers.ModelSerializer):
    """Serializador do modelo Evento (viagens, reformas, etc)."""
    total_gasto = serializers.SerializerMethodField()
    total_previsto = serializers.SerializerMethodField()
    saldo_restante = serializers.SerializerMethodField()
    qtd_lancamentos = serializers.SerializerMethodField()

    class Meta:
        model = Evento
        fields = [
            'id', 'uuid', 'nome', 'inicio', 'fim', 'orcamento',
            'fora_dos_relatorios', 'total_gasto', 'total_previsto',
            'saldo_restante', 'qtd_lancamentos', 'criada_em', 'atualizada_em'
        ]
        read_only_fields = ['id', 'uuid', 'criada_em', 'atualizada_em']

    def get_total_gasto(self, obj: Evento) -> float:
        """Total realizado (já pago) de despesas deste evento."""
        total = obj.contas.filter(tipo=Conta.TIPO_DESPESA, transacao_realizada=True).aggregate(
            t=Sum('valor')
        )['t'] or 0
        return float(total)

    def get_total_previsto(self, obj: Evento) -> float:
        """Total geral (pendente + realizado) de despesas deste evento."""
        total = obj.contas.filter(tipo=Conta.TIPO_DESPESA).aggregate(
            t=Sum('valor')
        )['t'] or 0
        return float(total)

    def get_saldo_restante(self, obj: Evento) -> float | None:
        """Saldo restante do orçamento (orcamento - total_previsto)."""
        if obj.orcamento is None:
            return None
        total = self.get_total_previsto(obj)
        return round(float(obj.orcamento) - total, 2)

    def get_qtd_lancamentos(self, obj: Evento) -> int:
        return obj.contas.count()


class ContaSerializer(serializers.ModelSerializer):
    """Serializador padrão do modelo Conta.

    Fornece aninhamento profundo opcional para categorias, cartões e eventos,
    além de calcular dinamicamente o status de atraso de lançamentos financeiros.
    """
    categoria_detalhe = CategoriaSerializer(source='categoria', read_only=True)
    cartao_detalhe = CartaoCreditoSerializer(source='cartao', read_only=True)
    evento_detalhe = EventoSerializer(source='evento', read_only=True)
    evento_nome = serializers.CharField(source='evento.nome', read_only=True, default=None)
    esta_atrasada = serializers.BooleanField(read_only=True)
    evento = serializers.PrimaryKeyRelatedField(
        queryset=Evento.objects.none(), required=False, allow_null=True
    )

    class Meta:
        model = Conta
        fields = [
            'id', 'uuid', 'tipo', 'descricao', 'valor', 'data_prevista',
            'transacao_realizada', 'data_realizacao', 'categoria', 
            'categoria_detalhe', 'cartao', 'cartao_detalhe', 
            'evento', 'evento_detalhe', 'evento_nome',
            'data_compra', 'eh_fatura_cartao', 'esta_atrasada',
            'criada_em', 'atualizada_em'
        ]
        read_only_fields = ['id', 'uuid', 'esta_atrasada', 'criada_em', 'atualizada_em']

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get('request')
        if request and hasattr(request, 'user') and request.user.is_authenticated:
            self.fields['evento'].queryset = Evento.objects.filter(usuario=request.user)

    def validate(self, attrs):
        evento = attrs.get('evento')
        cartao = attrs.get('cartao')
        tipo = attrs.get('tipo')

        if self.instance:
            if evento is None and 'evento' not in attrs:
                evento = self.instance.evento
            if cartao is None and 'cartao' not in attrs:
                cartao = self.instance.cartao
            if tipo is None and 'tipo' not in attrs:
                tipo = self.instance.tipo

        if evento:
            request = self.context.get('request')
            if request and hasattr(request, 'user') and evento.usuario_id != request.user.id:
                raise serializers.ValidationError(
                    {"evento": "O evento deve pertencer ao seu usuário."}
                )
            if cartao is not None:
                raise serializers.ValidationError(
                    {"evento": "Compras no cartão não podem ser vinculadas a eventos fora do orçamento."}
                )
            if tipo != Conta.TIPO_DESPESA:
                raise serializers.ValidationError(
                    {"evento": "Eventos só podem ser vinculados a despesas."}
                )

        return super().validate(attrs)


class ExtratoImportadoSerializer(serializers.ModelSerializer):
    """Serializador do lote ExtratoImportado.

    Agrega o detalhamento da contagem de linhas e metadados sobre o progresso
    do processamento de conciliação.
    """
    banco_display = serializers.CharField(source='get_banco_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    cartao_detalhe = CartaoCreditoSerializer(source='cartao', read_only=True)
    linhas_pendentes = serializers.SerializerMethodField()

    class Meta:
        model = ExtratoImportado
        fields = [
            'id', 'uuid', 'arquivo_nome', 'banco', 'banco_display',
            'status', 'status_display', 'linhas_encontradas', 'linhas_importadas',
            'erro_mensagem', 'data_vencimento', 'cartao', 'cartao_detalhe', 'linhas_pendentes',
            'criada_em', 'atualizada_em'
        ]
        read_only_fields = ['id', 'uuid', 'criada_em', 'atualizada_em']

    def get_linhas_pendentes(self, obj: ExtratoImportado) -> int:
        """Calcula o número de linhas de extrato que continuam pendentes de conciliação.

        Returns:
            int: Quantidade de linhas pendentes.
        """
        return obj.linhas.filter(status='pendente').count()


class LinhaExtratoSerializer(serializers.ModelSerializer):
    """Serializador do modelo LinhaExtrato.

    Fornece a representação serializada das linhas brutas lidas dos arquivos OFX,
    mapeando as contas vinculadas após a conciliação do usuário.
    """
    tipo_display = serializers.CharField(source='get_tipo_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    conta_vinculada_detalhe = ContaSerializer(source='conta_vinculada', read_only=True)

    class Meta:
        model = LinhaExtrato
        fields = [
            'id', 'uuid', 'extrato', 'data', 'descricao', 'valor',
            'tipo', 'tipo_display', 'status', 'status_display',
            'conta_vinculada', 'conta_vinculada_detalhe',
            'criada_em', 'atualizada_em'
        ]
        read_only_fields = ['id', 'uuid', 'criada_em', 'atualizada_em']


class CartaoCreditoAPISerializer(serializers.ModelSerializer):
    """Serializador otimizado sob medida para a tela de cartões do React.

    Injeta estatísticas agregadas de faturas abertas, histórico de compras recentes
    e campos dinâmicos de expiração do cartão de crédito.
    """
    fatura_atual = serializers.SerializerMethodField()
    compras_recentes = serializers.SerializerMethodField()
    final = serializers.CharField(source='ultimos_digitos', read_only=True)
    banco = serializers.CharField(source='nome', read_only=True)
    titular = serializers.SerializerMethodField()
    validade = serializers.SerializerMethodField()

    class Meta:
        model = CartaoCredito
        fields = [
            'id', 'uuid', 'nome', 'bandeira', 'final', 'banco',
            'limite', 'dia_fechamento', 'dia_vencimento', 'ativo',
            'fatura_atual', 'compras_recentes', 'titular', 'validade',
            'criada_em', 'atualizada_em'
        ]
        read_only_fields = ['id', 'uuid', 'criada_em', 'atualizada_em']

    def get_fatura_atual(self, obj: CartaoCredito) -> float:
        """Soma o valor total das despesas não pagas e não faturadas deste cartão.

        Returns:
            float: O valor acumulado da fatura em aberto.
        """
        from django.db.models import Sum
        usuario = self.context['request'].user
        # Fatura atual = sum of unpaid despesas (eh_fatura_cartao=False) on this card
        total = Conta.objects.filter(
            usuario=usuario,
            cartao=obj,
            eh_fatura_cartao=False,
            transacao_realizada=False
        ).aggregate(total=Sum('valor'))['total']
        return float(total) if total else 0.0

    def get_compras_recentes(self, obj: CartaoCredito) -> list[dict]:
        """Obtém as últimas 8 compras individuais efetuadas neste cartão de crédito.

        Returns:
            list[dict]: Lista de dicionários contendo dados simplificados das compras.
        """
        usuario = self.context['request'].user
        # Last 8 purchases on this card
        purchases = Conta.objects.filter(
            usuario=usuario,
            cartao=obj,
            eh_fatura_cartao=False
        ).select_related('categoria').order_by('-data_compra', '-id')[:8]
        
        compras_recentes = []
        for p in purchases:
            compras_recentes.append({
                'id': p.id,
                'descricao': p.descricao,
                'data': p.data_compra.strftime('%Y-%m-%d') if p.data_compra else p.data_prevista.strftime('%Y-%m-%d'),
                'valor': float(p.valor),
                'categoria': p.categoria.nome if p.categoria else 'default'
            })
        return compras_recentes

    def get_titular(self, obj: CartaoCredito) -> str:
        """Retorna o nome do titular do cartão (nome do usuário autenticado).

        Returns:
            str: Nome completo do usuário ou seu username.
        """
        user = self.context['request'].user
        return user.get_full_name() or user.username

    def get_validade(self, obj: CartaoCredito) -> str:
        """Gera uma string de validade dinâmica simulada no formato MM/AA.

        Returns:
            str: Data de validade fictícia para renderização visual.
        """
        from django.utils import timezone
        target_year = (timezone.now().year + 4) % 100
        return f"12/{target_year:02d}"


class ContasPagarAPISerializer(serializers.ModelSerializer):
    """Serializador customizado otimizado para a exibição de Despesas (Contas a Pagar).

    Mapeia os campos relacionais de categoria e vencimento para propriedades de
    interface amigáveis.
    """
    categoria = serializers.CharField(source='categoria.nome', read_only=True)
    pago = serializers.BooleanField(source='transacao_realizada', read_only=True)
    data_vencimento = serializers.DateField(source='data_prevista', read_only=True)
    qtd_compras_vinculadas = serializers.SerializerMethodField()
    evento = serializers.PrimaryKeyRelatedField(
        queryset=Evento.objects.none(), required=False, allow_null=True
    )
    evento_nome = serializers.CharField(source='evento.nome', read_only=True, default=None)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get('request')
        if request and hasattr(request, 'user') and request.user.is_authenticated:
            self.fields['evento'].queryset = Evento.objects.filter(usuario=request.user)

    class Meta:
        model = Conta
        fields = [
            'id', 'uuid', 'tipo', 'descricao', 'valor', 'data_vencimento',
            'pago', 'data_realizacao', 'categoria', 'cartao',
            'evento', 'evento_nome', 'recorrencia',
            'data_compra', 'eh_fatura_cartao', 'esta_atrasada',
            'qtd_compras_vinculadas', 'criada_em', 'atualizada_em'
        ]
        read_only_fields = ['id', 'uuid', 'recorrencia', 'esta_atrasada', 'criada_em', 'atualizada_em']

    def get_qtd_compras_vinculadas(self, obj) -> int:
        """Retorna quantas compras individuais do cartão pertencem a esta fatura.

        Usado pelo frontend para avisar, na confirmação de exclusão, quantos
        lançamentos serão removidos em cascata. Zero para despesas comuns.
        """
        if not obj.eh_fatura_cartao:
            return 0
        from core.services.fatura_service import compras_da_fatura
        return compras_da_fatura(obj).count()


class ReceitasAPISerializer(serializers.ModelSerializer):
    """Serializador customizado otimizado para a exibição de Receitas.

    Facilita a visualização do estado de liquidação e recebimento, além de
    refletir se a receita é uma ocorrência gerada por uma `LancamentoRecorrente`.
    """
    categoria = serializers.CharField(source='categoria.nome', read_only=True)
    realizada = serializers.BooleanField(source='transacao_realizada', read_only=True)
    data_recebimento = serializers.DateField(source='data_prevista', read_only=True)
    tipo = serializers.SerializerMethodField()
    recorrencia = serializers.SerializerMethodField()
    data_fim = serializers.SerializerMethodField()

    class Meta:
        model = Conta
        fields = [
            'id', 'uuid', 'tipo', 'descricao', 'valor', 'data_recebimento',
            'realizada', 'data_realizacao', 'categoria', 'cartao',
            'eh_fatura_cartao', 'esta_atrasada', 'recorrencia', 'data_fim',
            'criada_em', 'atualizada_em'
        ]
        read_only_fields = ['id', 'uuid', 'esta_atrasada', 'criada_em', 'atualizada_em']

    def get_tipo(self, obj) -> str:
        """Retorna 'recorrente' se esta ocorrência pertence a uma LancamentoRecorrente ativa."""
        return 'recorrente' if obj.recorrencia_id else 'unica'

    def get_recorrencia(self, obj) -> str | None:
        """Retorna a frequência da regra de recorrência, se houver."""
        return obj.recorrencia.frequencia if obj.recorrencia_id else None

    def get_data_fim(self, obj) -> str | None:
        """Retorna a data limite da regra de recorrência, se houver."""
        if obj.recorrencia_id and obj.recorrencia.data_fim:
            return obj.recorrencia.data_fim.isoformat()
        return None


class TransacaoAPISerializer(serializers.ModelSerializer):
    """Serializador unificado de transações para o extrato geral.

    Combina despesas e receitas sob termos genéricos de 'entrada' e 'saida',
    calculando a data da transação com base no fluxo de caixa real ou competência.
    """
    categoria = serializers.CharField(source='categoria.nome', read_only=True)
    tipo = serializers.SerializerMethodField()
    data = serializers.SerializerMethodField()
    evento = serializers.IntegerField(source='evento.id', read_only=True, default=None)
    evento_nome = serializers.CharField(source='evento.nome', read_only=True, default=None)

    class Meta:
        model = Conta
        fields = [
            'id', 'uuid', 'tipo', 'descricao', 'valor', 'data',
            'transacao_realizada', 'data_realizacao', 'categoria', 'cartao',
            'evento', 'evento_nome',
            'eh_fatura_cartao', 'criada_em', 'atualizada_em'
        ]
        read_only_fields = ['id', 'uuid', 'criada_em', 'atualizada_em']

    def get_tipo(self, obj: Conta) -> str:
        """Determina a direção da transação financeira ('entrada' ou 'saida').

        Returns:
            str: Direção da transação.
        """
        return 'entrada' if obj.tipo == Conta.TIPO_RECEITA else 'saida'

    def get_data(self, obj: Conta) -> str:
        """Calcula a data final de transação no formato ISO de forma segura.

        Returns:
            str: Data da transação em formato ISO 8601.
        """
        data_val = getattr(obj, 'data_transacao', None)
        if data_val is None:
            data_val = obj.data_realizacao if obj.transacao_realizada and obj.data_realizacao else obj.data_prevista
        return data_val.isoformat() if data_val else None


class ComprasCartaoAPISerializer(serializers.ModelSerializer):
    """Serializador para compras individuais de cartão de crédito.

    Expõe dados ricos para a tela de 'Compras Cartão', incluindo detalhes
    do cartão e da categoria, e a data de vencimento calculada automaticamente.
    """
    cartao_detalhe = serializers.SerializerMethodField()
    categoria_detalhe = serializers.SerializerMethodField()
    data_vencimento = serializers.DateField(source='data_prevista', read_only=True)
    pago = serializers.BooleanField(source='transacao_realizada', read_only=True)

    class Meta:
        model = Conta
        fields = [
            'id', 'uuid', 'descricao', 'valor',
            'data_compra', 'data_vencimento',
            'pago', 'data_realizacao',
            'cartao', 'cartao_detalhe',
            'categoria', 'categoria_detalhe',
            'eh_fatura_cartao', 'esta_atrasada',
            'criada_em', 'atualizada_em',
        ]
        read_only_fields = ['id', 'uuid', 'esta_atrasada', 'criada_em', 'atualizada_em']

    def get_cartao_detalhe(self, obj: Conta) -> dict | None:
        """Retorna os dados resumidos do cartão associado à compra.

        Returns:
            dict | None: Dados básicos do cartão ou None se não houver cartão.
        """
        if not obj.cartao:
            return None
        c = obj.cartao
        return {
            'id': c.id,
            'uuid': str(c.uuid),
            'nome': c.nome,
            'bandeira': c.bandeira,
            'final': c.ultimos_digitos,
        }

    def get_categoria_detalhe(self, obj: Conta) -> dict | None:
        """Retorna os dados resumidos da categoria associada à compra.

        Returns:
            dict | None: Dados básicos da categoria ou None se não houver categoria.
        """
        if not obj.categoria:
            return None
        return {
            'id': obj.categoria.id,
            'nome': obj.categoria.nome,
            'tipo': obj.categoria.tipo,
        }


class PlanoMetasSerializer(serializers.ModelSerializer):
    """Serializador da base de cálculo do planejamento de metas.

    Expõe a renda mensal e o custo de vida de referência que alimentam os
    múltiplos das metas padrão, além da preferência por valores automáticos.
    """

    class Meta:
        model = PlanoMetas
        fields = [
            'id', 'uuid', 'renda_mensal', 'custo_vida_mensal',
            'usar_valores_automaticos', 'meses_referencia',
            'criada_em', 'atualizada_em'
        ]
        read_only_fields = ['id', 'uuid', 'criada_em', 'atualizada_em']

    def validate_renda_mensal(self, value):
        """Rejeita renda negativa.

        Returns:
            Decimal | None: O próprio valor, quando válido.

        Raises:
            serializers.ValidationError: Se o valor for negativo.
        """
        if value is not None and value < 0:
            raise serializers.ValidationError("A renda mensal não pode ser negativa.")
        return value

    def validate_custo_vida_mensal(self, value):
        """Rejeita custo de vida negativo.

        Returns:
            Decimal | None: O próprio valor, quando válido.

        Raises:
            serializers.ValidationError: Se o valor for negativo.
        """
        if value is not None and value < 0:
            raise serializers.ValidationError("O custo de vida não pode ser negativo.")
        return value

    def validate_meses_referencia(self, value: int):
        """Mantém a janela da média entre 1 e 24 competências.

        Returns:
            int: O próprio valor, quando dentro do intervalo aceito.

        Raises:
            serializers.ValidationError: Se estiver fora do intervalo de 1 a 24.
        """
        if value is not None and not (1 <= value <= 24):
            raise serializers.ValidationError("Informe entre 1 e 24 meses de referência.")
        return value


class AporteMetaSerializer(serializers.ModelSerializer):
    """Serializador do histórico de aportes de uma meta.

    A vinculação com a meta é feita pela view (a partir da URL), portanto o
    campo `meta` não trafega no payload de escrita.
    """

    class Meta:
        model = AporteMeta
        fields = ['id', 'uuid', 'data', 'valor', 'observacao', 'criada_em', 'atualizada_em']
        read_only_fields = ['id', 'uuid', 'criada_em', 'atualizada_em']

    def validate_valor(self, value):
        """Garante que o aporte tenha valor positivo.

        Returns:
            Decimal: O próprio valor, quando válido.

        Raises:
            serializers.ValidationError: Se o valor não for maior que zero.
        """
        if value is None or value <= 0:
            raise serializers.ValidationError("O valor do aporte deve ser maior que zero.")
        return value


class MetaFinanceiraSerializer(serializers.ModelSerializer):
    """Serializador de metas financeiras de acúmulo e de teto mensal.

    Além dos campos persistidos, entrega o progresso já calculado e o histórico
    de aportes aninhado, evitando uma segunda requisição na tela de Metas.
    """

    progresso_percentual = serializers.SerializerMethodField()
    valor_restante = serializers.SerializerMethodField()
    valor_acumulado_efetivo = serializers.SerializerMethodField()
    tipo_display = serializers.CharField(source='get_tipo_display', read_only=True)
    natureza_display = serializers.CharField(source='get_natureza_display', read_only=True)
    base_calculo_display = serializers.CharField(source='get_base_calculo_display', read_only=True)
    origem_acumulado_display = serializers.CharField(
        source='get_origem_acumulado_display', read_only=True
    )
    aportes = AporteMetaSerializer(many=True, read_only=True)

    class Meta:
        model = MetaFinanceira
        fields = [
            'id', 'uuid', 'nome', 'tipo', 'tipo_display', 'natureza', 'natureza_display',
            'base_calculo', 'base_calculo_display', 'multiplicador', 'valor_alvo',
            'valor_acumulado', 'origem_acumulado', 'origem_acumulado_display',
            'valor_acumulado_efetivo', 'progresso_percentual', 'valor_restante', 'prazo',
            'concluida', 'ordem', 'observacao', 'aportes', 'criada_em', 'atualizada_em'
        ]
        read_only_fields = [
            'id', 'uuid', 'tipo_display', 'natureza_display', 'base_calculo_display',
            'origem_acumulado_display', 'valor_acumulado_efetivo', 'progresso_percentual',
            'valor_restante', 'aportes', 'criada_em', 'atualizada_em'
        ]

    @property
    def _valores_externos(self):
        """Origens automáticas de progresso, resolvidas uma vez por requisição.

        Returns:
            dict: Mapa origem -> valor vindo do contexto da view. Vazio quando o
            serializador roda fora dela (ex.: testes de unidade), caso em que
            toda meta cai no acumulado manual.
        """
        return self.context.get('valores_externos') or {}

    def get_valor_acumulado_efetivo(self, obj: MetaFinanceira) -> float:
        """Acúmulo considerado no progresso, já resolvida a origem.

        Returns:
            float: Valor de mercado da carteira ou total aportado no mês,
            conforme a origem; caso contrário, o acumulado informado manualmente.
        """
        return round(obj.acumulado_efetivo(self._valores_externos), 2)

    def get_progresso_percentual(self, obj: MetaFinanceira) -> float:
        """Percentual do alvo já atingido.

        Returns:
            float: Percentual atingido, arredondado em duas casas. Pode passar
            de 100 quando uma meta de teto é estourada.
        """
        return round(obj.progresso_percentual(self._valores_externos), 2)

    def get_valor_restante(self, obj: MetaFinanceira) -> float:
        """Quanto ainda falta para atingir o alvo.

        Returns:
            float: Diferença entre alvo e acumulado, com piso em zero.
        """
        return round(obj.valor_restante(self._valores_externos), 2)

    def validate_valor_alvo(self, value):
        """Garante um alvo positivo.

        Returns:
            Decimal: O próprio valor, quando válido.

        Raises:
            serializers.ValidationError: Se o alvo não for maior que zero.
        """
        if value is None or value <= 0:
            raise serializers.ValidationError("O valor-alvo deve ser maior que zero.")
        return value

    def validate_valor_acumulado(self, value):
        """Rejeita valor acumulado negativo.

        Returns:
            Decimal: O próprio valor, quando válido.

        Raises:
            serializers.ValidationError: Se o valor for negativo.
        """
        if value is not None and value < 0:
            raise serializers.ValidationError("O valor acumulado não pode ser negativo.")
        return value

    def validate(self, attrs: dict):
        """Exige multiplicador coerente quando o alvo é derivado de uma base.

        Metas com base `renda` ou `custo_vida` calculam o alvo a partir de um
        múltiplo; sem o multiplicador o recálculo silenciosamente zeraria o alvo.

        Returns:
            dict: Os mesmos campos, quando o conjunto é coerente.

        Raises:
            serializers.ValidationError: Se faltar multiplicador ou ele não for positivo.
        """
        base = attrs.get('base_calculo', getattr(self.instance, 'base_calculo', None))
        multiplicador = attrs.get('multiplicador', getattr(self.instance, 'multiplicador', None))

        if base in (MetaFinanceira.BASE_RENDA, MetaFinanceira.BASE_CUSTO_VIDA):
            if multiplicador is None:
                raise serializers.ValidationError({
                    'multiplicador': 'Informe o multiplicador quando a meta é derivada de uma base.'
                })
            if multiplicador <= 0:
                raise serializers.ValidationError({
                    'multiplicador': 'O multiplicador deve ser maior que zero.'
                })

            # O alvo de uma meta derivada é sempre base x multiplicador. Recalcular
            # aqui mantém o servidor como fonte da verdade: alterar o multiplicador
            # já reajusta o alvo, sem o cliente precisar refazer a conta.
            calculado = self._alvo_derivado(base, multiplicador)
            if calculado:
                attrs['valor_alvo'] = calculado

        return attrs

    def _alvo_derivado(self, base: str, multiplicador):
        """Calcula o valor-alvo a partir da base de cálculo do usuário.

        Args:
            base: Base escolhida ('renda' ou 'custo_vida').

        Returns:
            Decimal | None: Alvo calculado, ou None quando não há plano com a
            base preenchida — nesse caso o valor enviado é preservado.
        """
        from core.services.metas_service import calcular_valor_alvo

        request = self.context.get('request')
        if request is None:
            return None

        plano = PlanoMetas.objects.filter(usuario=request.user).first()
        if plano is None:
            return None

        calculado = calcular_valor_alvo(
            {'base_calculo': base, 'multiplicador': multiplicador},
            plano.renda_mensal,
            plano.custo_vida_mensal,
        )
        return calculado if calculado > 0 else None


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):

    """Serializador JWT que inclui dados básicos do usuário no payload do token.

    Adiciona o username como claim customizada no token de acesso decodificável pelo frontend.
    """
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        # Injetar username no payload do token JWT
        token['username'] = user.username
        return token

