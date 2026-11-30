"""Cópia das despesas avulsas de um mês para os meses seguintes (ver docs/contas.md, "Copiar mês").

O usuário escolhe, no mês de origem, quais despesas copiar e até que mês. Para
cada despesa, o valor das cópias é o da origem, um valor digitado ou a média da
origem com lançamentos de meses anteriores que ele próprio aponta — não há
reconhecimento automático de "mesma conta". Em cada mês de destino a cópia cria
uma conta nova pendente ou, se o usuário apontou uma conta existente, atualiza
só o valor dela.

Ficam de fora, como origem e como alvo, despesas de cartão (compras e faturas) e
de evento; como origem, também as ocorrências de recorrência, que a própria regra
já projeta. A operação é tudo ou nada: qualquer item inválido aborta a cópia.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import transaction

from core.models import Conta
from core.services.fatura_service import add_months
from core.services.recorrencia_service import HORIZONTE_PADRAO_MESES
from core.signals import atualizar_config

MODO_ORIGEM = "origem"
MODO_MANUAL = "manual"
# Quantos meses anteriores à origem cada modo de média pode usar
MESES_ANTERIORES_POR_MEDIA = {"media2": 1, "media3": 2}
MODOS_VALOR = (MODO_ORIGEM, MODO_MANUAL, *MESES_ANTERIORES_POR_MEDIA)
CENTAVO = Decimal("0.01")
# Maior valor que cabe em Conta.valor (max_digits=12, decimal_places=2)
VALOR_MAXIMO = Decimal("9999999999.99")


class CopiaInvalida(Exception):
    """A cópia foi recusada; `erros` traz uma mensagem por problema encontrado."""

    def __init__(self, erros: Sequence[str]):
        self.erros = list(erros)
        super().__init__("; ".join(self.erros))


@dataclass(frozen=True)
class ItemCopia:
    """Uma despesa do mês de origem a copiar.

    Attributes:
        conta_id: Despesa de origem.
        modo_valor: "origem", "media2", "media3" ou "manual".
        valor_manual: Valor digitado, quando o modo é "manual".
        fontes_media: Despesas de meses anteriores que entram na média, uma por mês.
        substituicoes: Mês de destino ("AAAA-MM") → id da conta existente a atualizar.
        recriar: Meses em que a conta de `substituicoes` é excluída e uma cópia nova
            é criada no lugar, em vez de só ter o valor atualizado.
    """

    conta_id: int
    modo_valor: str = MODO_ORIGEM
    valor_manual: str | None = None
    fontes_media: Sequence[int] = ()
    substituicoes: Mapping[str, int] = field(default_factory=dict)
    recriar: Sequence[str] = ()


@dataclass(frozen=True)
class ResultadoCopia:
    """Quantas contas a cópia criou, atualizou e excluiu."""

    criadas: int
    substituidas: int
    excluidas: int


@dataclass(frozen=True)
class _Plano:
    """Item já validado: o valor, a conta escolhida em cada mês (None = criar) e os meses a recriar."""

    origem: Conta
    valor: Decimal
    alvos: Mapping[str, Conta | None]
    recriar: frozenset[str]


def chave_mes(dia: date) -> str:
    """Formata o mês de uma data como "AAAA-MM"."""
    return f"{dia.year:04d}-{dia.month:02d}"


def _primeiro_dia(dia: date) -> date:
    return dia.replace(day=1)


def _despesas_elegiveis(usuario):
    """Despesas do usuário que a cópia pode ler ou alterar: sem cartão e sem evento."""
    return Conta.objects.filter(
        usuario=usuario, tipo=Conta.TIPO_DESPESA,
        cartao__isnull=True, eh_fatura_cartao=False, evento__isnull=True,
    )


def _validar_periodo(origem: date, mes_final: date) -> list[str]:
    if mes_final <= origem:
        return ["O mês final precisa ser depois do mês de origem."]
    if mes_final > add_months(origem, HORIZONTE_PADRAO_MESES):
        return [f"O mês final pode ser no máximo {HORIZONTE_PADRAO_MESES} meses depois da origem."]
    return []


def _quantidade_meses(origem: date, mes_final: date) -> int:
    return (mes_final.year - origem.year) * 12 + mes_final.month - origem.month


def _valor_manual(item: ItemCopia, rotulo: str, erros: list[str]) -> Decimal | None:
    try:
        valor = Decimal(str(item.valor_manual).strip()).quantize(CENTAVO, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        valor = None
    if valor is None or not valor.is_finite() or valor <= 0 or valor > VALOR_MAXIMO:
        erros.append(f"{rotulo}: informe um valor manual maior que zero e até {VALOR_MAXIMO}.")
        return None
    return valor


def _valor_medio(item: ItemCopia, origem: Conta, usuario, rotulo: str, erros: list[str]) -> Decimal | None:
    """Média da origem com as fontes escolhidas; cada fonte num mês distinto da janela."""
    mes_origem = _primeiro_dia(origem.data_prevista)
    inicio_janela = add_months(mes_origem, -MESES_ANTERIORES_POR_MEDIA[item.modo_valor])
    fontes = list(_despesas_elegiveis(usuario).filter(id__in=item.fontes_media))

    if len(fontes) != len(set(item.fontes_media)):
        erros.append(f"{rotulo}: um dos lançamentos escolhidos para a média não foi encontrado.")
        return None
    meses = [_primeiro_dia(f.data_prevista) for f in fontes]
    if any(not (inicio_janela <= mes < mes_origem) for mes in meses):
        erros.append(f"{rotulo}: os lançamentos da média precisam ser dos meses anteriores escolhidos.")
        return None
    if len(set(meses)) != len(meses):
        erros.append(f"{rotulo}: escolha no máximo um lançamento por mês para a média.")
        return None

    valores = [origem.valor, *(f.valor for f in fontes)]
    return (sum(valores) / len(valores)).quantize(CENTAVO, rounding=ROUND_HALF_UP)


def _resolver_valor(item: ItemCopia, origem: Conta, usuario, rotulo: str, erros: list[str]) -> Decimal | None:
    if item.modo_valor == MODO_ORIGEM:
        return origem.valor
    if item.modo_valor == MODO_MANUAL:
        return _valor_manual(item, rotulo, erros)
    return _valor_medio(item, origem, usuario, rotulo, erros)


def _validar_origem(conta: Conta | None, mes_origem: date, item: ItemCopia, erros: list[str]) -> bool:
    if conta is None:
        erros.append(f"Conta {item.conta_id}: não encontrada entre as despesas copiáveis.")
        return False
    rotulo = f'"{conta.descricao}"'
    if conta.recorrencia_id:
        erros.append(f"{rotulo}: já é recorrente; a própria regra gera os próximos meses.")
        return False
    if _primeiro_dia(conta.data_prevista) != mes_origem:
        erros.append(f"{rotulo}: não pertence ao mês de origem.")
        return False
    if item.modo_valor not in MODOS_VALOR:
        erros.append(f"{rotulo}: modo de valor desconhecido ({item.modo_valor}).")
        return False
    return True


def _resolver_alvos(item, rotulo, chaves, alvos_por_id, usados, erros) -> dict[str, Conta | None]:
    """Mapeia cada mês de destino para a conta a atualizar (None = criar), validando as escolhas."""
    for chave in item.substituicoes:
        if chave not in chaves:
            erros.append(f"{rotulo}: {chave} não é um dos meses de destino.")

    alvos = {}
    for chave in chaves:
        alvo_id = item.substituicoes.get(chave)
        alvo = alvos_por_id.get(alvo_id) if alvo_id else None
        if alvo_id and (alvo is None or alvo.transacao_realizada or chave_mes(alvo.data_prevista) != chave):
            erros.append(f"{rotulo}: a conta escolhida para substituir em {chave} não pode ser alterada.")
        elif alvo_id in usados:
            erros.append(f"{rotulo}: a conta escolhida em {chave} já foi escolhida por outro item.")
        elif alvo_id:
            usados.add(alvo_id)
        alvos[chave] = alvo
    return alvos


def _validar_recriar(item: ItemCopia, rotulo: str, alvos: Mapping[str, Conta | None], erros: list[str]) -> None:
    """Recriar exige uma conta escolhida no mês, e nunca vale para ocorrência de recorrência."""
    for chave in item.recriar:
        alvo = alvos.get(chave)
        if alvo is None:
            erros.append(f"{rotulo}: para excluir e recriar em {chave}, escolha a conta existente.")
        elif alvo.recorrencia_id:
            erros.append(f'{rotulo}: "{alvo.descricao}" é recorrente; só é possível atualizar o valor.')


def _validar_exclusoes(ids, contas_por_id, chaves, usados, erros) -> list[Conta]:
    """Contas já lançadas a excluir: pendentes, avulsas, nos meses de destino e fora de `substituicoes`."""
    exclusoes = []
    for conta_id in dict.fromkeys(ids):
        conta = contas_por_id.get(conta_id)
        if conta is None or conta.transacao_realizada or conta.recorrencia_id:
            erros.append(f"Conta {conta_id}: não pode ser excluída (paga, recorrente, de cartão ou de evento).")
        elif chave_mes(conta.data_prevista) not in chaves:
            erros.append(f'"{conta.descricao}": não está em um dos meses de destino.')
        elif conta_id in usados:
            erros.append(f'"{conta.descricao}": está escolhida em "Substitui" e não pode ser excluída também.')
        else:
            exclusoes.append(conta)
    return exclusoes


def _planejar(usuario, mes_origem, chaves, itens, excluir) -> tuple[list[_Plano], list[Conta]]:
    """Valida itens e exclusões e devolve o plano; levanta CopiaInvalida com todos os erros."""
    ids = [item.conta_id for item in itens]
    erros = [] if len(ids) == len(set(ids)) else ["A mesma conta de origem aparece mais de uma vez."]
    origens = _despesas_elegiveis(usuario).in_bulk(ids)
    alvo_ids = [i for item in itens for i in item.substituicoes.values() if i]
    # Trava alvos e exclusões: uma conta paga entre a prévia e a confirmação precisa ser vista aqui
    alvos_por_id = _despesas_elegiveis(usuario).select_for_update().in_bulk([*alvo_ids, *excluir])

    planos, usados = [], set()
    for item in itens:
        origem = origens.get(item.conta_id)
        if not _validar_origem(origem, mes_origem, item, erros):
            continue
        rotulo = f'"{origem.descricao}"'
        valor = _resolver_valor(item, origem, usuario, rotulo, erros)
        alvos = _resolver_alvos(item, rotulo, chaves, alvos_por_id, usados, erros)
        _validar_recriar(item, rotulo, alvos, erros)
        if valor is not None:
            planos.append(_Plano(origem=origem, valor=valor, alvos=alvos, recriar=frozenset(item.recriar)))
    exclusoes = _validar_exclusoes(excluir, alvos_por_id, set(chaves), usados, erros)

    if erros:
        raise CopiaInvalida(erros)
    return planos, exclusoes


def _executar(usuario, quantidade_meses: int, planos: list[_Plano], exclusoes: list[Conta]) -> ResultadoCopia:
    for conta in exclusoes:
        conta.delete()
    novas, substituidas, excluidas = [], 0, len(exclusoes)
    for plano in planos:
        for deslocamento in range(1, quantidade_meses + 1):
            vencimento = add_months(plano.origem.data_prevista, deslocamento)
            chave = chave_mes(vencimento)
            alvo = plano.alvos[chave]
            if alvo is not None and chave in plano.recriar:
                alvo.delete()
                excluidas += 1
            elif alvo is not None:
                alvo.valor = plano.valor
                alvo.save(update_fields=["valor", "atualizada_em"])
                substituidas += 1
                continue
            novas.append(Conta(
                usuario=usuario, tipo=Conta.TIPO_DESPESA, descricao=plano.origem.descricao,
                categoria=plano.origem.categoria, valor=plano.valor, data_prevista=vencimento,
            ))

    if novas:
        Conta.objects.bulk_create(novas)
        # bulk_create não dispara o post_save que marca a última modificação do usuário
        atualizar_config(usuario)
    return ResultadoCopia(criadas=len(novas), substituidas=substituidas, excluidas=excluidas)


def _ler_mes(texto, campo: str) -> date:
    try:
        ano, mes = str(texto).split("-")
        return date(int(ano), int(mes), 1)
    except (ValueError, TypeError) as exc:
        raise CopiaInvalida([f"{campo}: use o formato AAAA-MM."]) from exc


def _ler_item(bruto, posicao: int) -> ItemCopia:
    erro = CopiaInvalida([f"Item {posicao}: formato inválido."])
    if not isinstance(bruto, dict):
        raise erro
    fontes = bruto.get("fontes_media") or []
    substituicoes = bruto.get("substituicoes") or {}
    recriar = bruto.get("recriar") or []
    if not isinstance(fontes, list) or not isinstance(substituicoes, dict) or not isinstance(recriar, list):
        raise erro
    try:
        return ItemCopia(
            conta_id=int(bruto["conta_id"]),
            modo_valor=str(bruto.get("modo_valor") or MODO_ORIGEM),
            valor_manual=bruto.get("valor_manual"),
            fontes_media=tuple(int(i) for i in fontes),
            substituicoes={str(k): int(v) for k, v in substituicoes.items() if v is not None},
            recriar=tuple(str(mes) for mes in recriar),
        )
    except (KeyError, ValueError, TypeError) as exc:
        raise erro from exc


def _ler_ids(valor, campo: str) -> tuple[int, ...]:
    erro = CopiaInvalida([f"{campo}: envie uma lista de ids."])
    if not isinstance(valor, list):
        raise erro
    try:
        return tuple(int(i) for i in valor)
    except (ValueError, TypeError) as exc:
        raise erro from exc


def interpretar_payload(dados) -> dict:
    """Converte o corpo da requisição nos argumentos nomeados de `copiar_contas`.

    Formato: {"origem": "AAAA-MM", "mes_final": "AAAA-MM", "excluir"?: [id], "itens": [{"conta_id",
    "modo_valor"?, "valor_manual"?, "fontes_media"?: [id], "substituicoes"?: {"AAAA-MM": id|null},
    "recriar"?: ["AAAA-MM"]}]}

    Raises:
        CopiaInvalida: Corpo fora do formato.
    """
    itens = dados.get("itens")
    if not isinstance(itens, list):
        raise CopiaInvalida(["itens: envie uma lista."])
    return {
        "origem": _ler_mes(dados.get("origem"), "origem"),
        "mes_final": _ler_mes(dados.get("mes_final"), "mes_final"),
        "itens": [_ler_item(bruto, posicao) for posicao, bruto in enumerate(itens, 1)],
        "excluir": _ler_ids(dados.get("excluir") or [], "excluir"),
    }


def copiar_contas(
    usuario, origem: date, mes_final: date, itens: Sequence[ItemCopia], excluir: Sequence[int] = (),
) -> ResultadoCopia:
    """Copia as despesas escolhidas do mês de origem para cada mês até o mês final.

    Args:
        usuario: Dono das contas.
        origem: Qualquer dia do mês de origem.
        mes_final: Qualquer dia do último mês de destino (inclusive).
        itens: Despesas a copiar e como calcular o valor de cada uma.
        excluir: Contas já lançadas nos meses de destino a excluir antes de criar as cópias.

    Returns:
        ResultadoCopia: Totais de contas criadas, atualizadas e excluídas.

    Raises:
        CopiaInvalida: Período ou algum item inválido; nada é gravado.
    """
    mes_origem, ultimo_mes = _primeiro_dia(origem), _primeiro_dia(mes_final)
    erros = _validar_periodo(mes_origem, ultimo_mes)
    if not itens:
        erros.append("Escolha ao menos uma conta para copiar.")
    if erros:
        raise CopiaInvalida(erros)

    quantidade = _quantidade_meses(mes_origem, ultimo_mes)
    chaves = [chave_mes(add_months(mes_origem, i)) for i in range(1, quantidade + 1)]
    with transaction.atomic():
        planos, exclusoes = _planejar(usuario, mes_origem, chaves, itens, excluir)
        return _executar(usuario, quantidade, planos, exclusoes)
