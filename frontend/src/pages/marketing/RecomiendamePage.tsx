/**
 * «Recomiéndame todo»: la persona cuenta qué quiere vender, su Claude investiga y propone la base,
 * y ella la aprueba en cuatro bloques. Los entregables quedan bloqueados hasta que la base esté aprobada.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { IconBrandInstagram, IconCalendar, IconCheck, IconLock, IconMessage, IconSpeakerphone, IconSparkles, IconWorld, IconX } from '@tabler/icons-react';
import { Page } from '../../control/ui';
import { getJson } from '../../control/api';
import { sendJson } from '../../fisico/data';
import { CreativeHeader } from '../../design-system/CreativeHeader';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';
import { useCanEdit } from '../../marketing/useCanEdit';
import { area, input } from '../../marketing/shared';
import { abierto, aprobados, BLOQUES, EVIDENCIA, fraseParaClaude, PUNTOS, type Base, type Bloque, type PuntoId } from '../../marketing/base';

const API = '/api/cerebro/base';

const soft: CSSProperties = { ...buttonSt(false), cursor: 'pointer', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 };
const primary: CSSProperties = { ...soft, background: ds.brand, borderColor: ds.brand, color: ds.textOnBrand };
const card = (color: string): CSSProperties => ({ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderLeft: `5px solid ${color}`, borderRadius: 16, padding: '14px 16px' });
const label: CSSProperties = { display: 'grid', gap: 6, fontSize: 12, fontWeight: 600, color: ds.textSecondary };
const texto: CSSProperties = { margin: 0, fontSize: 13, lineHeight: 1.55, color: ds.textPrimary, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
const muted: CSSProperties = { margin: 0, fontSize: 13, lineHeight: 1.5, color: ds.textSecondary };
const row: CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' };

function Paso({ n, titulo, sub, activo = true }: { n: number; titulo: string; sub?: string; activo?: boolean }) {
  return (
    <div style={{ ...row, gap: 12, marginTop: 8 }}>
      <i style={{ fontStyle: 'normal', width: 34, height: 34, borderRadius: 11, display: 'grid', placeItems: 'center', color: '#fff', fontWeight: 800, background: activo ? ds.brand : ds.textMuted }}>{n}</i>
      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: ds.textPrimary }}>{titulo}</h2>
      {sub ? <span style={{ fontSize: 12.5, color: ds.textSecondary }}>{sub}</span> : null}
    </div>
  );
}

function ParaClaude({ frase, conectado }: { frase: string; conectado: boolean }) {
  const [aviso, setAviso] = useState('');
  const copiar = () => {
    navigator.clipboard.writeText(frase).then(
      () => setAviso('Frase copiada. Pégala en tu Claude y vuelve aquí cuando termine.'),
      () => setAviso('No se pudo copiar sola. Selecciona la frase y cópiala.'),
    );
  };
  return (
    <section style={{ ...card(ds.brand), display: 'grid', gap: 10 }}>
      <b style={{ fontSize: 14, color: ds.textPrimary }}>Ahora le toca a tu Claude</b>
      {conectado ? (
        <>
          <p style={{ ...texto, background: ds.bgSubtle, borderRadius: 10, padding: '10px 12px', userSelect: 'all' }}>{frase}</p>
          <div style={row}>
            <button type="button" style={primary} onClick={copiar}>
              <IconSparkles size={16} aria-hidden />
              Copiar frase
            </button>
            {aviso ? <span role="status" style={{ fontSize: 12.5, color: ds.textSecondary }}>{aviso}</span> : null}
          </div>
        </>
      ) : (
        <>
          <p style={muted}>La investigación la hace tu Claude, conectado a KOVO. Conéctalo una vez y vuelve aquí.</p>
          <div>
            <Link to="/conexion-claude" style={primary}>Conectar Claude</Link>
          </div>
        </>
      )}
    </section>
  );
}

function FormIdea({ inicial, onGuardar, onCancelar }: { inicial: Base['idea']; onGuardar: (v: NonNullable<Base['idea']>) => Promise<void>; onCancelar?: () => void }) {
  const [v, setV] = useState(inicial ?? { que_vendo: '', pais: '', ya_vendido: '', enlaces: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const guardar = async () => {
    setBusy(true);
    setError('');
    try {
      await onGuardar(v);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <section style={{ ...card(ds.brand), display: 'grid', gap: 14, maxWidth: 720 }}>
      <div>
        <h2 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 700, color: ds.textPrimary }}>Tengo una idea, recomiéndame todo</h2>
        <p style={muted}>Cuenta qué quieres vender. Se investiga tu mercado y te llega propuesto tu mercado, tu posición, tu venta y tu plan. Tú apruebas.</p>
      </div>
      <label style={label}>
        ¿Qué quieres vender?
        <textarea style={{ ...area, minHeight: 90 }} value={v.que_vendo} placeholder="Un servicio de automatización de ventas para importadores que venden por WhatsApp" onChange={(e) => setV({ ...v, que_vendo: e.target.value })} />
      </label>
      <label style={label}>
        ¿En qué país?
        <input style={input} value={v.pais} placeholder="Colombia" onChange={(e) => setV({ ...v, pais: e.target.value })} />
      </label>
      <label style={label}>
        ¿Ya lo has vendido?
        <input style={input} value={v.ya_vendido} placeholder="Todavía no · A pocos clientes · Sí, hace años" onChange={(e) => setV({ ...v, ya_vendido: e.target.value })} />
      </label>
      <label style={label}>
        ¿Tienes página, Instagram o algo que deba ver? (opcional)
        <input style={input} value={v.enlaces} placeholder="Pega los enlaces" onChange={(e) => setV({ ...v, enlaces: e.target.value })} />
      </label>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div style={row}>
        <button type="button" style={primary} disabled={busy || !v.que_vendo.trim()} onClick={() => void guardar()}>
          Guardar
        </button>
        {onCancelar ? (
          <button type="button" style={soft} disabled={busy} onClick={onCancelar}>Cancelar</button>
        ) : null}
      </div>
    </section>
  );
}

const TONO: Record<'good' | 'info' | 'warn' | 'neutral', CSSProperties> = {
  good: { background: ds.successBg, color: ds.successText },
  info: { background: ds.infoBg, color: ds.infoText },
  warn: { background: ds.warningBg, color: ds.warningText },
  neutral: { background: ds.bgSubtle, color: ds.textSecondary },
};

function Investigacion({ inv }: { inv: NonNullable<Base['investigacion']> }) {
  const [ver, setVer] = useState(false);
  const bloque = (t: string, c: ReactNode) => (
    <div style={{ display: 'grid', gap: 5 }}>
      <b style={{ fontSize: 12, color: ds.textSecondary }}>{t}</b>
      {c}
    </div>
  );
  return (
    <section style={{ ...card('#1f9d55'), display: 'grid', gap: 14 }}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <p style={{ ...texto, flex: '1 1 320px' }}>{inv.resumen}</p>
        <button type="button" style={soft} aria-expanded={ver} onClick={() => setVer(!ver)}>
          {ver ? 'Ocultar la investigación' : 'Ver la investigación'}
        </button>
      </div>
      {ver ? (
        <>
          {inv.competencia ? bloque('Competencia', <p style={texto}>{inv.competencia}</p>) : null}
          {inv.anuncios ? bloque('Qué está funcionando', <p style={texto}>{inv.anuncios}</p>) : null}
          {inv.anuncios_revisados?.length
            ? bloque(
                'Anuncios de la competencia, del que más tiempo lleva al que menos',
                <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 8 }}>
                  {inv.anuncios_revisados.map((a, i) => (
                    <li key={i} style={{ fontSize: 12.5, lineHeight: 1.55, background: ds.bgSubtle, borderRadius: 10, padding: '8px 10px', overflowWrap: 'anywhere' }}>
                      <div style={{ ...row, gap: 6 }}>
                        <b>{a.anunciante || 'Anunciante'}</b>
                        <span style={{ color: ds.textSecondary }}>{a.dias_activo == null ? 'días activo: no se ven' : `${a.dias_activo} días activo`}</span>
                        {a.escalando ? <span style={{ ...TONO.good, borderRadius: 999, padding: '1px 8px', fontWeight: 700, fontSize: 11.5 }}>Se repite en {a.copias} versiones</span> : null}
                      </div>
                      {a.angulo ? <div>Ángulo: {a.angulo}</div> : null}
                      {a.oferta ? <div>Oferta: {a.oferta}</div> : null}
                      {/^https?:\/\//i.test(a.enlace) ? (
                        <a href={a.enlace} target="_blank" rel="noopener noreferrer" style={{ color: ds.brand }}>Ver el anuncio</a>
                      ) : null}
                    </li>
                  ))}
                </ul>,
              )
            : null}
          {inv.ganadores ? bloque('Ángulos y ofertas ganadoras', <p style={texto}>{inv.ganadores}</p>) : null}
          {inv.dolores ? bloque('De qué se queja el cliente', <p style={texto}>{inv.dolores}</p>) : null}
          {bloque(
            'Fuentes',
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.6, overflowWrap: 'anywhere' }}>
              {inv.fuentes.map((f, i) => (
                <li key={i}>
                  {/^https?:\/\//i.test(f) ? (
                    <a href={f} target="_blank" rel="noopener noreferrer" style={{ color: ds.brand }}>{f}</a>
                  ) : (
                    f
                  )}
                </li>
              ))}
            </ul>,
          )}
        </>
      ) : null}
    </section>
  );
}

type Modo = { tipo: 'modificar' | 'otra'; id: PuntoId; rev: number; valor: string };

function TarjetaBloque({ bloque, n, base, canEdit, busy, aprobar, abrir }: { bloque: Bloque; n: number; base: Base; canEdit: boolean; busy: boolean; aprobar: () => void; abrir: (m: Modo) => void }) {
  const libre = abierto(base, bloque.id);
  const puntos = bloque.puntos.map((def) => ({ def, p: base.puntos[def.id] }));
  const listo = puntos.every(({ p }) => p?.estado === 'aprobado');
  const completo = puntos.every(({ p }) => p && p.estado !== 'otra');
  return (
    <section style={{ ...card(libre ? bloque.color : ds.borderCard), display: 'grid', gap: 4, ...(libre && !listo ? { boxShadow: `0 0 0 4px ${bloque.color}22` } : null), ...(libre ? null : { background: ds.bgSubtle }) }}>
      <div style={{ ...row, justifyContent: 'space-between', paddingBottom: 6 }}>
        <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: libre ? ds.textPrimary : ds.textSecondary }}>
          {n}. {bloque.titulo}
        </h3>
        {!libre ? (
          <span style={{ ...row, gap: 6, fontSize: 12, fontWeight: 600, color: ds.textSecondary }}>
            <IconLock size={15} aria-hidden />
            Se abre al aprobar lo anterior
          </span>
        ) : listo ? (
          <span style={{ ...row, gap: 6, fontSize: 12, fontWeight: 700, color: ds.successText }}>
            <IconCheck size={16} aria-hidden />
            Aprobado
          </span>
        ) : null}
      </div>
      {puntos.map(({ def, p }) => (
        <div key={def.id} data-punto={def.id} style={{ borderTop: `1px solid ${ds.borderCard}`, padding: '12px 0', display: 'grid', gap: 8 }}>
          <div style={{ ...row, justifyContent: 'space-between' }}>
            <b style={{ fontSize: 13.5, color: libre ? ds.textPrimary : ds.textSecondary }}>{def.titulo}</b>
            {libre && p?.estado === 'otra' ? (
              <span style={{ fontSize: 12, fontWeight: 700, color: ds.textSecondary }}>Pediste otra propuesta</span>
            ) : libre && p?.estado === 'revisar' ? (
              <span style={{ fontSize: 12, fontWeight: 700, color: '#a3650a' }}>Cambió algo anterior: revísalo</span>
            ) : null}
          </div>
          {libre && p ? (
            <>
              {p.evidencia && EVIDENCIA[p.evidencia] ? (
                <span style={{ ...TONO[EVIDENCIA[p.evidencia].tono], justifySelf: 'start', borderRadius: 999, padding: '2px 10px', fontSize: 11.5, fontWeight: 700 }}>
                  {EVIDENCIA[p.evidencia].texto}
                </span>
              ) : null}
              <p style={texto}>{p.texto}</p>
              {p.validar ? (
                <p style={{ ...muted, fontSize: 12.5, ...TONO.warn, borderRadius: 10, padding: '8px 10px' }}>
                  <b>Comprueba esto antes de gastar dinero: </b>
                  {p.validar}
                </p>
              ) : null}
              {p.porque ? (
                <p style={{ ...muted, fontSize: 12.5, background: ds.bgSubtle, borderRadius: 10, padding: '8px 10px' }}>
                  <b>Por qué: </b>
                  {p.porque}
                </p>
              ) : null}
              {p.estado === 'otra' && p.nota ? <p style={{ ...muted, fontSize: 12.5 }}>Tu nota: {p.nota}</p> : null}
              {canEdit ? (
                <div style={row}>
                  <button type="button" style={soft} disabled={busy} onClick={() => abrir({ tipo: 'modificar', id: def.id, rev: p.rev, valor: p.texto })}>Modificar</button>
                  {p.estado !== 'otra' ? (
                    <button type="button" style={soft} disabled={busy} onClick={() => abrir({ tipo: 'otra', id: def.id, rev: p.rev, valor: '' })}>Dame otra</button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            <p style={{ ...muted, fontSize: 12.5 }}>{def.que}</p>
          )}
        </div>
      ))}
      {libre && !listo && completo && canEdit ? (
        <div style={{ borderTop: `1px solid ${ds.borderCard}`, paddingTop: 12 }}>
          <button type="button" style={primary} disabled={busy} onClick={aprobar}>Conservar y aprobar «{bloque.titulo}»</button>
        </div>
      ) : null}
    </section>
  );
}

function Panel({ modo, hayPosteriores, onCerrar, onGuardar }: { modo: Modo; hayPosteriores: boolean; onCerrar: () => void; onGuardar: (valor: string) => Promise<void> }) {
  const bloque = BLOQUES.find((x) => x.puntos.some((p) => p.id === modo.id))!;
  const def = { ...PUNTOS.find((p) => p.id === modo.id)!, color: bloque.color };
  const [valor, setValor] = useState(modo.valor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const otra = modo.tipo === 'otra';
  const guardar = async () => {
    setBusy(true);
    setError('');
    try {
      await onGuardar(valor);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div role="dialog" aria-modal="true" aria-label={def.titulo} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,17,52,.45)', display: 'flex', justifyContent: 'flex-end' }}>
      <div style={{ width: 'min(480px, 100%)', background: ds.bgCard, display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ padding: '18px 20px', background: `linear-gradient(135deg, ${def.color}, ${def.color}bb)`, color: '#fff', display: 'flex', alignItems: 'center', gap: 12 }}>
          <b style={{ flex: 1, fontSize: 16 }}>{def.titulo}</b>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ background: 'rgba(255,255,255,.2)', border: 0, borderRadius: 9, color: '#fff', padding: 6, cursor: 'pointer', display: 'grid' }}>
            <IconX size={19} aria-hidden />
          </button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={{ ...label, flex: otra ? undefined : 1, gridTemplateRows: otra ? undefined : 'auto 1fr' }}>
            {otra ? '¿Qué quieres distinto? (opcional)' : 'Escríbelo como lo quieres'}
            <textarea style={{ ...area, minHeight: otra ? 120 : 260 }} value={valor} placeholder={otra ? 'Más barata, para tiendas de ropa, sin mensualidad…' : ''} onChange={(e) => setValor(e.target.value)} />
          </label>
          {hayPosteriores ? <p style={muted}>Lo que ya aprobaste después de este punto quedará marcado para que lo revises. No se borra nada.</p> : null}
          {error ? <Notice tone="bad">{error}</Notice> : null}
        </div>
        <div style={{ display: 'flex', gap: 8, padding: 16, borderTop: `1px solid ${ds.borderCard}` }}>
          <button type="button" style={{ ...primary, flex: 1, justifyContent: 'center' }} disabled={busy || (!otra && !valor.trim())} onClick={() => void guardar()}>
            {otra ? 'Pedir otra' : 'Guardar'}
          </button>
          <button type="button" style={soft} disabled={busy} onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}

const ENTREGABLES = [
  { nombre: 'Instagram', que: 'Nombre, bio, logo y primeras 9 publicaciones', Icon: IconBrandInstagram },
  { nombre: 'Flujo de WhatsApp', que: 'Guion de venta, objeciones y seguimiento', Icon: IconMessage },
  { nombre: 'Página web', que: 'Con la oferta y botón a WhatsApp', Icon: IconWorld },
  { nombre: 'Calendario de contenido', que: '2 semanas con guiones', Icon: IconCalendar },
  { nombre: 'Anuncios', que: '3 anuncios a WhatsApp', Icon: IconSpeakerphone },
];

export default function RecomiendamePage() {
  const canEdit = useCanEdit();
  const [b, setB] = useState<Base | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [modo, setModo] = useState<Modo | null>(null);
  const [editandoIdea, setEditandoIdea] = useState(false);

  useEffect(() => {
    let off = false;
    const leer = () =>
      getJson<Base>(`${API}?t=${Date.now()}`, 'No se pudo abrir la base')
        .then((r) => {
          if (off) return;
          setB(r);
          setError('');
        })
        .catch((e: Error) => !off && setError(e.message));
    void leer();
    // Al volver de Claude se ve lo que haya dejado.
    const onFocus = () => void leer();
    window.addEventListener('focus', onFocus);
    return () => {
      off = true;
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const aprobar = async (bloque: Bloque) => {
    if (!b) return;
    setBusy(true);
    setError('');
    try {
      const revs = Object.fromEntries(bloque.puntos.map((p) => [p.id, b.puntos[p.id]?.rev]));
      setB(await sendJson<Base>(`${API}/bloques/${bloque.id}/aprobar`, 'POST', { revs }));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const guardarPunto = async (m: Modo, valor: string) => {
    setB(
      m.tipo === 'otra'
        ? await sendJson<Base>(`${API}/puntos/${m.id}/otra`, 'POST', { rev: m.rev, nota: valor })
        : await sendJson<Base>(`${API}/puntos/${m.id}`, 'PUT', { rev: m.rev, texto: valor }),
    );
    setModo(null);
  };

  const frase = b ? fraseParaClaude(b) : null;
  const posteriores = (id: PuntoId) => PUNTOS.slice(PUNTOS.findIndex((p) => p.id === id) + 1).some((p) => b?.puntos[p.id]?.estado === 'aprobado');

  return (
    <Page>
      <CreativeHeader
        kicker="Marketing · Recomiéndame todo"
        line1="Primero la base,"
        line2="después se ejecuta"
        sub="Se investiga tu mercado, apruebas la base en 4 bloques y solo entonces se crea lo demás."
        chips={b?.idea ? [{ n: `${aprobados(b)} de ${BLOQUES.length}`, label: 'bloques aprobados' }] : []}
      />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!b && !error ? <p style={muted}>Cargando…</p> : null}
      {b && (!b.idea || editandoIdea) ? (
        canEdit ? (
          <FormIdea
            inicial={b.idea}
            onCancelar={b.idea ? () => setEditandoIdea(false) : undefined}
            onGuardar={async (v) => {
              setB(await sendJson<Base>(`${API}/idea`, 'PUT', v));
              setEditandoIdea(false);
            }}
          />
        ) : (
          <p style={muted}>Todavía no hay nada aquí. Lo empieza el dueño o un administrador de la empresa.</p>
        )
      ) : null}
      {b?.idea && !editandoIdea ? (
        <>
          <section style={{ ...card('#7c4ddb'), ...row, justifyContent: 'space-between' }}>
            <div style={{ flex: '1 1 320px', display: 'grid', gap: 4 }}>
              <b style={{ fontSize: 12, color: ds.textSecondary }}>Tu idea{b.idea.pais ? ` · ${b.idea.pais}` : ''}</b>
              <p style={texto}>{b.idea.que_vendo}</p>
            </div>
            {canEdit ? <button type="button" style={soft} onClick={() => setEditandoIdea(true)}>Modificar</button> : null}
          </section>
          {frase && canEdit ? <ParaClaude key={frase} frase={frase} conectado={b.claude} /> : null}
          <Paso n={1} titulo="Investigación de mercado" />
          {b.investigacion ? <Investigacion inv={b.investigacion} /> : <p style={muted}>Aquí va a aparecer lo que encuentre tu Claude, con sus fuentes.</p>}
          <Paso n={2} titulo="Aprueba la base" sub="En orden. Modifica o pide otro en cualquier punto, y aprueba cada bloque con un clic." activo={Boolean(b.investigacion)} />
          <div style={{ display: 'grid', gap: 10 }}>
            {BLOQUES.map((bloque, i) => (
              <TarjetaBloque key={bloque.id} bloque={bloque} n={i + 1} base={b} canEdit={canEdit} busy={busy} aprobar={() => void aprobar(bloque)} abrir={setModo} />
            ))}
          </div>
          <Paso n={3} titulo="Ejecutar" sub={b.listo ? 'Tu base está aprobada. Estos entregables se van activando en KOVO uno por uno.' : 'Se desbloquea cuando los 4 bloques estén aprobados.'} activo={b.listo} />
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            {ENTREGABLES.map(({ nombre, que, Icon }) => (
              <div key={nombre} style={{ border: `2px dashed ${ds.borderCard}`, borderRadius: 16, padding: 16, textAlign: 'center', display: 'grid', gap: 6, justifyItems: 'center', background: ds.bgSubtle, color: ds.textSecondary }}>
                <Icon size={28} aria-hidden />
                <b style={{ fontSize: 13.5 }}>{nombre}</b>
                <span style={{ fontSize: 11.5, lineHeight: 1.4 }}>{que}</span>
                <em style={{ ...row, gap: 5, fontStyle: 'normal', fontSize: 11, fontWeight: 700 }}>
                  {b.listo ? null : <IconLock size={13} aria-hidden />}
                  {b.listo ? 'Próximamente' : 'Bloqueado'}
                </em>
              </div>
            ))}
          </div>
        </>
      ) : null}
      {modo ? <Panel key={`${modo.tipo}-${modo.id}`} modo={modo} hayPosteriores={posteriores(modo.id)} onCerrar={() => setModo(null)} onGuardar={(v) => guardarPunto(modo, v)} /> : null}
    </Page>
  );
}
