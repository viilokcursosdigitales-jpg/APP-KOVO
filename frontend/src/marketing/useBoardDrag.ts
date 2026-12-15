import { useEffect, useRef, useState } from 'react';

/**
 * Arrastre de tarjetas entre columnas de un tablero, con ratón o con el dedo.
 * La tarjeta se copia y sigue al cursor al instante; la columna de destino se ilumina mientras tanto.
 * Con ratón empieza al mover 4 px (un clic normal sigue abriendo la tarjeta); con el dedo, al mantenerla pulsada.
 * Marcar las tarjetas con data-card="id" y las columnas con data-col="clave".
 * Con reorder, soltar también avisa (aunque la columna no cambie) y dice delante de qué tarjeta cayó (null = al final).
 */
export function useBoardDrag({ enabled, reorder = false, onMove }: { enabled: boolean; reorder?: boolean; onMove: (id: number, col: string, beforeId: number | null) => void }) {
  const board = useRef<HTMLDivElement>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);
  const moveRef = useRef(onMove);
  useEffect(() => {
    moveRef.current = onMove;
  });

  useEffect(() => {
    const el = board.current;
    if (!el || !enabled) return undefined;
    type Press = { id: number; card: HTMLElement; from: string; x0: number; y0: number; touch: boolean; started: boolean; col: string | null; before: number | null; clone: HTMLElement | null };
    let s: Press | null = null;
    let timer: number | undefined;
    let raf = 0;
    let x = 0;
    let y = 0;
    let swallow = false;

    const pos = () => {
      if (!s?.clone) return;
      s.clone.style.transform = `translate(${x - s.x0}px, ${y - s.y0}px) rotate(3deg) scale(1.03)`;
      const colEl = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-col]') ?? null;
      const key = colEl?.dataset.col ?? null;
      s.before = null;
      if (colEl) {
        const next = [...colEl.querySelectorAll<HTMLElement>('[data-card]')].find((c) => c !== s?.card && y < c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2);
        s.before = next ? Number(next.dataset.card) : null;
      }
      if (key !== s.col) {
        s.col = key;
        setOverCol(key);
      }
    };
    const loop = () => {
      if (!s?.started) return;
      const r = el.getBoundingClientRect();
      if (x < r.left + 50) el.scrollLeft -= 14;
      else if (x > r.right - 50) el.scrollLeft += 14;
      if (y < 70) window.scrollBy(0, -14);
      else if (y > window.innerHeight - 70) window.scrollBy(0, 14);
      pos();
      raf = requestAnimationFrame(loop);
    };
    const begin = () => {
      if (!s || s.started) return;
      s.started = true;
      const r = s.card.getBoundingClientRect();
      const c = s.card.cloneNode(true) as HTMLElement;
      c.classList.remove('kv-drag-card');
      c.removeAttribute('data-card');
      Object.assign(c.style, {
        position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0', zIndex: '9999',
        pointerEvents: 'none', transition: 'none', opacity: '0.96', boxShadow: '0 14px 28px rgba(15,23,42,0.28)', borderColor: 'var(--color-brand)', cursor: 'grabbing',
        transform: 'rotate(3deg) scale(1.03)',
      });
      document.body.appendChild(c);
      s.clone = c;
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'grabbing';
      setDragId(s.id);
      if (s.touch) navigator.vibrate?.(8);
      raf = requestAnimationFrame(loop);
    };
    const finish = (drop: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      const cur = s;
      s = null;
      if (!cur) return;
      if (cur.started) {
        cur.clone?.remove();
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        setDragId(null);
        setOverCol(null);
        swallow = true;
        window.setTimeout(() => {
          swallow = false;
        }, 0);
        if (drop && cur.col && (reorder || cur.col !== cur.from)) moveRef.current(cur.id, cur.col, cur.before);
      }
    };
    function move(e: PointerEvent) {
      if (!s) return;
      x = e.clientX;
      y = e.clientY;
      if (!s.started) {
        const d = Math.hypot(x - s.x0, y - s.y0);
        if (s.touch) {
          if (d > 8) finish(false); // el dedo se movió antes del tiempo: es un desplazamiento de la página
        } else if (d > 4) begin();
      }
    }
    function up() {
      finish(true);
    }
    function cancel() {
      finish(false);
    }
    const down = (e: PointerEvent) => {
      if (s || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const t = e.target as HTMLElement;
      const card = t.closest<HTMLElement>('[data-card]');
      if (!card || t.closest('input, textarea, select, a')) return;
      s = { id: Number(card.dataset.card), card, from: card.closest<HTMLElement>('[data-col]')?.dataset.col ?? '', x0: e.clientX, y0: e.clientY, touch: e.pointerType !== 'mouse', started: false, col: null, before: null, clone: null };
      x = e.clientX;
      y = e.clientY;
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      if (s.touch) timer = window.setTimeout(begin, 250);
    };
    const noScroll = (e: TouchEvent) => {
      if (s?.started) e.preventDefault();
    };
    const noClick = (e: Event) => {
      if (swallow) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    const noNative = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', down);
    el.addEventListener('click', noClick, true);
    el.addEventListener('dragstart', noNative);
    el.addEventListener('contextmenu', (e) => s?.touch && e.preventDefault());
    document.addEventListener('touchmove', noScroll, { passive: false });
    return () => {
      finish(false);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('click', noClick, true);
      el.removeEventListener('dragstart', noNative);
      document.removeEventListener('touchmove', noScroll);
    };
  }, [enabled, reorder]);

  return { board, dragId, overCol };
}
