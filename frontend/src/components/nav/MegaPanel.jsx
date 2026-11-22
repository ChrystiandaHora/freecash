/**
 * Painel full-width que desce da navbar (desktop).
 *
 * Puramente tipográfico: não lê `item.icon`, por decisão de design.
 *
 * Quatro detalhes estruturais sustentam a acessibilidade: é irmão de DOM do seu gatilho,
 * dentro do mesmo `<li>`, e **não** pode ser portalado — é a ordem do DOM que faz
 * Tab/Shift+Tab fluírem entre gatilho e links sem uma linha de JS; recebe `inert` quando
 * fechado, saindo da ordem de foco; fica sempre montado, porque `aria-controls` aponta
 * para ele e o A11Y.md proíbe referência ARIA órfã; e a altura é dirigida pelo conteúdo,
 * com teto em viewport — um `max-h` fixo cortaria links sob letter-spacing (SC 1.4.12).
 */
import { Link } from 'react-router-dom';
import { cn } from '../../lib/utils';
import { NavLinkList } from './NavLinkList';

/**
 * @param {Object} props
 * @param {{id: string, label: string, items: Array<Object>}} props.group - Grupo renderizado.
 * @param {Array<{id: string, label: string, items: Array<Object>}>} [props.secoes] - Com ele, o painel mostra uma coluna por grupo (o "Mais" da barra).
 * @param {boolean} props.isOpen - Se este painel está aberto.
 * @param {string} props.panelId - Id casado com o `aria-controls` do gatilho.
 * @param {string} props.triggerId - Id do gatilho.
 * @param {string | null} props.activePath - Caminho do item de menu ativo.
 * @param {(path: string) => void} props.onNavigate - Chamado ao clicar num link.
 * @param {() => void} props.onPointerEnter - Cancela o fechamento agendado (SC 1.4.13 "hoverable").
 * @param {() => void} props.onPointerLeave - Agenda o fechamento.
 * @param {(el: HTMLElement | null) => void} props.panelRef - Callback ref.
 */
export function MegaPanel({
  group,
  secoes,
  isOpen,
  panelId,
  triggerId,
  activePath,
  onNavigate,
  onPointerEnter,
  onPointerLeave,
  panelRef,
}) {
  return (
    <div
      id={panelId}
      ref={panelRef}
      inert={!isOpen}
      // SC 1.4.13 "hoverable": o painel NÃO pode desaparecer quando o ponteiro
      // entra nele. Não-negociável.
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      className={cn(
        'nav-panel absolute inset-x-0 top-full origin-top overflow-y-auto',
        'max-h-[min(70vh,32rem)] border-b border-border/60 bg-popover',
        'text-popover-foreground shadow-lg',
        'motion-safe:transition-[opacity,transform] motion-safe:duration-200 motion-safe:ease-out',
        isOpen
          ? 'pointer-events-auto translate-y-0 opacity-100'
          : 'pointer-events-none -translate-y-1 opacity-0'
      )}
    >
      {secoes ? (
        <PainelPorSecoes secoes={secoes} triggerId={triggerId} activePath={activePath} onNavigate={onNavigate} />
      ) : (
      <div className="mx-auto grid max-w-[1600px] gap-10 px-6 py-10 sm:grid-cols-2 lg:px-8">
        <NavLinkList
          labelId={`navlbl-${group.id}`}
          triggerId={triggerId}
          label="Ir para"
          items={group.items}
          activePath={activePath}
          onNavigate={onNavigate}
          columns={group.items.length > 5 ? 2 : 1}
        />
      </div>
      )}
    </div>
  );
}

/**
 * Painel do "Mais": uma coluna por grupo de tarefa, cada link com ícone e descrição.
 * Cada grupo é uma lista rotulada pelo seu título, para o leitor de tela anunciar
 * "Lançar, lista, 5 itens" ao entrar nela.
 */
function PainelPorSecoes({ secoes, triggerId, activePath, onNavigate }) {
  return (
    <div className="mx-auto grid max-w-[1600px] gap-x-6 gap-y-8 px-6 py-8 sm:grid-cols-2 lg:grid-cols-3 lg:px-8 xl:grid-cols-5">
      {secoes.map((grupo) => {
        const rotuloId = `navlbl-${grupo.id}`;
        return (
          <section key={grupo.id} aria-labelledby={`${triggerId} ${rotuloId}`}>
            <h2 id={rotuloId} className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {grupo.label}
            </h2>
            <ul className="space-y-0.5">
              {grupo.items.map((item) => {
                const ativo = item.path === activePath;
                const Icone = item.icon;
                return (
                  <li key={item.path}>
                    <Link
                      to={item.path}
                      onClick={() => onNavigate?.(item.path)}
                      aria-current={ativo ? 'page' : undefined}
                      className={cn(
                        'flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        ativo ? 'bg-primary/10' : 'hover:bg-muted'
                      )}
                    >
                      <span className={cn('mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg', ativo ? 'bg-primary text-primary-foreground' : 'bg-muted text-primary')}>
                        <Icone className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-foreground">{item.name}</span>
                        <span className="block text-xs text-muted-foreground">{item.descricao}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
