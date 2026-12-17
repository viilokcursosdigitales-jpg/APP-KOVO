/**
 * Cerebro de marketing: empresa, marca, ofertas, avatares, conexiones y aprendizajes.
 * Se edita en un panel lateral, una sección a la vez. Claude lo lee y lo llena desde su conector.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { IconBox, IconBuilding, IconBulb, IconPalette, IconPencil, IconPlug, IconSparkles, IconUsers, IconX } from '@tabler/icons-react';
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
import { completo, SECCIONES, type Cerebro, type SeccionId } from '../../marketing/cerebro';

type Datos = { cerebro: Cerebro; conexiones: { claude: boolean; drive: boolean; meta: boolean } };

const API = '/api/cerebro';
const FRASE =
  'Vamos a llenar el Cerebro de marketing de mi empresa en KOVO. Lee lo que ya hay con kovo_cerebro y entrevístame con pocas preguntas cada vez. Antes de guardar con kovo_guardar_cerebro, enséñame lo que vas a escribir.';

const LOOK: Record<SeccionId, { color: string; Icon: typeof IconBox }> = {
  empresa: { color: '#2f6fe4', Icon: IconBuilding },
  marca: { color: '#7c4ddb', Icon: IconPalette },
  ofertas: { color: '#e08a14', Icon: IconBox },
  avatares: { color: '#e0457b', Icon: IconUsers },
  aprendizajes: { color: '#0696be', Icon: IconBulb },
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

function Tarjeta({ id, datos, canEdit, editar }: { id: SeccionId; datos: Cerebro; canEdit: boolean; editar: () => void }) {
  const def = SECCIONES[id];
  const { color, Icon } = LOOK[id];
  let cuerpo: ReactNode;
  let vacia: boolean;
  if (def.kind === 'campos') {
    const v = datos[id] as Record<string, unknown>;
    const llenos = def.campos.filter((c) => v[c.key]);
    const colores = id === 'marca' ? datos.marca.colores : [];
    vacia = !llenos.length && !colores.length;
    cuerpo = (
      <>
        {colores.length ? (
          <Fila k="Colores">
            <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {colores.map((c, i) => (
                <i key={i} title={c} style={{ width: 28, height: 28, borderRadius: 9, background: c, border: `1px solid ${ds.borderCard}` }} />
              ))}
            </span>
          </Fila>
        ) : null}
        {llenos.map((c) => (
          <Fila key={c.key} k={c.label}>{String(v[c.key])}</Fila>
        ))}
      </>
    );
  } else {
    const rows = datos[id] as Record<string, string>[];
    vacia = !rows.length;
    cuerpo = rows.map((r, i) => {
      const [titulo, ...resto] = def.campos;
      const texto = resto.map((c) => r[c.key]).filter(Boolean).join(' · ');
      return (
        <Fila key={i} k={r[titulo.key] || '—'}>{texto}</Fila>
      );
    });
  }
  return (
    <section style={card(color)}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <span style={{ display: 'grid', placeItems: 'center', width: 32, height: 32, borderRadius: 10, background: `${color}1a`, color }}>
          <Icon size={19} aria-hidden />
        </span>
        <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: ds.textPrimary, flex: 1 }}>{def.titulo}</h2>
        {canEdit && !vacia ? (
          <button type="button" style={soft} onClick={editar} aria-label={`Editar ${def.titulo}`}>
            <IconPencil size={15} aria-hidden />
            Editar
          </button>
        ) : null}
      </header>
      {vacia ? <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary, lineHeight: 1.5 }}>{def.vacio}</p> : cuerpo}
      {canEdit && (vacia || def.kind === 'lista') ? (
        <button type="button" style={dashed(color)} onClick={editar}>
          {def.kind === 'lista' ? `+ Agregar ${def.uno}` : '+ Llenar'}
        </button>
      ) : null}
    </section>
  );
}

function Panel({ id, datos, onCerrar, onGuardar }: { id: SeccionId; datos: Cerebro; onCerrar: () => void; onGuardar: (valor: unknown) => Promise<void> }) {
  const def = SECCIONES[id];
  const { color, Icon } = LOOK[id];
  const vacia = () => Object.fromEntries(def.campos.map((c) => [c.key, ''])) as Record<string, string>;
  const [obj, setObj] = useState<Record<string, string>>(() => (def.kind === 'campos' ? (datos[id] as unknown as Record<string, string>) : {}));
  const [colores, setColores] = useState<string[]>(datos.marca.colores);
  const [rows, setRows] = useState<Record<string, string>[]>(() => {
    if (def.kind !== 'lista') return [];
    const r = datos[id] as Record<string, string>[];
    return r.length ? r : [vacia()];
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const guardar = async () => {
    setBusy(true);
    setError('');
    try {
      await onGuardar(def.kind === 'lista' ? rows : id === 'marca' ? { ...obj, colores } : obj);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const campo = (c: (typeof def.campos)[number], value: string, set: (v: string) => void) => (
    <label key={c.key} style={label}>
      {c.label}
      {c.largo ? (
        <textarea style={{ ...area, minHeight: 84 }} value={value} placeholder={c.ayuda} onChange={(e) => set(e.target.value)} />
      ) : (
        <input style={input} value={value} placeholder={c.ayuda} onChange={(e) => set(e.target.value)} />
      )}
    </label>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label={def.titulo} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,17,52,.45)', display: 'flex', justifyContent: 'flex-end' }}>
      <div style={{ width: 'min(460px, 100%)', background: ds.bgCard, display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ padding: '18px 20px', background: `linear-gradient(135deg, ${color}, ${color}bb)`, color: '#fff', display: 'flex', alignItems: 'center', gap: 12 }}>
          <Icon size={26} aria-hidden />
          <b style={{ flex: 1, fontSize: 16 }}>{def.titulo}</b>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ background: 'rgba(255,255,255,.2)', border: 0, borderRadius: 9, color: '#fff', padding: 6, cursor: 'pointer', display: 'grid' }}>
            <IconX size={19} aria-hidden />
          </button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {def.kind === 'campos' ? (
            <>
              {id === 'marca' ? (
                <div style={label}>
                  Colores
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {colores.map((c, i) => (
                      <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <input type="color" value={c} aria-label={`Color ${i + 1}`} onChange={(e) => setColores(colores.map((x, j) => (j === i ? e.target.value : x)))} style={{ width: 36, height: 34, padding: 2, border: `1px solid ${ds.borderCard}`, borderRadius: 9, background: ds.bgCard }} />
                        <button type="button" style={{ ...soft, padding: '4px 7px' }} aria-label={`Quitar color ${i + 1}`} onClick={() => setColores(colores.filter((_, j) => j !== i))}>×</button>
                      </span>
                    ))}
                    {colores.length < 8 ? (
                      <button type="button" style={soft} onClick={() => setColores([...colores, '#1d5bd8'])}>+ Color</button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {def.campos.map((c) => campo(c, obj[c.key] || '', (v) => setObj({ ...obj, [c.key]: v })))}
            </>
          ) : (
            <>
              {rows.map((r, i) => (
                <div key={i} style={{ border: `1px solid ${ds.borderCard}`, borderLeft: `4px solid ${color}`, borderRadius: 12, padding: 12, display: 'grid', gap: 10 }}>
                  {def.campos.map((c) => campo(c, r[c.key] || '', (v) => setRows(rows.map((x, j) => (j === i ? { ...x, [c.key]: v } : x)))))}
                  <div>
                    <button type="button" style={{ ...soft, color: ds.dangerText }} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                      Quitar
                    </button>
                  </div>
                </div>
              ))}
              <button type="button" style={{ ...dashed(color), marginTop: 0 }} onClick={() => setRows([...rows, vacia()])}>
                + Agregar {def.uno}
              </button>
            </>
          )}
          {error ? <Notice tone="bad">{error}</Notice> : null}
        </div>
        <div style={{ display: 'flex', gap: 8, padding: 16, borderTop: `1px solid ${ds.borderCard}` }}>
          <button type="button" style={{ ...primary, flex: 1, justifyContent: 'center' }} disabled={busy} onClick={() => void guardar()}>
            Guardar
          </button>
          <button type="button" style={soft} disabled={busy} onClick={onCerrar}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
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

export default function CerebroPage() {
  const { organization } = useAuth();
  const canEdit = useCanEdit();
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState<SeccionId | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let off = false;
    const leer = () =>
      getJson<Datos>(`${API}?t=${Date.now()}`, 'No se pudo abrir el Cerebro')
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

  const guardar = async (id: SeccionId, valor: unknown) => {
    setD(await sendJson<Datos>(API, 'PUT', { [id]: valor }));
    setEditando(null);
  };
  const copiar = () => {
    void navigator.clipboard.writeText(FRASE).then(() => {
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    });
  };

  const chips: HeroChip[] = d
    ? [
        { n: `${completo(d.cerebro)} %`, label: 'completo' },
        { n: d.cerebro.ofertas.length, label: d.cerebro.ofertas.length === 1 ? 'oferta' : 'ofertas' },
        { n: d.cerebro.aprendizajes.length, label: d.cerebro.aprendizajes.length === 1 ? 'aprendizaje' : 'aprendizajes' },
      ]
    : [];
  const tarjeta = (id: SeccionId) => <Tarjeta id={id} datos={d!.cerebro} canEdit={canEdit} editar={() => setEditando(id)} />;
  const columna: CSSProperties = { flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 };

  return (
    <Page>
      <CreativeHeader kicker={`Marketing · ${organization?.name || 'Tu empresa'}`} line1="El cerebro" line2="de tu empresa" sub="Lo llenas una vez y todo el marketing se crea a partir de aquí." chips={chips} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!d && !error ? <p style={{ fontSize: 13, color: ds.textSecondary }}>Cargando…</p> : null}
      {d ? (
        <>
          {canEdit ? (
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              {copiado ? <span style={{ fontSize: 12.5, color: ds.textSecondary }}>Frase copiada. Pégala en tu Claude.</span> : null}
              {d.conexiones.claude ? (
                <button type="button" style={soft} onClick={copiar}>
                  <IconSparkles size={16} aria-hidden />
                  Que Claude lo llene conmigo
                </button>
              ) : (
                <Link to="/conexion-claude" style={soft}>
                  <IconSparkles size={16} aria-hidden />
                  Conectar Claude para llenarlo conmigo
                </Link>
              )}
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div style={columna}>
              {tarjeta('empresa')}
              {tarjeta('ofertas')}
            </div>
            <div style={columna}>
              {tarjeta('marca')}
              {tarjeta('avatares')}
            </div>
            <div style={columna}>
              <Conexiones c={d.conexiones} />
              {tarjeta('aprendizajes')}
            </div>
          </div>
        </>
      ) : null}
      {d && editando ? <Panel key={editando} id={editando} datos={d.cerebro} onCerrar={() => setEditando(null)} onGuardar={(v) => guardar(editando, v)} /> : null}
    </Page>
  );
}
