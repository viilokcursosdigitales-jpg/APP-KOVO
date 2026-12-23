/**
 * ADN de marca: el Cerebro de la empresa en seis bloques, más conexiones y aprendizajes.
 * Tres vistas: la ficha, crearlo paso a paso y cómo lo usan los agentes. Claude lo lee y lo llena desde su conector.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { IconArrowRight, IconBox, IconBulb, IconCompass, IconLayoutGrid, IconMessages, IconMicrophone, IconPalette, IconPencil, IconPlug, IconSparkles, IconUpload, IconUsers, IconX } from '@tabler/icons-react';
import { Page } from '../../control/ui';
import { getJson } from '../../control/api';
import { sendJson } from '../../fisico/data';
import { CreativeHeader, type HeroChip } from '../../design-system/CreativeHeader';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';
import { useCanEdit } from '../../marketing/useCanEdit';
import { area, input } from '../../marketing/shared';
import { useAuth } from '../../auth/AuthContext';
import { ADN_POR_AGENTE, BLOQUES_ADN, bloque, completo, estadoBloque, SECCIONES, type Bloque, type BloqueId, type CampoAdn, type Cerebro } from '../../marketing/cerebro';
import { AGENTES_API, type Datos as DatosAgentes } from '../../marketing/agentes';
import { achicarLogo } from '../../marketing/logo';

type Datos = { cerebro: Cerebro; conexiones: { claude: boolean; drive: boolean; meta: boolean } };

const API = '/api/cerebro';
const FRASE =
  'Vamos a crear el ADN de marca de mi empresa en KOVO. Lee lo que ya hay con kovo_cerebro. Pídeme mi web, mi Instagram o mi manual de marca, propón lo que falte sin inventar datos y entrevístame con pocas preguntas cada vez. Antes de guardar con kovo_guardar_cerebro, enséñame lo que vas a escribir.';

const LOOK: Record<BloqueId, { color: string; Icon: typeof IconBox }> = {
  esencia: { color: '#2f6fe4', Icon: IconCompass },
  cliente: { color: '#e0457b', Icon: IconUsers },
  oferta: { color: '#e08a14', Icon: IconBox },
  voz: { color: '#7c4ddb', Icon: IconMessages },
  visual: { color: '#0696be', Icon: IconPalette },
  contenido: { color: '#1f9d55', Icon: IconLayoutGrid },
};

const card = (color: string): CSSProperties => ({ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderLeft: `5px solid ${color}`, borderRadius: 16, padding: '16px 18px' });
const soft: CSSProperties = { ...buttonSt(false), cursor: 'pointer', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 };
const primary: CSSProperties = { ...soft, background: ds.brand, borderColor: ds.brand, color: ds.textOnBrand };
const dashed = (color: string): CSSProperties => ({ width: '100%', marginTop: 10, border: `2px dashed ${color}55`, borderRadius: 12, padding: 10, background: 'transparent', color, fontSize: 12.5, fontWeight: 700, fontFamily: ds.font, cursor: 'pointer' });
const line: CSSProperties = { display: 'grid', gridTemplateColumns: '118px minmax(0, 1fr)', gap: 10, padding: '9px 0', borderTop: `1px solid ${ds.borderCard}`, fontSize: 13, lineHeight: 1.45 };
const label: CSSProperties = { display: 'grid', gap: 6, fontSize: 12, fontWeight: 600, color: ds.textSecondary };

function Fila({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div style={line}>
      <span style={{ color: ds.textSecondary, fontWeight: 600, overflowWrap: 'anywhere' }}>{k}</span>
      <div style={{ color: ds.textPrimary, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', minWidth: 0 }}>{children}</div>
    </div>
  );
}

type Guardar = (cambios: Record<string, unknown>) => Promise<void>;
type Fila2 = Record<string, string>;

const pill = (ok: boolean): CSSProperties => ({ fontSize: 11.5, fontWeight: 700, borderRadius: 999, padding: '3px 9px', whiteSpace: 'nowrap', background: ok ? '#e6f6ee' : '#fff3df', color: ok ? '#137a46' : '#9a5b06' });
const caja = (color: string): CSSProperties => ({ display: 'grid', placeItems: 'center', width: 34, height: 34, borderRadius: 11, background: `${color}1a`, color, flex: 'none' });

type Voz = { lang: string; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; start: () => void };
const crearVoz = (): Voz | null => {
  const w = window as unknown as { SpeechRecognition?: new () => Voz; webkitSpeechRecognition?: new () => Voz };
  const C = w.SpeechRecognition || w.webkitSpeechRecognition;
  return C ? new C() : null;
};

function Ficha({ b, datos, canEdit, editar }: { b: Bloque; datos: Cerebro; canEdit: boolean; editar: () => void }) {
  const { color, Icon } = LOOK[b.id];
  const { total, faltan } = estadoBloque(datos, b);
  const lista = b.lista ? (datos[b.lista] as unknown as Fila2[]) : [];
  return (
    <section style={card(color)}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <span style={caja(color)}>
          <Icon size={19} aria-hidden />
        </span>
        <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: ds.textPrimary, flex: 1 }}>{b.titulo}</h2>
        <span style={pill(!faltan.length)}>{!faltan.length ? 'Listo' : faltan.length === total ? 'Sin llenar' : `Falta ${faltan.length}`}</span>
      </header>
      {lista.map((r, i) => (
        <Fila key={i} k={r.nombre || '—'}>{[r.descripcion, r.precio].filter(Boolean).join(' · ')}</Fila>
      ))}
      {b.logo && datos.marca.logo ? (
        <Fila k="Logo">
          <img src={datos.marca.logo} alt="Logo" style={{ maxHeight: 44, maxWidth: 160 }} />
        </Fila>
      ) : null}
      {b.colores && datos.marca.colores.length ? (
        <Fila k="Colores">
          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {datos.marca.colores.map((c, i) => (
              <i key={i} title={c} style={{ width: 28, height: 28, borderRadius: 9, background: c, border: `1px solid ${ds.borderCard}` }} />
            ))}
          </span>
        </Fila>
      ) : null}
      {b.campos.map((c) => {
        const v = String((datos[c.seccion] as Record<string, unknown>)[c.key] || '');
        return v ? <Fila key={c.key} k={c.label}>{v}</Fila> : null;
      })}
      {faltan.length ? <p style={{ margin: '8px 0 0', fontSize: 12.5, color: '#9a5b06' }}>Falta: {faltan.join(', ')}.</p> : null}
      {canEdit ? (
        <button type="button" style={dashed(color)} onClick={editar}>
          <IconPencil size={13} aria-hidden /> {faltan.length === total ? 'Llenar' : 'Editar'}
        </button>
      ) : null}
    </section>
  );
}

/** Formulario de un bloque. Lo usan el panel lateral y el paso a paso. */
function Editor({ b, datos, onGuardar, textoBoton, extra }: { b: Bloque; datos: Cerebro; onGuardar: Guardar; textoBoton: string; extra?: ReactNode }) {
  const { color } = LOOK[b.id];
  const def = b.lista ? SECCIONES[b.lista] : null;
  const vacia = () => Object.fromEntries((def?.campos || []).map((c) => [c.key, ''])) as Fila2;
  const [valores, setValores] = useState<Fila2>(() => Object.fromEntries(b.campos.map((c) => [c.key, String((datos[c.seccion] as Record<string, unknown>)[c.key] || '')])) as Fila2);
  const [rows, setRows] = useState<Fila2[]>(() => {
    if (!b.lista) return [];
    const r = datos[b.lista] as unknown as Fila2[];
    return r.length ? r : [vacia()];
  });
  const [colores, setColores] = useState<string[]>(datos.marca.colores);
  const [logo, setLogo] = useState(datos.marca.logo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [oyendo, setOyendo] = useState('');
  const [foco, setFoco] = useState('');

  const guardar = async () => {
    setBusy(true);
    setError('');
    const cambios: Record<string, Record<string, unknown> | Fila2[]> = {};
    const poner = (seccion: string, key: string, v: unknown) => {
      cambios[seccion] = { ...(cambios[seccion] as Record<string, unknown> | undefined), [key]: v };
    };
    b.campos.forEach((c) => poner(c.seccion, c.key, valores[c.key] || ''));
    if (b.colores) poner('marca', 'colores', colores);
    if (b.logo) poner('marca', 'logo', logo);
    if (b.lista) cambios[b.lista] = rows;
    try {
      await onGuardar(cambios);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  const dictar = () => {
    const campo = b.campos.find((c) => c.key === foco) || b.campos[0];
    const voz = crearVoz();
    if (!campo || !voz) {
      setError('Este navegador no permite dictar. Escribe el texto.');
      return;
    }
    voz.lang = 'es-ES';
    voz.interimResults = false;
    voz.onresult = (ev) => {
      const dicho = Array.from(ev.results).map((r) => r[0].transcript).join(' ').trim();
      setValores((v) => ({ ...v, [campo.key]: [v[campo.key], dicho].filter(Boolean).join(' ') }));
    };
    voz.onend = () => setOyendo('');
    voz.onerror = () => setOyendo('');
    setError('');
    setOyendo(campo.label);
    voz.start();
  };

  const subirLogo = (file?: File) => {
    if (!file) return;
    setError('');
    achicarLogo(file).then(setLogo, (e: Error) => setError(e.message));
  };

  const campo = (c: { key: string; label: string; ayuda: string; largo?: boolean }, value: string, set: (v: string) => void, alEnfocar?: () => void) => (
    <label key={c.key} style={label}>
      {c.label}
      {c.largo ? (
        <textarea style={{ ...area, minHeight: 76 }} value={value} placeholder={c.ayuda} onFocus={alEnfocar} onChange={(e) => set(e.target.value)} />
      ) : (
        <input style={input} value={value} placeholder={c.ayuda} onFocus={alEnfocar} onChange={(e) => set(e.target.value)} />
      )}
    </label>
  );
  const simple = (c: CampoAdn) => campo(c, valores[c.key] || '', (v) => setValores({ ...valores, [c.key]: v }), () => setFoco(c.key));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {b.logo ? (
        <div style={label}>
          Logo
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {logo ? <img src={logo} alt="Logo" style={{ maxHeight: 56, maxWidth: 160, border: `1px solid ${ds.borderCard}`, borderRadius: 10, padding: 6 }} /> : null}
            <label style={soft}>
              <IconUpload size={15} aria-hidden /> {logo ? 'Cambiar' : 'Subir logo'}
              <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={(e) => { subirLogo(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {logo ? <button type="button" style={soft} onClick={() => setLogo('')}>Quitar</button> : null}
          </div>
        </div>
      ) : null}
      {b.colores ? (
        <div style={label}>
          Colores
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {colores.map((c, i) => (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input type="color" value={c} aria-label={`Color ${i + 1}`} onChange={(e) => setColores(colores.map((x, j) => (j === i ? e.target.value : x)))} style={{ width: 36, height: 34, padding: 2, border: `1px solid ${ds.borderCard}`, borderRadius: 9, background: ds.bgCard }} />
                <button type="button" style={{ ...soft, padding: '4px 7px' }} aria-label={`Quitar color ${i + 1}`} onClick={() => setColores(colores.filter((_, j) => j !== i))}>×</button>
              </span>
            ))}
            {colores.length < 8 ? <button type="button" style={soft} onClick={() => setColores([...colores, '#1d5bd8'])}>+ Color</button> : null}
          </div>
        </div>
      ) : null}
      {def ? (
        <>
          {rows.map((r, i) => (
            <div key={i} style={{ border: `1px solid ${ds.borderCard}`, borderLeft: `4px solid ${color}`, borderRadius: 12, padding: 12, display: 'grid', gap: 10 }}>
              {def.campos.map((c) => campo(c, r[c.key] || '', (v) => setRows(rows.map((x, j) => (j === i ? { ...x, [c.key]: v } : x)))))}
              <div>
                <button type="button" style={{ ...soft, color: ds.dangerText }} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Quitar</button>
              </div>
            </div>
          ))}
          <button type="button" style={{ ...dashed(color), marginTop: 0 }} onClick={() => setRows([...rows, vacia()])}>+ Agregar {def.uno}</button>
        </>
      ) : null}
      {b.campos.map(simple)}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {b.campos.length ? (
          <button type="button" style={soft} onClick={dictar} disabled={!!oyendo}>
            <IconMicrophone size={15} aria-hidden /> {oyendo ? `Escuchando: ${oyendo}…` : 'Dictar'}
          </button>
        ) : null}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {extra}
          <button type="button" style={primary} disabled={busy} onClick={() => void guardar()}>{textoBoton}</button>
        </span>
      </div>
    </div>
  );
}

function Panel({ b, datos, onCerrar, onGuardar }: { b: Bloque; datos: Cerebro; onCerrar: () => void; onGuardar: Guardar }) {
  const { color, Icon } = LOOK[b.id];
  return (
    <div role="dialog" aria-modal="true" aria-label={b.titulo} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,17,52,.45)', display: 'flex', justifyContent: 'flex-end' }}>
      <div style={{ width: 'min(480px, 100%)', background: ds.bgCard, display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ padding: '18px 20px', background: `linear-gradient(135deg, ${color}, ${color}bb)`, color: '#fff', display: 'flex', alignItems: 'center', gap: 12 }}>
          <Icon size={26} aria-hidden />
          <b style={{ flex: 1, fontSize: 16 }}>{b.titulo}</b>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ background: 'rgba(255,255,255,.2)', border: 0, borderRadius: 9, color: '#fff', padding: 6, cursor: 'pointer', display: 'grid' }}>
            <IconX size={19} aria-hidden />
          </button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 20 }}>
          <Editor b={b} datos={datos} onGuardar={onGuardar} textoBoton="Guardar" extra={<button type="button" style={soft} onClick={onCerrar}>Cancelar</button>} />
        </div>
      </div>
    </div>
  );
}

/** La cabecera de la ficha: logo, frase, colores y porcentaje. */
function Portada({ datos, nombre }: { datos: Cerebro; nombre: string }) {
  const pct = completo(datos);
  return (
    <div style={{ background: 'linear-gradient(135deg,#081134,#12307a)', color: '#fff', borderRadius: 20, padding: '20px 22px', display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ width: 66, height: 66, borderRadius: 16, background: '#fff', color: '#081134', display: 'grid', placeItems: 'center', fontWeight: 900, fontSize: 28, overflow: 'hidden', flex: 'none' }}>
        {datos.marca.logo ? <img src={datos.marca.logo} alt="" style={{ maxWidth: '100%', maxHeight: '100%' }} /> : nombre.slice(0, 1).toUpperCase()}
      </div>
      <div style={{ flex: '1 1 220px', minWidth: 0 }}>
        <div style={{ fontSize: 21, fontWeight: 800, textTransform: 'uppercase', overflowWrap: 'anywhere' }}>ADN de marca · {nombre}</div>
        <div style={{ opacity: 0.8, marginTop: 3 }}>{datos.marca.frase || 'Añade tu frase de marca en el bloque Voz.'}</div>
        <div style={{ display: 'flex', gap: 6, marginTop: 9 }}>
          {datos.marca.colores.map((c, i) => (
            <i key={i} style={{ width: 26, height: 26, borderRadius: 8, background: c, border: '1px solid rgba(255,255,255,.6)' }} />
          ))}
        </div>
      </div>
      <div role="img" aria-label={`${pct} % completo`} style={{ width: 84, height: 84, borderRadius: '50%', background: `conic-gradient(#22d3ee 0 ${pct}%, rgba(255,255,255,.18) ${pct}%)`, display: 'grid', placeItems: 'center', flex: 'none' }}>
        <b style={{ width: 66, height: 66, borderRadius: '50%', background: '#0d1e55', display: 'grid', placeItems: 'center', fontSize: 17 }}>{pct} %</b>
      </div>
    </div>
  );
}

function PasoAPaso({ datos, claude, onGuardar, onTerminar, copiar }: { datos: Cerebro; claude: boolean; onGuardar: Guardar; onTerminar: () => void; copiar: () => void }) {
  const [paso, setPaso] = useState(() => Math.max(0, BLOQUES_ADN.findIndex((b) => estadoBloque(datos, b).faltan.length)));
  const b = BLOQUES_ADN[paso];
  const ultimo = paso === BLOQUES_ADN.length - 1;
  const camino = (color: string, Icon: typeof IconBox, titulo: string, texto: string, accion: ReactNode) => (
    <div style={{ ...card(color), display: 'grid', gap: 6, alignContent: 'start' }}>
      <span style={caja(color)}><Icon size={19} aria-hidden /></span>
      <b style={{ color: ds.textPrimary }}>{titulo}</b>
      <span style={{ fontSize: 12.5, color: ds.textSecondary }}>{texto}</span>
      <div>{accion}</div>
    </div>
  );
  const ir = (n: number) => () => setPaso(n);
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 14 }}>
        {camino('#2f6fe4', IconMessages, 'Entrevista guiada', '6 pasos, una pregunta a la vez. Escribes o dictas.', <button type="button" style={soft} onClick={ir(0)}>Empezar <IconArrowRight size={14} aria-hidden /></button>)}
        {camino('#7c4ddb', IconSparkles, 'Con mi Claude', 'Lee tu web, tu Instagram o un PDF y te propone el ADN. Tú apruebas.', claude ? <button type="button" style={soft} onClick={copiar}>Copiar la frase</button> : <Link to="/conexion-claude" style={soft}>Conectar Claude</Link>)}
        {camino('#0696be', IconUpload, 'Ya tengo manual', 'Sube tu logo y pon tus colores y letras.', <button type="button" style={soft} onClick={ir(BLOQUES_ADN.findIndex((x) => x.id === 'visual'))}>Ir a lo visual</button>)}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {BLOQUES_ADN.map((x, i) => {
          const listo = !estadoBloque(datos, x).faltan.length;
          const on = i === paso;
          return (
            <button key={x.id} type="button" onClick={ir(i)} aria-current={on ? 'step' : undefined} style={{ ...soft, borderRadius: 999, padding: '6px 12px', fontSize: 12, fontWeight: 700, ...(on ? { background: ds.brand, border: `1px solid ${ds.brand}`, color: ds.textOnBrand } : listo ? { background: '#e6f6ee', border: '1px solid #bfe6d0', color: '#137a46' } : {}) }}>
              {listo ? '✓' : `${i + 1} ·`} {x.corto}
            </button>
          );
        })}
      </div>
      <section style={card(LOOK[b.id].color)}>
        <h2 style={{ margin: '0 0 4px', fontSize: 17, color: ds.textPrimary }}>{b.pregunta}</h2>
        <p style={{ margin: '0 0 14px', fontSize: 13, color: ds.textSecondary }}>{b.ayuda}</p>
        <Editor
          key={b.id}
          b={b}
          datos={datos}
          textoBoton={ultimo ? 'Guardar y ver mi ADN' : 'Guardar y seguir'}
          extra={paso > 0 ? <button type="button" style={soft} onClick={ir(paso - 1)}>Atrás</button> : null}
          onGuardar={async (cambios) => {
            await onGuardar(cambios);
            if (ultimo) onTerminar();
            else setPaso(paso + 1);
          }}
        />
      </section>
    </>
  );
}

function Uso({ datos }: { datos: Cerebro }) {
  const [d, setD] = useState<DatosAgentes | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    getJson<DatosAgentes>(AGENTES_API, 'No se pudieron cargar los agentes').then(setD, (e: Error) => setError(e.message));
  }, []);
  return (
    <>
      <div style={card('#2f6fe4')}>
        <b style={{ color: ds.textPrimary }}>Un solo ADN para todos.</b>
        <span style={{ fontSize: 13, color: ds.textSecondary }}> Tu Claude lo lee antes de crear cosas y de armar flujos para los agentes. Si falta un dato, lo pide; no lo inventa.</span>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
        {(d?.agentes || []).filter((a) => ADN_POR_AGENTE[a.slug]).map((a) => (
          <section key={a.slug} style={card(LOOK[ADN_POR_AGENTE[a.slug][0]].color)}>
            <b style={{ color: ds.textPrimary }}>{a.nombre}</b>
            <div style={{ fontSize: 12.5, color: ds.textSecondary, marginBottom: 8 }}>{a.descripcion}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {ADN_POR_AGENTE[a.slug].map((id) => {
                const ok = !estadoBloque(datos, bloque(id)).faltan.length;
                return <span key={id} style={pill(ok)}>{ok ? '✓' : 'Falta'} {bloque(id).corto}</span>;
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

function Conexiones({ c }: { c: Datos['conexiones'] }) {
  const items: { nombre: string; ok?: boolean; to?: string }[] = [
    { nombre: 'Claude', ok: c.claude, to: '/conexion-claude' },
    { nombre: 'Google Drive', ok: c.drive, to: '/conexion-drive' },
    { nombre: 'Meta Ads', ok: c.meta, to: '/integraciones' },
    { nombre: 'Instagram' },
    { nombre: 'Imágenes y video IA' },
  ];
  return (
    <section style={card('#1f9d55')}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <span style={{ display: 'grid', placeItems: 'center', width: 32, height: 32, borderRadius: 10, background: '#1f9d551a', color: '#1f9d55' }}>
          <IconPlug size={19} aria-hidden />
        </span>
        <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: ds.textPrimary }}>Conexiones</h2>
      </header>
      {items.map((x) => (
        <Fila key={x.nombre} k={x.nombre}>
          {x.ok ? (
            <b style={{ color: ds.successText, fontWeight: 600 }}>● Conectado</b>
          ) : x.to ? (
            <Link to={x.to} style={{ ...primary, padding: '6px 12px', fontSize: 12 }}>Conectar</Link>
          ) : (
            <span style={{ color: ds.textMuted }}>Próximamente</span>
          )}
        </Fila>
      ))}
    </section>
  );
}

function Aprendizajes({ datos, canEdit, editar }: { datos: Cerebro; canEdit: boolean; editar: () => void }) {
  return (
    <section style={card('#0696be')}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <span style={caja('#0696be')}><IconBulb size={19} aria-hidden /></span>
        <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: ds.textPrimary }}>{SECCIONES.aprendizajes.titulo}</h2>
      </header>
      {datos.aprendizajes.length ? (
        datos.aprendizajes.map((r, i) => <Fila key={i} k={r.tema || '—'}>{r.texto}</Fila>)
      ) : (
        <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>{SECCIONES.aprendizajes.vacio}</p>
      )}
      {canEdit ? <button type="button" style={dashed('#0696be')} onClick={editar}>+ Agregar aprendizaje</button> : null}
    </section>
  );
}

function PanelAprendizajes({ datos, onCerrar, onGuardar }: { datos: Cerebro; onCerrar: () => void; onGuardar: (rows: Fila2[]) => Promise<void> }) {
  const [rows, setRows] = useState<Fila2[]>(() => (datos.aprendizajes.length ? datos.aprendizajes : [{ tema: '', texto: '' }]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cambiar = (i: number, key: string, v: string) => setRows(rows.map((x, j) => (j === i ? { ...x, [key]: v } : x)));
  const guardar = async () => {
    setBusy(true);
    setError('');
    try {
      await onGuardar(rows);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div role="dialog" aria-modal="true" aria-label="Aprendizajes" style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,17,52,.45)', display: 'flex', justifyContent: 'flex-end' }}>
      <div style={{ width: 'min(480px, 100%)', background: ds.bgCard, height: '100%', overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <b style={{ fontSize: 16, color: ds.textPrimary }}>{SECCIONES.aprendizajes.titulo}</b>
        {rows.map((r, i) => (
          <div key={i} style={{ border: `1px solid ${ds.borderCard}`, borderLeft: '4px solid #0696be', borderRadius: 12, padding: 12, display: 'grid', gap: 10 }}>
            <label style={label}>Tema<input style={input} value={r.tema || ''} onChange={(e) => cambiar(i, 'tema', e.target.value)} /></label>
            <label style={label}>Qué aprendimos<textarea style={{ ...area, minHeight: 76 }} value={r.texto || ''} onChange={(e) => cambiar(i, 'texto', e.target.value)} /></label>
            <div><button type="button" style={{ ...soft, color: ds.dangerText }} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Quitar</button></div>
          </div>
        ))}
        <button type="button" style={{ ...dashed('#0696be'), marginTop: 0 }} onClick={() => setRows([...rows, { tema: '', texto: '' }])}>+ Agregar aprendizaje</button>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" style={{ ...primary, flex: 1, justifyContent: 'center' }} disabled={busy} onClick={() => void guardar()}>Guardar</button>
          <button type="button" style={soft} disabled={busy} onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}

export default function CerebroPage() {
  const { organization } = useAuth();
  const canEdit = useCanEdit();
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const [vista, setVista] = useState<'ficha' | 'crear' | 'uso'>('ficha');
  const [editando, setEditando] = useState<BloqueId | null>(null);
  const [aprendiendo, setAprendiendo] = useState(false);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let off = false;
    const leer = () =>
      getJson<Datos>(`${API}?t=${Date.now()}`, 'No se pudo abrir el ADN de marca')
        .then((r) => {
          if (off) return;
          setD(r);
          setError('');
        })
        .catch((e: Error) => !off && setError(e.message));
    void leer();
    // Al volver a la pestaña se ve lo que Claude haya guardado mientras tanto.
    const onFocus = () => void leer();
    window.addEventListener('focus', onFocus);
    return () => {
      off = true;
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const guardar = async (cambios: Record<string, unknown>) => {
    setD(await sendJson<Datos>(API, 'PUT', cambios));
  };
  const copiar = () => {
    void navigator.clipboard.writeText(FRASE).then(() => {
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    });
  };

  const nombre = organization?.name || 'Tu empresa';
  const chips: HeroChip[] = d
    ? [
        { n: `${completo(d.cerebro)} %`, label: 'completo' },
        { n: d.cerebro.ofertas.length, label: d.cerebro.ofertas.length === 1 ? 'oferta' : 'ofertas' },
        { n: d.cerebro.aprendizajes.length, label: d.cerebro.aprendizajes.length === 1 ? 'aprendizaje' : 'aprendizajes' },
      ]
    : [];
  const tab = (id: typeof vista, texto: string) => (
    <button type="button" aria-pressed={vista === id} onClick={() => setVista(id)} style={{ ...soft, borderRadius: 999, fontWeight: 700, ...(vista === id ? { background: '#081134', border: '1px solid #081134', color: '#fff' } : {}) }}>
      {texto}
    </button>
  );

  return (
    <Page>
      <CreativeHeader kicker={`Marketing · ${nombre}`} line1="El ADN" line2="de tu marca" sub="Lo creas una vez y todo el marketing se hace a partir de aquí." chips={chips} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!d && !error ? <p style={{ fontSize: 13, color: ds.textSecondary }}>Cargando…</p> : null}
      {d ? (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {tab('ficha', 'Mi ADN de marca')}
            {canEdit ? tab('crear', 'Crear el ADN') : null}
            {tab('uso', 'Cómo lo usan los agentes')}
            {copiado ? <span style={{ fontSize: 12.5, color: ds.textSecondary }}>Frase copiada. Pégala en tu Claude.</span> : null}
          </div>
          {vista === 'ficha' ? (
            <>
              <Portada datos={d.cerebro} nombre={nombre} />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, alignItems: 'start' }}>
                {BLOQUES_ADN.map((b) => (
                  <Ficha key={b.id} b={b} datos={d.cerebro} canEdit={canEdit} editar={() => setEditando(b.id)} />
                ))}
                <Aprendizajes datos={d.cerebro} canEdit={canEdit} editar={() => setAprendiendo(true)} />
                <Conexiones c={d.conexiones} />
              </div>
            </>
          ) : vista === 'crear' ? (
            <PasoAPaso datos={d.cerebro} claude={d.conexiones.claude} onGuardar={guardar} onTerminar={() => setVista('ficha')} copiar={copiar} />
          ) : (
            <Uso datos={d.cerebro} />
          )}
        </>
      ) : null}
      {d && editando ? (
        <Panel key={editando} b={bloque(editando)} datos={d.cerebro} onCerrar={() => setEditando(null)} onGuardar={async (c) => { await guardar(c); setEditando(null); }} />
      ) : null}
      {d && aprendiendo ? <PanelAprendizajes datos={d.cerebro} onCerrar={() => setAprendiendo(false)} onGuardar={async (rows) => { await guardar({ aprendizajes: rows }); setAprendiendo(false); }} /> : null}
    </Page>
  );
}
