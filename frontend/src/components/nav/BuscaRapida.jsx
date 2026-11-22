/**
 * Busca rápida de telas (⌘K / Ctrl+K) na barra de navegação.
 *
 * Combobox com lista: setas movem a opção ativa, Enter navega, Esc fecha e devolve o
 * foco ao gatilho. Procura por nome, descrição e grupo, sem acento e sem caixa.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, Search } from 'lucide-react';

import { filtrarGruposVisiveis } from '../../config/navigation';
import { buscarItens } from '../../lib/navigation';

const ehMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

/**
 * @param {{ isAdmin: boolean, compacto?: boolean, className?: string }} props
 *   `compacto` mostra só o ícone (para barras estreitas).
 */
export default function BuscaRapida({ isAdmin, compacto = false, className = '' }) {
  const navigate = useNavigate();
  const [aberta, setAberta] = useState(false);
  const [termo, setTermo] = useState('');
  const [ativo, setAtivo] = useState(0);
  const gatilhoRef = useRef(null);
  const campoRef = useRef(null);

  const itens = useMemo(
    () => filtrarGruposVisiveis(isAdmin).flatMap((g) => g.items.map((item) => ({ ...item, grupo: g.label }))),
    [isAdmin]
  );
  const resultados = useMemo(() => buscarItens(termo, itens), [termo, itens]);

  useEffect(() => {
    const atalho = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAberta(true);
      }
    };
    document.addEventListener('keydown', atalho);
    return () => document.removeEventListener('keydown', atalho);
  }, []);

  useEffect(() => {
    if (aberta) campoRef.current?.focus();
  }, [aberta]);

  const fechar = () => {
    setAberta(false);
    setTermo('');
    setAtivo(0);
    gatilhoRef.current?.focus();
  };

  const ir = (item) => {
    fechar();
    navigate(item.path);
  };

  const aoTeclar = (e) => {
    if (e.key === 'Escape') fechar();
    if (e.key === 'ArrowDown') { e.preventDefault(); setAtivo((a) => Math.min(a + 1, resultados.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setAtivo((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter' && resultados[ativo]) ir(resultados[ativo]);
  };

  return (
    <>
      <button
        ref={gatilhoRef}
        type="button"
        onClick={() => setAberta(true)}
        aria-haspopup="dialog"
        aria-label="Buscar telas"
        className={`inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-background/60 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring ${
          compacto ? 'w-10 justify-center' : `px-3 ${className.includes('w-') ? '' : 'w-56'}`
        } ${className}`}
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
        {!compacto && (
          <>
            <span className="flex-1 text-left">Ir para…</span>
            <kbd className="rounded border border-border px-1.5 text-[11px] font-medium">{ehMac ? '⌘K' : 'Ctrl K'}</kbd>
          </>
        )}
      </button>

      {aberta && (
        <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]">
          <div aria-hidden="true" className="absolute inset-0 bg-black/40" onClick={fechar} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Buscar telas"
            className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
          >
            <div className="flex items-center gap-3 border-b border-border px-4">
              <Search className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <input
                ref={campoRef}
                role="combobox"
                aria-expanded="true"
                aria-controls="busca-rapida-lista"
                aria-activedescendant={resultados[ativo] ? `busca-opcao-${ativo}` : undefined}
                aria-label="Nome da tela"
                placeholder="Para onde você quer ir?"
                value={termo}
                onChange={(e) => { setTermo(e.target.value); setAtivo(0); }}
                onKeyDown={aoTeclar}
                className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
              />
              <kbd className="rounded border border-border px-1.5 text-[11px] text-muted-foreground">Esc</kbd>
            </div>
            <ul id="busca-rapida-lista" role="listbox" aria-label="Telas" className="max-h-[50vh] overflow-y-auto p-2">
              {resultados.map((item, i) => {
                const Icone = item.icon;
                return (
                  // Teclado fica no campo (combobox com aria-activedescendant); o clique é atalho de mouse
                  // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                  <li
                    key={item.path}
                    id={`busca-opcao-${i}`}
                    role="option"
                    aria-selected={i === ativo}
                    onMouseEnter={() => setAtivo(i)}
                    onClick={() => ir(item)}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 ${i === ativo ? 'bg-muted' : ''}`}
                  >
                    <Icone className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="flex-1">
                      <span className="block text-sm font-medium">{item.name}</span>
                      <span className="block text-xs text-muted-foreground">{item.descricao}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">{item.grupo}</span>
                    {i === ativo && <CornerDownLeft className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
                  </li>
                );
              })}
              {resultados.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">Nenhuma tela com esse nome.</li>}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
