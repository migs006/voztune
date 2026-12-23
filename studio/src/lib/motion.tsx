/*
 * Movimento da interface. As ideias vêm do affectUI (pílula que desliza, com a ponta da
 * frente um pouco adiantada) e do transitions.dev (saídas curtas). Ver Créditos no LEIA-ME.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Pílula que desliza até a opção ativa. Fica como último filho de uma caixa com position: relative. */
export function Pill({ active, value }: { active: string; value: unknown }) {
  const pill = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  const place = (animate: boolean) => {
    const p = pill.current!, b = p.parentElement!;
    const on = b.querySelector<HTMLElement>(`:scope > ${active}`);
    if (!on || !on.offsetWidth || !b.clientWidth) { p.style.opacity = '0'; placed.current = false; return; }
    const x = on.offsetLeft, y = on.offsetTop, still = !animate || !placed.current;
    const px = parseFloat(p.style.left) || 0, py = parseFloat(p.style.top) || 0;
    if (still) p.style.transition = 'none';
    else p.dataset.dir = x !== px ? (x > px ? 'right' : 'left') : y > py ? 'down' : 'up';
    p.style.opacity = '1';
    p.style.left = x + 'px';
    p.style.right = b.clientWidth - x - on.offsetWidth + 'px';
    p.style.top = y + 'px';
    p.style.bottom = b.clientHeight - y - on.offsetHeight + 'px';
    if (still) { void p.offsetWidth; p.style.transition = ''; }
    placed.current = true;
  };

  useLayoutEffect(() => { place(true); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const b = pill.current!.parentElement!;
    const items = [b, ...Array.from(b.children).filter((c) => c !== pill.current)] as HTMLElement[];
    // o observador também avisa ao começar: só reposiciona quando o tamanho muda de verdade
    const sizes = () => items.map((c) => c.offsetWidth + 'x' + c.offsetHeight).join();
    let size = sizes();
    const ro = new ResizeObserver(() => {
      const now = sizes();
      if (size !== now) { size = now; place(false); }
    });
    items.forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <span className="pill" ref={pill} aria-hidden="true" />;
}

/** Ao sair da tela, o menu ou a janela deixa uma cópia sem interação fazendo a animação de fechar. */
export function useGhost(ref: RefObject<HTMLElement>, kind: 'menu' | 'scrim') {
  useLayoutEffect(() => {
    const el = ref.current!;
    return () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const scrolls = [el, ...el.querySelectorAll('.modal-body')].map((n) => n.scrollTop);
      // depois do commit: no modo de desenvolvimento o React refaz os efeitos sem tirar o elemento
      queueMicrotask(() => { if (!el.isConnected) fadeOut(el, kind, scrolls); });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

function fadeOut(el: HTMLElement, kind: string, scrolls: number[]) {
  const g = el.cloneNode(true) as HTMLElement;
  // cloneNode não leva o que foi digitado nem o que foi escolhido
  const from = el.querySelectorAll<HTMLInputElement>('input, select, textarea');
  g.querySelectorAll<HTMLInputElement>('input, select, textarea').forEach((f, i) => { if (f.type !== 'file') f.value = from[i]!.value; });
  g.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  const bodies = [g, ...g.querySelectorAll('.modal-body')];
  // outra classe: para o resto do app a janela já fechou
  g.classList.replace(kind, kind + '-ghost');
  g.querySelector('.modal')?.classList.replace('modal', 'modal-ghost');
  g.removeAttribute('role');
  g.setAttribute('aria-hidden', 'true');
  g.inert = true;
  document.body.appendChild(g);
  bodies.forEach((n, i) => { n.scrollTop = scrolls[i] || 0; });
  setTimeout(() => g.remove(), 160);
}
