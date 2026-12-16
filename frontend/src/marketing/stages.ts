/** Color, icono y frase de cada etapa de Producción creativa, y el filtro del tablero. */
import type { LineIconName } from '../design-system/lineIconNames';
import type { Funnel, Piece, Stage } from './api';

type StageInfo = { icon: LineIconName; hint: string; vars: Record<string, string> };

const vars = (c: string, c2: string, t1: string, t2: string, b: string, b2: string, sh: string, ic: string) => ({ '--c': c, '--c2': c2, '--t1': t1, '--t2': t2, '--b': b, '--b2': b2, '--sh': sh, '--ic': ic });

export const STAGE_INFO: Record<Stage, StageInfo> = {
  idea: { icon: 'bulb', hint: 'Lo que se puede crear', vars: vars('#e8a100', '#ffc53d', '#fff6da', '#fffbee', '#f7e7ac', '#efcf6a', 'rgba(232,161,0,.3)', '#fff3c9') },
  guion: { icon: 'pen', hint: 'Se está escribiendo', vars: vars('#7c4ddb', '#a77bf3', '#f0e8ff', '#f9f6ff', '#e2d3fb', '#c3a6f3', 'rgba(124,77,219,.3)', '#eee4ff') },
  edicion: { icon: 'clap', hint: 'Grabado, se está montando', vars: vars('#e0457b', '#ff7aa8', '#ffe7f0', '#fff5f9', '#f9cfdf', '#f0a0be', 'rgba(224,69,123,.3)', '#ffe1ec') },
  revision: { icon: 'eye', hint: 'Espera tu visto bueno', vars: vars('#2f6fe4', '#5a9dff', '#e4eeff', '#f4f8ff', '#cfe0fb', '#9dbcf2', 'rgba(47,111,228,.3)', '#dfeaff') },
  publicada: { icon: 'send', hint: 'Ya está al aire', vars: vars('#159a63', '#3ccf8e', '#e0f6ea', '#f3fcf7', '#c4ead6', '#8fd6b1', 'rgba(21,154,99,.3)', '#daf3e6') },
};

export type PieceFilter = { funnel: Funnel | ''; network: string; owner: string; q: string };
export const NO_FILTER: PieceFilter = { funnel: '', network: '', owner: '', q: '' };

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** owner: '' = todos, 'none' = sin responsable, o el id de la persona. La búsqueda ignora tildes y mayúsculas. */
export function filterPieces(pieces: Piece[], f: PieceFilter): Piece[] {
  const q = plain(f.q.trim());
  return pieces.filter(
    (p) =>
      (!f.funnel || p.funnel_stage === f.funnel) &&
      (!f.network || p.network === f.network) &&
      (!f.owner || (f.owner === 'none' ? !p.owner_user_id : String(p.owner_user_id) === f.owner)) &&
      (!q || plain(`${p.title} ${p.angle} ${p.segment}`).includes(q)),
  );
}
