/**
 * Creativos: se elige por dónde se va a vender y se trabajan las piezas en el tablero de ese camino.
 * Son las mismas piezas de Producción creativa, separadas por destino.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { IconPlus, IconSparkles, IconX } from '@tabler/icons-react';
import { Link } from 'react-router-dom';
import { Page } from '../../control/ui';
import { getJson } from '../../control/api';
import { sendJson } from '../../fisico/data';
import type { EstadoIa } from '../../marketing/ia';
import { useAuth } from '../../auth/AuthContext';
import { CreativeHeader } from '../../design-system/CreativeHeader';
import { ds } from '../../design-system/ds';
import { buttonSt } from '../../fisico/format';
import { Notice } from '../../fisico/ui';
import { loadList, STAGES, useRows, type Funnel, type Piece, type Stage } from '../../marketing/api';
import type { Cerebro } from '../../marketing/cerebro';
import { DESTINOS, destinoDe, ESTADOS, kindLabel, piezasDe, SOCIAL, type Destino } from '../../marketing/creativos';
import { EstadoEditor } from '../../marketing/EstadoEditor';
import { PieceEditor } from '../../marketing/PieceEditor';
import { PieceThumb, usePieceImages } from '../../marketing/PieceImages';
import { area, input } from '../../marketing/shared';
import { useBoardDrag } from '../../marketing/useBoardDrag';
import { useCanEdit } from '../../marketing/useCanEdit';
import { DropSlot, Loading } from '../../marketing/ui';

const soft: CSSProperties = { ...buttonSt(false), cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 };
const primary: CSSProperties = { ...soft, background: ds.brand, border: `1px solid ${ds.brand}`, color: ds.textOnBrand };
const label: CSSProperties = { display: 'grid', gap: 6, fontSize: 12, fontWeight: 600, color: ds.textSecondary };
const tag: CSSProperties = { display: 'inline-block', fontSize: 11, fontWeight: 700, borderRadius: 6, padding: '2px 7px', background: ds.bgSubtle, color: ds.textSecondary };

type Nueva = { title: string; kind: string; segment: string; notes: string };
type Modo = 'ia' | 'mano';

function PanelNuevo({ destino, tipo, onCerrar, onCrear }: { destino: Destino; tipo: (typeof SOCIAL)[number] | null; onCerrar: () => void; onCrear: (n: Nueva, modo: Modo, prompt: string) => Promise<void> }) {
  const def = destinoDe(destino)!;
  const formatos = tipo ? tipo.formatos : def.formatos;
  const [adn, setAdn] = useState<Cerebro | null>(null);
  const [kind, setKind] = useState(formatos[0]);
  const [cliente, setCliente] = useState('');
  const [oferta, setOferta] = useState('');
  const [idea, setIdea] = useState('');
  const [busy, setBusy] = useState(false);
  const [conLlave, setConLlave] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Sin ADN también se puede crear: los dos selectores quedan vacíos.
    getJson<{ cerebro: Cerebro }>('/api/cerebro', 'No se pudo leer el ADN').then((r) => setAdn(r.cerebro), () => setAdn(null));
    // Sin llave propia (o sin permiso para verla) se usa la frase para el Claude de la persona.
    getJson<EstadoIa>('/api/ia', 'No se pudo leer la conexión').then((r) => setConLlave(r.conectada), () => setConLlave(false));
  }, []);

  const crear = async (modo: Modo) => {
    const title = idea.trim().split('\n')[0].slice(0, 160);
    if (!title) {
      setError('Escribe el prompt de lo que quieres crear.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onCrear({ title, kind, segment: cliente, notes: [oferta ? `Oferta: ${oferta}` : '', idea.trim()].filter(Boolean).join('\n') }, modo, idea.trim());
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const elegir = (texto: string, valor: string, set: (v: string) => void, opciones: { nombre: string }[]) => (
    <label style={label}>
      {texto}
      <select style={input} value={valor} onChange={(e) => set(e.target.value)}>
        <option value="">{opciones.length ? 'Elige…' : 'Aún no hay: llénalo en ADN de marca'}</option>
        {opciones.map((o) => (
          <option key={o.nombre} value={o.nombre}>
            {o.nombre}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="Nuevo creativo" style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,17,52,.45)', display: 'flex', justifyContent: 'flex-end' }}>
      <div style={{ width: 'min(460px, 100%)', background: ds.bgCard, height: '100%', overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1 }}>
            <b style={{ fontSize: 17, color: ds.textPrimary }}>Nuevo creativo</b>
            <div style={{ fontSize: 12.5, color: ds.textSecondary }}>Para: {def.nombre}{tipo ? ` · ${tipo.nombre}` : ''}</div>
          </div>
          <button type="button" style={{ ...soft, padding: 6 }} onClick={onCerrar} aria-label="Cerrar">
            <IconX size={17} aria-hidden />
          </button>
        </div>
        <label style={label}>
          Formato
          <select style={input} value={kind} onChange={(e) => setKind(e.target.value)}>
            {formatos.map((f) => (
              <option key={f} value={f}>
                {kindLabel(f)}
              </option>
            ))}
          </select>
        </label>
        {elegir('Cliente ideal (de tu ADN de marca)', cliente, setCliente, adn?.avatares || [])}
        {elegir('Oferta (de tu ADN de marca)', oferta, setOferta, adn?.ofertas || [])}
        <label style={label}>
          Tu prompt: ¿qué quieres crear?
          <textarea style={{ ...area, minHeight: 90 }} value={idea} placeholder="Ejemplo: un reel para una joyería sobre los mensajes que se quedan sin responder" onChange={(e) => setIdea(e.target.value)} />
        </label>
        <div style={{ background: '#eef4ff', borderRadius: 12, padding: '10px 12px', fontSize: 12.5, color: '#081134' }}>
          {conLlave ? (
            'KOVO escribe el texto con tu ADN de marca y tu llave de Anthropic (cuenta para tu tope mensual). No genera imágenes.'
          ) : (
            <>
              Para que KOVO escriba el texto, <Link to="/conexion-claude-api">conecta una vez tu llave de Anthropic</Link>. Mientras tanto puedes guardar la idea.
            </>
          )}
        </div>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {conLlave ? (
            <button type="button" style={primary} disabled={busy} onClick={() => void crear('ia')}>
              <IconSparkles size={15} aria-hidden /> {busy ? 'Creando…' : 'Crear con IA'}
            </button>
          ) : null}
          <button type="button" style={conLlave ? soft : primary} disabled={busy} onClick={() => void crear('mano')}>
            {conLlave ? 'Crear a mano' : 'Guardar idea'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CreativosPage() {
  const { organization } = useAuth();
  const canEdit = useCanEdit();
  const pieces = useRows<Piece>('pieces');
  const imgs = usePieceImages();
  const [destino, setDestino] = useState<Destino>('social');
  const [formato, setFormato] = useState('');
  const [social, setSocial] = useState<Funnel | ''>('');
  const [nuevo, setNuevo] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const ficha = useRef<HTMLDivElement>(null);
  // La ficha se abre debajo del tablero: se lleva a la vista para que se note.
  useEffect(() => {
    ficha.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [openId]);

  const def = destinoDe(destino)!;
  const todas = pieces.rows || [];
  const tipo = destino === 'social' ? SOCIAL.find((s) => s.id === social) || null : null;
  const formatos = tipo ? tipo.formatos : def.formatos;
  const color = tipo ? tipo.color : def.color;
  const visibles = piezasDe(todas, destino, formato).filter((p) => !tipo || p.funnel_stage === tipo.id);
  const verTablero = destino !== 'social' || tipo !== null;
  const sinDestino = todas.filter((p) => !p.destino && p.stage !== 'publicada').length;
  const opened = todas.find((p) => p.id === openId) || null;

  const mover = async (id: number, stage: Stage) => {
    const p = todas.find((x) => x.id === id);
    if (!p || p.stage === stage || !canEdit) return;
    setError('');
    try {
      await pieces.patch(id, { stage });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const { board, dragId, overCol } = useBoardDrag({ enabled: canEdit && pieces.rows !== null, onMove: (id, col) => void mover(id, col as Stage) });

  const crear = async (n: Nueva, modo: Modo, prompt: string) => {
    const row = await pieces.add({ ...n, destino, stage: 'idea', network: def.red, ...(tipo ? { funnel_stage: tipo.id } : {}) });
    setNuevo(false);
    setFormato('');
    if (modo === 'ia') {
      // La tarjeta ya quedó guardada: si la IA falla, no se pierde el prompt.
      setError('');
      setAviso('Escribiendo tu creativo… puede tardar un minuto.');
      try {
        await sendJson('/api/ia/creativo', 'POST', { id: row.id, prompt });
        await pieces.reload();
        setAviso('');
        setOpenId(row.id);
      } catch (e) {
        setAviso('');
        setError(`${(e as Error).message} La tarjeta quedó en Idea.`);
      }
      return;
    }
    setOpenId(row.id);
  };

  const crearEstado = async (kind: string, nombre: string) => {
    setError('');
    try {
      const fecha = new Date().toLocaleDateString('es', { day: 'numeric', month: 'short' });
      const row = await pieces.add({ title: `Estado · ${nombre} · ${fecha}`, kind, destino: 'estados', stage: 'idea', network: def.red });
      setFormato('');
      setOpenId(row.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const chip = (valor: string, texto: string) => (
    <button key={valor} type="button" aria-pressed={formato === valor} onClick={() => setFormato(valor)} style={{ ...soft, borderRadius: 999, fontSize: 12, fontWeight: 700, padding: '6px 12px', ...(formato === valor ? { background: '#081134', border: '1px solid #081134', color: '#fff' } : {}) }}>
      {texto}
    </button>
  );

  return (
    <Page>
      <CreativeHeader kicker={`Marketing · ${organization?.name || 'Tu empresa'}`} line1="Creativos" line2="para vender" sub="Elige por dónde vas a vender y trabaja tus piezas en su tablero." chips={[]} />
      <style>{'.kv-destino{transition:transform .15s ease,box-shadow .15s ease}.kv-destino:hover{transform:translateY(-3px)}'}</style>
      <h2 style={{ margin: 0, fontSize: 18, color: ds.textPrimary }}>¿Para qué es el creativo?</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
        {DESTINOS.map((d) => {
          const on = d.id === destino;
          const n = piezasDe(todas, d.id).length;
          return (
            <div key={d.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button type="button" className="kv-destino" aria-pressed={on} onClick={() => { setDestino(d.id); setFormato(''); setSocial(''); }} style={{ width: '100%', flex: 1, textAlign: 'left', background: ds.bgCard, border: `2px solid ${on ? d.color : ds.borderCard}`, borderRadius: 20, overflow: 'hidden', padding: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', boxShadow: on ? '0 10px 24px rgba(8,17,52,.16)' : '0 2px 10px rgba(8,17,52,.06)', fontFamily: ds.font }}>
              <img src={d.foto} alt="" style={{ width: '100%', height: 110, objectFit: 'cover', objectPosition: 'center 28%', display: 'block', borderBottom: `4px solid ${d.color}` }} />
              <span style={{ display: 'grid', gap: 3, padding: '11px 13px 13px' }}>
                <b style={{ color: ds.textPrimary, fontSize: 14.5, lineHeight: 1.2 }}>{d.nombre}</b>
                <span style={{ fontSize: 12.5, color: ds.textSecondary }}>{d.descripcion}</span>
                <span style={{ ...tag, justifySelf: 'start', marginTop: 4 }}>{n} {n === 1 ? 'pieza' : 'piezas'}</span>
              </span>
            </button>
              {canEdit && d.id !== 'social' && d.id !== 'estados' ? (
                <button type="button" aria-label={`Crear creativo de ${d.nombre}`} onClick={() => { setDestino(d.id); setFormato(''); setSocial(''); setNuevo(true); }} style={{ ...soft, justifyContent: 'center', fontWeight: 700 }}>
                  <IconPlus size={15} aria-hidden /> Crear
                </button>
              ) : canEdit ? (
                <span style={{ ...soft, justifyContent: 'center', cursor: 'default', color: ds.textSecondary, fontSize: 12.5 }}>{d.id === 'social' ? 'Elige el contenido abajo' : 'Elige el tipo abajo'}</span>
              ) : null}
            </div>
          );
        })}
      </div>

      {destino === 'social' ? (
        <>
          <h2 style={{ margin: 0, fontSize: 17, color: ds.textPrimary }}>¿Qué contenido vas a crear?</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
            {SOCIAL.map((t) => {
              const on = t.id === social;
              const n = piezasDe(todas, 'social').filter((p) => p.funnel_stage === t.id).length;
              return (
                <div key={t.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button type="button" className="kv-destino" aria-pressed={on} onClick={() => { setSocial(t.id); setFormato(''); }} style={{ width: '100%', flex: 1, textAlign: 'left', background: on ? `${t.color}12` : ds.bgCard, border: `2px solid ${on ? t.color : ds.borderCard}`, borderRadius: 16, padding: 10, cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center', fontFamily: ds.font }}>
                  <img src={t.foto} alt="" style={{ width: 62, height: 62, borderRadius: 12, objectFit: 'cover', flex: 'none', borderBottom: `3px solid ${t.color}` }} />
                  <span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                    <b style={{ color: ds.textPrimary, fontSize: 13.5, lineHeight: 1.2 }}>{t.nombre}</b>
                    <span style={{ fontSize: 11.5, color: ds.textSecondary }}>{t.descripcion}</span>
                    <span style={{ ...tag, justifySelf: 'start', marginTop: 3 }}>{n} {n === 1 ? 'pieza' : 'piezas'}</span>
                  </span>
                </button>
              {canEdit ? (
                <button type="button" aria-label={`Crear en ${t.nombre}`} onClick={() => { setSocial(t.id); setFormato(''); setNuevo(true); }} style={{ ...soft, justifyContent: 'center', fontWeight: 700 }}>
                  <IconPlus size={15} aria-hidden /> Crear
                </button>
              ) : null}
            </div>
              );
            })}
          </div>
        </>
      ) : null}

      {destino === 'estados' ? (
        <>
          <h2 style={{ margin: 0, fontSize: 17, color: ds.textPrimary }}>¿Qué estado vas a crear?</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
            {ESTADOS.map((t) => (
              <button key={t.kind} type="button" className="kv-destino" disabled={!canEdit} onClick={() => void crearEstado(t.kind, t.nombre)} style={{ textAlign: 'left', background: ds.bgCard, border: `2px solid ${ds.borderCard}`, borderRadius: 16, padding: 14, cursor: 'pointer', display: 'grid', gap: 4, fontFamily: ds.font }}>
                <b style={{ color: ds.textPrimary, fontSize: 14 }}>{t.nombre}</b>
                <span style={{ fontSize: 12, color: ds.textSecondary }}>{t.descripcion}</span>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: def.color, marginTop: 4 }}>+ Crear</span>
              </button>
            ))}
          </div>
        </>
      ) : null}

      {verTablero ? (
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <h2 style={{ margin: '0 6px 0 0', fontSize: 17, color: ds.textPrimary }}>Tablero · {tipo ? tipo.nombre : def.nombre}</h2>
        {formatos.length > 1 ? chip('', 'Todos') : null}
        {formatos.length > 1 ? formatos.map((f) => chip(f, kindLabel(f))) : null}
        {canEdit && destino !== 'estados' ? (
          <button type="button" style={{ ...primary, marginLeft: 'auto' }} onClick={() => setNuevo(true)}>
            <IconPlus size={15} aria-hidden /> Nuevo creativo
          </button>
        ) : null}
      </div>
      ) : (
        <p style={{ margin: 0, fontSize: 13, color: ds.textSecondary }}>Elige una de las cuatro tarjetas para abrir su tablero.</p>
      )}
      {aviso ? <Notice tone="info">{aviso}</Notice> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}

      <Loading error={pieces.error} ready={pieces.rows !== null}>
        <div ref={board} style={{ display: verTablero ? 'grid' : 'none', gridTemplateColumns: 'repeat(5, minmax(190px, 1fr))', gap: 10, overflowX: 'auto', paddingBottom: 8 }}>
          {STAGES.map((st) => {
            const col = visibles.filter((p) => p.stage === st);
            return (
              <div key={st} data-col={st} style={{ background: overCol === st ? `${color}22` : ds.bgSubtle, borderRadius: 14, padding: 8, minHeight: 240, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700, color: ds.textPrimary, padding: '2px 4px' }}>
                  <span>{def.columnas[st]}</span>
                  <span>{col.length}</span>
                </div>
                {col.map((p) => (
                  <div key={p.id} className="kv-drag-card" data-card={p.id} style={{ background: ds.bgCard, borderRadius: 12, padding: 10, borderLeft: `4px solid ${color}`, boxShadow: '0 1px 4px rgba(8,17,52,.08)', cursor: canEdit ? 'grab' : 'default', opacity: dragId === p.id ? 0.4 : 1, display: 'grid', gap: 6 }}>
                    <PieceThumb images={imgs.byPiece.get(p.id)} title={p.title} onOpen={() => setOpenId(p.id)} />
                    <button type="button" onClick={() => setOpenId(p.id)} style={{ all: 'unset', cursor: 'pointer', fontSize: 13, fontWeight: 700, lineHeight: 1.25, color: ds.textPrimary, overflowWrap: 'anywhere' }}>
                      {p.title}
                    </button>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      <span style={tag}>{kindLabel(p.kind)}</span>
                      {p.segment ? <span style={tag}>{p.segment}</span> : null}
                    </div>
                    {canEdit && !p.script && destino !== 'estados' ? (
                      <button type="button" onClick={() => setOpenId(p.id)} style={{ ...primary, justifyContent: 'center', fontSize: 12, padding: '7px 9px' }}>
                        <IconSparkles size={14} aria-hidden /> Generar texto
                      </button>
                    ) : null}
                  </div>
                ))}
                {dragId != null ? <DropSlot active={overCol === st} /> : null}
              </div>
            );
          })}
        </div>
        {sinDestino ? (
          <p style={{ margin: 0, fontSize: 12.5, color: ds.textSecondary }}>
            Hay {sinDestino} {sinDestino === 1 ? 'pieza sin destino' : 'piezas sin destino'} en Producción creativa. Ábrela allí y elige su destino para verla aquí.
          </p>
        ) : null}
        {opened ? (
          <div key={`ficha-${opened.id}`} ref={ficha}>
          {opened.destino === 'estados' ? (
            <EstadoEditor
              key={opened.id}
              piece={opened}
              images={imgs.byPiece.get(opened.id)}
              onImages={() => Promise.all([imgs.reload(), pieces.reload()])}
              onSave={async (p) => void (await pieces.change(opened.id, p))}
              onDelete={() => pieces.remove(opened.id)}
              onClose={() => setOpenId(null)}
            />
          ) : (
          <PieceEditor
            key={opened.id}
            piece={opened}
            images={imgs.byPiece.get(opened.id)}
            onImages={async () => {
              await Promise.all([imgs.reload(), pieces.reload()]);
              const fresh = await loadList<Piece>('pieces');
              return fresh.find((x) => x.id === opened.id)?.stage;
            }}
            onSave={async (p) => void (await pieces.change(opened.id, p))}
            onDelete={() => pieces.remove(opened.id)}
            onClose={() => setOpenId(null)}
          />
          )}
          </div>
        ) : null}
      </Loading>
      {nuevo ? <PanelNuevo destino={destino} tipo={tipo} onCerrar={() => setNuevo(false)} onCrear={crear} /> : null}
    </Page>
  );
}
