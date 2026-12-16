/**
 * Motor creativo (empresas de servicios): 9 etapas con candados. Claude hace el trabajo desde su conector
 * y la persona revisa, edita y aprueba aquí.
 */
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { IconArrowRight, IconBriefcase, IconCheck, IconDeviceLaptop, IconLock, IconPackage, IconSchool } from '@tabler/icons-react';
import { Page } from '../../control/ui';
import { getJson } from '../../control/api';
import { sendJson } from '../../fisico/data';
import { CreativeHeader, type HeroChip } from '../../design-system/CreativeHeader';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';
import { changeRow } from '../../marketing/api';
import { useCanEdit } from '../../marketing/useCanEdit';
import { area, input } from '../../marketing/shared';
import { useAuth } from '../../auth/AuthContext';

type Etapa = { n: number; nombre: string; tu: string; frase: string; hecha: boolean };
type Servicio = { nombre: string; incluye: string; precio: string };
type Angulo = { nombre: string; avatar: string; idea: string; gancho: string; prioridad: 'base' | 'testeo'; evidencia: string };
type Avatar = { nombre: string; momento: string; dolor: string; deseo: string; objecion: string };
type Pieza = { id: number; title: string; stage: string; angle: string; script: string };
type Referencia = { id: number; competitor: string; title: string; url: string; days_active: number; angle: string; notes: string };
type Estrategia = Record<'a_quien' | 'dolor' | 'oferta' | 'mensaje' | 'angulos' | 'validar', string>;
type TipoId = 'servicio' | 'fisico' | 'plataforma' | 'curso';
type Textos = { nombre: string; uno: string; varios: string; placeholder: string; precio: string; incluye: string };
type TipoResumen = { id: TipoId; nombre: string; ejemplo: string; empezado: boolean; etapa_actual: number };
type Estado = {
  tipo: TipoId;
  textos: Textos;
  etapa_actual: number;
  etapas: Etapa[];
  conectado: boolean;
  piezas: Pieza[];
  referencias: Referencia[];
  servicios: Servicio[];
  servicios_confirmados: boolean;
  servicio_foco: string;
  voz_cliente: string;
  sin_datos: boolean;
  avatares: Avatar[];
  angulos: Angulo[];
  angulos_aprobados: boolean;
  estrategia: Estrategia | null;
  estrategia_aprobada: boolean;
  revision: { conclusiones: string; siguiente_prueba: string } | null;
  olas: number;
};

const API = '/api/motor-creativo';
const TIPOS: { id: TipoId; nombre: string; Icon: typeof IconBriefcase }[] = [
  { id: 'servicio', nombre: 'Servicios', Icon: IconBriefcase },
  { id: 'fisico', nombre: 'Productos físicos', Icon: IconPackage },
  { id: 'plataforma', nombre: 'Plataformas', Icon: IconDeviceLaptop },
  { id: 'curso', nombre: 'Cursos', Icon: IconSchool },
];
const COLORS = ['#7c4ddb', '#e08a14', '#1f9d55', '#2f6fe4', '#d03a6e'];
const card: CSSProperties = { background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: 16 };
const primary: CSSProperties = { ...buttonSt(false), background: ds.brand, borderColor: ds.brand, color: ds.textOnBrand, cursor: 'pointer' };
const soft: CSSProperties = { ...buttonSt(false), cursor: 'pointer', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 };
const small: CSSProperties = { fontSize: 12, color: ds.textSecondary };
const dashed: CSSProperties = { border: `1.5px dashed ${ds.borderCard}`, borderRadius: 10, padding: 10, background: 'transparent', color: ds.textSecondary, fontSize: 13, fontWeight: 600, cursor: 'pointer' };
const row: CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' };

function CopyPhrase({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      style={soft}
      title={text}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        });
      }}
    >
      {copied ? 'Frase copiada' : 'Copiar frase para Claude'}
    </button>
  );
}

type Save = (path: string, method: 'PUT' | 'POST', body: unknown) => Promise<void>;
type PanelProps = { s: Estado; canEdit: boolean; save: Save; busy: boolean };

function Servicios({ s, canEdit, save, busy }: PanelProps) {
  const [rows, setRows] = useState<Servicio[]>(s.servicios.length ? s.servicios : [{ nombre: '', incluye: '', precio: '' }]);
  const set = (i: number, k: keyof Servicio, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const empty = !rows.some((r) => r.nombre.trim());
  return (
    <>
      {rows.map((r, i) => (
        <div key={i} style={{ ...card, borderLeft: `4px solid ${COLORS[i % COLORS.length]}`, display: 'grid', gap: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr) auto', gap: 8 }}>
            <input style={input} value={r.nombre} disabled={!canEdit} placeholder={s.textos.placeholder} aria-label="Nombre" onChange={(e) => set(i, 'nombre', e.target.value)} />
            <input style={input} value={r.precio} disabled={!canEdit} placeholder={s.textos.precio} aria-label="Precio" onChange={(e) => set(i, 'precio', e.target.value)} />
            {canEdit ? (
              <button type="button" style={soft} aria-label="Quitar" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                ×
              </button>
            ) : null}
          </div>
          <textarea style={{ ...area, minHeight: 54 }} value={r.incluye} disabled={!canEdit} placeholder={s.textos.incluye} aria-label={s.textos.incluye} onChange={(e) => set(i, 'incluye', e.target.value)} />
        </div>
      ))}
      {canEdit ? (
        <>
          <button type="button" style={dashed} onClick={() => setRows([...rows, { nombre: '', incluye: '', precio: '' }])}>
            + Agregar {s.textos.uno}
          </button>
          <div style={row}>
            <button type="button" style={primary} disabled={busy || empty} onClick={() => void save('/servicios', 'PUT', { servicios: rows, confirmar: true })}>
              {s.servicios_confirmados ? 'Guardar cambios' : `Confirmar ${s.textos.varios}`}
            </button>
          </div>
        </>
      ) : null}
    </>
  );
}

function Datos({ s, canEdit, save, busy }: PanelProps) {
  const [foco, setFoco] = useState(s.servicio_foco);
  const [voz, setVoz] = useState(s.voz_cliente);
  const [sin, setSin] = useState(s.sin_datos);
  return (
    <div style={{ ...card, display: 'grid', gap: 12 }}>
      <label style={{ display: 'grid', gap: 6, ...small }}>
        <b>El {s.textos.uno} que vas a empujar primero</b>
        <select style={input} value={foco} disabled={!canEdit} onChange={(e) => setFoco(e.target.value)}>
          <option value="">Elige un {s.textos.uno}</option>
          {s.servicios.map((x) => (
            <option key={x.nombre}>{x.nombre}</option>
          ))}
          {foco && !s.servicios.some((x) => x.nombre === foco) ? <option>{foco}</option> : null}
        </select>
      </label>
      <label style={{ display: 'grid', gap: 6, ...small }}>
        <b>Lo que dicen tus clientes</b>
        <textarea style={{ ...area, minHeight: 160 }} value={voz} disabled={!canEdit} placeholder="Qué les duele, qué quieren, qué objetan. Con sus palabras." onChange={(e) => setVoz(e.target.value)} />
      </label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: ds.textPrimary }}>
        <input type="checkbox" checked={sin} disabled={!canEdit} onChange={(e) => setSin(e.target.checked)} />
        Todavía no tengo testimonios ni chats. Seguir con hipótesis.
      </label>
      {canEdit ? (
        <div style={row}>
          <button type="button" style={primary} disabled={busy} onClick={() => void save('/datos', 'PUT', { servicio_foco: foco, voz_cliente: voz, sin_datos: sin })}>
            Guardar
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Angulos({ s, canEdit, save, busy }: PanelProps) {
  const [rows, setRows] = useState<Angulo[]>(s.angulos);
  const set = (i: number, patch: Partial<Angulo>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const empty = !rows.some((r) => r.nombre.trim());
  return (
    <>
      {s.avatares.length ? (
        <details style={card}>
          <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600, color: ds.textPrimary }}>Avatares ({s.avatares.length})</summary>
          {s.avatares.map((a) => (
            <div key={a.nombre} style={{ marginTop: 12, fontSize: 13, color: ds.textPrimary }}>
              <b>{a.nombre}</b>
              <div style={{ ...small, marginTop: 4, lineHeight: 1.6 }}>
                {[a.momento && `Momento: ${a.momento}`, a.dolor && `Le duele: ${a.dolor}`, a.deseo && `Quiere: ${a.deseo}`, a.objecion && `Objeta: ${a.objecion}`]
                  .filter(Boolean)
                  .map((t) => (
                    <div key={String(t)}>{t}</div>
                  ))}
              </div>
            </div>
          ))}
        </details>
      ) : null}
      {rows.map((r, i) => (
        <div key={i} style={{ ...card, borderLeft: `4px solid ${COLORS[i % COLORS.length]}`, display: 'grid', gap: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 110px auto', gap: 8 }}>
            <input style={{ ...input, fontWeight: 600 }} value={r.nombre} disabled={!canEdit} placeholder="Nombre del ángulo" aria-label="Nombre del ángulo" onChange={(e) => set(i, { nombre: e.target.value })} />
            <select style={input} value={r.prioridad} disabled={!canEdit} aria-label="Prioridad" onChange={(e) => set(i, { prioridad: e.target.value as Angulo['prioridad'] })}>
              <option value="base">Base</option>
              <option value="testeo">Testeo</option>
            </select>
            {canEdit ? (
              <button type="button" style={soft} aria-label="Quitar ángulo" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                ×
              </button>
            ) : null}
          </div>
          <input style={input} value={r.avatar} disabled={!canEdit} placeholder="A quién le habla" aria-label="Avatar" onChange={(e) => set(i, { avatar: e.target.value })} />
          <textarea style={{ ...area, minHeight: 54 }} value={r.gancho} disabled={!canEdit} placeholder="Gancho" aria-label="Gancho" onChange={(e) => set(i, { gancho: e.target.value })} />
          <textarea style={{ ...area, minHeight: 54 }} value={r.idea} disabled={!canEdit} placeholder="La idea" aria-label="Idea" onChange={(e) => set(i, { idea: e.target.value })} />
          <input style={{ ...input, color: ds.textSecondary }} value={r.evidencia} disabled={!canEdit} placeholder="De dónde sale (o hipótesis)" aria-label="Evidencia" onChange={(e) => set(i, { evidencia: e.target.value })} />
        </div>
      ))}
      {canEdit ? (
        <>
          {rows.length < 5 ? (
            <button type="button" style={dashed} onClick={() => setRows([...rows, { nombre: '', avatar: '', idea: '', gancho: '', prioridad: 'base', evidencia: '' }])}>
              + Agregar ángulo
            </button>
          ) : null}
          <div style={row}>
            <button type="button" style={primary} disabled={busy || empty} onClick={() => void save('/angulos', 'PUT', { angulos: rows, aprobar: true })}>
              {s.angulos_aprobados ? 'Guardar cambios' : 'Aprobar ángulos'}
            </button>
          </div>
        </>
      ) : null}
    </>
  );
}

function Referencias({ s }: PanelProps) {
  return (
    <>
      {s.referencias.length ? null : <Empty>Aquí van a aparecer los anuncios que encuentre Claude. Hacen falta 3 para cerrar la etapa.</Empty>}
      {s.referencias.map((r, i) => (
        <div key={r.id} style={{ ...card, borderLeft: `4px solid ${COLORS[i % COLORS.length]}` }}>
          <div style={{ ...row, justifyContent: 'space-between' }}>
            <b style={{ fontSize: 14, color: ds.textPrimary }}>{r.competitor}{r.title ? ` · ${r.title}` : ''}</b>
            {r.days_active ? <span style={small}>{r.days_active} días activo</span> : null}
          </div>
          {r.notes ? <p style={{ margin: '8px 0', fontSize: 13, color: ds.textSecondary, whiteSpace: 'pre-wrap' }}>{r.notes}</p> : null}
          {/^https?:\/\//i.test(r.url) ? (
            <a href={r.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, color: ds.brand, fontWeight: 600 }}>
              Ver anuncio
            </a>
          ) : null}
        </div>
      ))}
      <div style={row}>
        <Link to="/marketing/servicios/inteligencia" style={soft}>Abrir Inteligencia de mercado</Link>
      </div>
    </>
  );
}

const ESTRATEGIA: [keyof Estrategia, string][] = [
  ['a_quien', 'A quién le hablas'],
  ['dolor', 'Qué le duele'],
  ['oferta', 'Qué le ofreces'],
  ['mensaje', 'Mensaje central'],
  ['angulos', 'Ángulos, por orden'],
  ['validar', 'Qué validar antes de invertir'],
];

function HojaEstrategia({ s, canEdit, save, busy }: PanelProps) {
  if (!s.estrategia) return <Empty>Cuando Claude arme tu hoja de estrategia, la vas a leer y aprobar aquí.</Empty>;
  return (
    <div style={{ ...card, display: 'grid', gap: 14 }}>
      {ESTRATEGIA.filter(([k]) => s.estrategia![k]).map(([k, label]) => (
        <div key={k}>
          <div style={{ ...small, fontWeight: 600 }}>{label}</div>
          <div style={{ fontSize: 14, color: ds.textPrimary, marginTop: 4, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{s.estrategia![k]}</div>
        </div>
      ))}
      <div style={row}>
        {s.estrategia_aprobada ? (
          <Link to="/marketing/servicios/estrategia" style={soft}>Abrir Estrategia</Link>
        ) : canEdit ? (
          <button type="button" style={primary} disabled={busy} onClick={() => void save('/estrategia/aprobar', 'POST', {})}>
            Aprobar estrategia
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Piezas({ s, canEdit, lanzar, reload }: PanelProps & { lanzar: boolean; reload: () => Promise<void> }) {
  const [error, setError] = useState('');
  const marcar = async (p: Pieza) => {
    setError('');
    try {
      await changeRow('pieces', p.id, { stage: p.stage === 'publicada' ? 'revision' : 'publicada' });
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {s.piezas.length ? null : <Empty>Aquí van a aparecer tus 3 anuncios, con su guion, textos y brief.</Empty>}
      {s.piezas.map((p, i) => (
        <div key={p.id} style={{ ...card, borderLeft: `4px solid ${COLORS[i % COLORS.length]}` }}>
          <div style={{ ...row, justifyContent: 'space-between' }}>
            <b style={{ fontSize: 14, color: ds.textPrimary }}>{p.title}</b>
            {p.angle ? <span style={small}>{p.angle}</span> : null}
          </div>
          <details style={{ marginTop: 8 }}>
            <summary style={{ cursor: 'pointer', ...small }}>Ver guion, textos y brief</summary>
            <p style={{ margin: '8px 0 0', fontSize: 13, color: ds.textPrimary, whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{p.script}</p>
          </details>
          {lanzar && canEdit ? (
            <label style={{ ...row, marginTop: 10, fontSize: 13, color: ds.textPrimary }}>
              <input type="checkbox" checked={p.stage === 'publicada'} onChange={() => void marcar(p)} />
              Publicado
            </label>
          ) : null}
        </div>
      ))}
      <div style={row}>
        <Link to="/marketing/servicios/produccion" style={soft}>Abrir Producción creativa</Link>
      </div>
    </>
  );
}

function Revision({ s, canEdit, save, busy }: PanelProps) {
  if (!s.revision) return <Empty>Deja correr tus anuncios unos 7 días. Después Claude lee tus leads y tu gasto, y aquí queda qué repetir y qué cambiar.</Empty>;
  return (
    <div style={{ ...card, display: 'grid', gap: 14 }}>
      <div>
        <div style={{ ...small, fontWeight: 600 }}>Lo que aprendimos</div>
        <div style={{ fontSize: 14, color: ds.textPrimary, marginTop: 4, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{s.revision.conclusiones}</div>
      </div>
      <div>
        <div style={{ ...small, fontWeight: 600 }}>Siguiente prueba</div>
        <div style={{ fontSize: 14, color: ds.textPrimary, marginTop: 4 }}>{s.revision.siguiente_prueba}</div>
      </div>
      <div style={row}>
        {canEdit && s.etapa_actual > 9 ? (
          <button type="button" style={primary} disabled={busy} onClick={() => void save('/nueva-ola', 'POST', {})}>
            Empezar otra ola
          </button>
        ) : null}
        <Link to="/marketing/servicios/pruebas" style={soft}>Abrir Pruebas y aprendizajes</Link>
      </div>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div style={{ ...card, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>{children}</div>;
}

function Elegir({ onElegir }: { onElegir: (t: TipoId) => void }) {
  const { organization } = useAuth();
  const [tipos, setTipos] = useState<TipoResumen[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let off = false;
    getJson<{ tipos: TipoResumen[] }>(`${API}/tipos?t=${Date.now()}`, 'No se pudo abrir el Motor creativo')
      .then((r) => !off && setTipos(r.tipos))
      .catch((e: Error) => !off && setError(e.message));
    return () => {
      off = true;
    };
  }, []);
  return (
    <Page>
      <CreativeHeader kicker={`Marketing · ${organization?.name || 'Tu empresa'}`} line1="Motor" line2="creativo" sub="De tu cliente ideal a tus anuncios publicados, una etapa a la vez." chips={[]} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div style={{ ...card, padding: 22 }}>
        <div style={{ fontSize: 19, fontWeight: 700, color: ds.textPrimary }}>¿Para qué vas a crear los anuncios?</div>
        <p style={{ margin: '6px 0 18px', fontSize: 13, color: ds.textSecondary }}>Cada opción tiene sus propias etapas y su propio avance. Puedes usar varias.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {TIPOS.map(({ id, nombre, Icon }) => {
            const r = tipos?.find((x) => x.id === id);
            return (
              <button key={id} type="button" onClick={() => onElegir(id)} style={{ ...card, cursor: 'pointer', textAlign: 'left', fontFamily: ds.font, border: r?.empezado ? `2px solid ${ds.brand}` : `1px solid ${ds.borderCard}` }}>
                <span style={{ display: 'grid', placeItems: 'center', width: 42, height: 42, borderRadius: 12, background: ds.brandBg, color: ds.brand }}>
                  <Icon size={23} aria-hidden />
                </span>
                <span style={{ display: 'block', marginTop: 12, fontSize: 15, fontWeight: 700, color: ds.textPrimary }}>{nombre}</span>
                <span style={{ display: 'block', marginTop: 3, fontSize: 13, color: ds.textSecondary }}>{r?.ejemplo || ' '}</span>
                <span style={{ display: 'block', marginTop: 12, fontSize: 12, fontWeight: 600, color: r?.empezado ? ds.brand : ds.textSecondary }}>
                  {!r ? ' ' : !r.empezado ? 'Sin empezar' : r.etapa_actual > 9 ? 'Ola completa' : `Vas en la etapa ${r.etapa_actual} de 9`}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </Page>
  );
}

export default function MotorCreativoPage() {
  const [params, setParams] = useSearchParams();
  const tipo = TIPOS.find((t) => t.id === params.get('tipo'))?.id;
  const elegir = (t: TipoId) => setParams({ tipo: t });
  // La key reinicia la pantalla al cambiar de tipo: nada de un Motor se cuela en otro.
  return tipo ? <Motor key={tipo} tipo={tipo} onElegir={elegir} /> : <Elegir onElegir={elegir} />;
}

function Motor({ tipo, onElegir }: { tipo: TipoId; onElegir: (t: TipoId) => void }) {
  const { organization } = useAuth();
  const canEdit = useCanEdit();
  const [s, setS] = useState<Estado | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [elegida, setElegida] = useState<number | null>(null);
  const [version, setVersion] = useState(0);

  const reload = useCallback(async () => {
    const r = await getJson<Estado>(`${API}?tipo=${tipo}&t=${Date.now()}`, 'No se pudo abrir el Motor creativo');
    setS(r);
    setVersion((v) => v + 1);
  }, [tipo]);

  useEffect(() => {
    let off = false;
    getJson<Estado>(`${API}?tipo=${tipo}&t=${Date.now()}`, 'No se pudo abrir el Motor creativo')
      .then((r) => !off && setS(r))
      .catch((e: Error) => !off && setError(e.message));
    return () => {
      off = true;
    };
  }, [tipo]);

  const save: Save = async (path, method, body) => {
    setBusy(true);
    setError('');
    try {
      setS(await sendJson<Estado>(`${API}${path}?tipo=${tipo}`, method, body));
      setVersion((v) => v + 1);
      setElegida(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!s) {
    return <Page>{error ? <Notice tone="bad">{error}</Notice> : <p style={{ fontSize: 13, color: ds.textSecondary }}>Cargando…</p>}</Page>;
  }

  const actual = s.etapa_actual;
  const n = elegida ?? Math.min(actual, 9);
  const etapa = s.etapas[n - 1];
  const publicados = s.piezas.filter((p) => p.stage === 'publicada').length;
  const chips: HeroChip[] = [
    actual > 9 ? { n: '✓', label: 'ola completa' } : { n: `${actual}/9`, label: 'etapa' },
    { n: s.angulos.length, label: s.angulos.length === 1 ? 'ángulo' : 'ángulos' },
    { n: publicados, label: publicados === 1 ? 'anuncio lanzado' : 'anuncios lanzados' },
    s.conectado ? { n: '●', label: 'Claude conectado' } : { n: '●', label: 'Claude sin conectar', warn: true },
  ];
  const props: PanelProps = { s, canEdit, save, busy };
  const key = `${n}-${version}`;

  return (
    <Page>
      <CreativeHeader kicker={`Marketing · ${organization?.name || 'Tu empresa'}`} line1="Motor" line2="creativo" sub="De tu cliente ideal a tus anuncios publicados, una etapa a la vez." chips={chips} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div role="group" aria-label="Para qué son los anuncios" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {TIPOS.map(({ id, nombre, Icon }) => (
          <button key={id} type="button" aria-pressed={id === tipo} onClick={() => onElegir(id)} style={{ ...soft, borderRadius: 999, ...(id === tipo ? { background: ds.brand, borderColor: ds.brand, color: ds.textOnBrand } : null) }}>
            <Icon size={16} aria-hidden />
            {nombre}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <nav aria-label="Etapas del Motor creativo" style={{ flex: '1 1 230px', maxWidth: 290, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {s.etapas.map((e) => {
            const locked = e.n > actual;
            const on = e.n === n;
            return (
              <button
                key={e.n}
                type="button"
                disabled={locked}
                onClick={() => setElegida(e.n)}
                aria-current={on ? 'step' : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: on ? `2px solid ${ds.brand}` : `1px solid ${ds.borderCard}`,
                  background: ds.bgCard,
                  color: locked ? ds.textMuted : ds.textPrimary,
                  fontFamily: ds.font,
                  fontSize: 13,
                  fontWeight: on ? 700 : 500,
                  textAlign: 'left',
                  cursor: locked ? 'not-allowed' : 'pointer',
                }}
              >
                <span aria-hidden style={{ display: 'grid', placeItems: 'center', width: 22, color: e.hecha && !locked ? ds.successText : locked ? ds.textMuted : ds.brand }}>
                  {locked ? <IconLock size={17} /> : e.hecha ? <IconCheck size={17} /> : <IconArrowRight size={17} />}
                </span>
                {e.n} · {e.nombre}
              </button>
            );
          })}
        </nav>
        <section style={{ flex: '999 1 380px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={card}>
            <div style={{ fontSize: 16, fontWeight: 700, color: ds.textPrimary }}>{etapa.hecha ? etapa.nombre : `Te toca: ${etapa.nombre.toLowerCase()}`}</div>
            <p style={{ margin: '6px 0 12px', fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>{etapa.tu}</p>
            <div style={row}>
              {n === 1 ? (
                <Link to="/conexion-claude" style={{ ...primary, textDecoration: 'none' }}>
                  {s.conectado ? 'Ver la conexión' : 'Conectar Claude'}
                </Link>
              ) : null}
              <CopyPhrase text={etapa.frase} />
              <button type="button" style={soft} onClick={() => void reload().catch((e: Error) => setError(e.message))}>
                Actualizar
              </button>
            </div>
          </div>
          {n === 2 ? <Servicios key={key} {...props} /> : null}
          {n === 3 ? <Datos key={key} {...props} /> : null}
          {n === 4 ? <Angulos key={key} {...props} /> : null}
          {n === 5 ? <Referencias {...props} /> : null}
          {n === 6 ? <HojaEstrategia {...props} /> : null}
          {n === 7 || n === 8 ? <Piezas {...props} lanzar={n === 8} reload={reload} /> : null}
          {n === 9 ? <Revision {...props} /> : null}
        </section>
      </div>
    </Page>
  );
}
