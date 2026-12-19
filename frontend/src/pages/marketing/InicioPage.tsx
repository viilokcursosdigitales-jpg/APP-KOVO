/**
 * Submódulo Inicio: a la izquierda el chat «Habla con tu sistema» (alto completo); a la derecha «Te esperan» arriba
 * y debajo «¿Qué quieres hacer hoy?» con las carpetas. Al abrir una carpeta salen sus flujos y plantillas.
 * El chat no usa IA propia: entiende lo que escribes o dictas, sugiere flujos y te deja la frase lista para tu Claude con el conector.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { IconArrowLeft, IconBrandWhatsapp, IconChartLine, IconCompass, IconFolder, IconFolderPlus, IconMicrophone, IconPlus, IconSend, IconSpeakerphone, IconVideo, IconWorld } from '@tabler/icons-react';
import { Page } from '../../control/ui';
import { ds } from '../../design-system/ds';
import { sendJson } from '../../fisico/data';
import { Notice } from '../../fisico/ui';
import { input } from '../../marketing/shared';
import { useCanEdit } from '../../marketing/useCanEdit';
import { AGENTES_API, coincidencias, type Carpeta, type Datos } from '../../marketing/agentes';
import { useAgentesDatos } from '../../marketing/useAgentesDatos';
import { Pedido, TeEsperan, VistaFlujo } from './agentesUi';
import { fecha, h2, muted, pill, primary, quienDe, soft, type Plan } from './agentesEstilos';
import { AgenticoShell, RUTA_AGENTICO } from './AgenticoShell';
import { useAccionesTarea } from './useAccionesTarea';

const ICONO: Record<string, typeof IconCompass> = { posicionamiento: IconSpeakerphone, social_funnels: IconChartLine, whatsapp: IconBrandWhatsapp, web: IconWorld, tsl_vsl: IconVideo };
const COLOR: Record<string, string> = { posicionamiento: '#1d5bd8', social_funnels: '#7c4ddb', whatsapp: '#0c9a72', web: '#e08a14', tsl_vsl: '#d23c3c' };
const colorDe = (c: Carpeta) => COLOR[c.id] || '#4b5675';

type Mensaje = { de: 'tu' | 'sistema'; texto: string; sugeridas?: { etiqueta: string; carpeta: string; receta?: string; flujo?: number }[] };

type Reconocimiento = { lang: string; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; start: () => void; stop: () => void };
const crearReconocimiento = (): Reconocimiento | null => {
  const w = window as unknown as { SpeechRecognition?: new () => Reconocimiento; webkitSpeechRecognition?: new () => Reconocimiento };
  const C = w.SpeechRecognition || w.webkitSpeechRecognition;
  return C ? new C() : null;
};

function ChatSistema({ d, canEdit, onAbrir }: { d: Datos; canEdit: boolean; onAbrir: (carpeta: string, receta?: string, flujo?: number) => void }) {
  const [texto, setTexto] = useState('');
  const [mensajes, setMensajes] = useState<Mensaje[]>([{ de: 'sistema', texto: 'Cuéntame qué quieres lograr. Por ejemplo: «una semana de contenido» o «respuestas para WhatsApp». Te llevo al flujo que más se parece.' }]);
  const [oyendo, setOyendo] = useState(false);
  const rec = useRef<Reconocimiento | null>(null);
  const fin = useRef<HTMLDivElement>(null);
  const hayVoz = typeof window !== 'undefined' && crearReconocimiento() !== null;

  useEffect(() => {
    fin.current?.scrollIntoView({ block: 'nearest' });
  }, [mensajes]);
  useEffect(() => () => rec.current?.stop(), []);

  const enviar = (frase: string) => {
    const t = frase.trim();
    if (!t) return;
    const recetas = coincidencias(t, d.recetas.map((r) => ({ ...r, descripcion: r.descripcion })), 2).map((r) => ({ etiqueta: r.nombre, carpeta: r.carpeta, receta: r.id }));
    const flujos = coincidencias(t, d.flujos, 2).map((f) => ({ etiqueta: f.nombre, carpeta: f.carpeta, flujo: f.id }));
    const sugeridas = [...flujos, ...recetas].slice(0, 3);
    const respuesta = sugeridas.length
      ? 'Esto se parece a lo que pides. Ábrelo, ajústalo y lánzalo cuando quieras:'
      : 'No encontré un flujo parecido. Elige una carpeta de la derecha para armar uno, o copia tu frase y pídeselo a tu Claude con el conector de KOVO: él lo deja guardado aquí.';
    setMensajes((m) => [...m, { de: 'tu', texto: t }, { de: 'sistema', texto: respuesta, sugeridas }]);
    setTexto('');
  };

  const dictar = () => {
    if (oyendo) {
      rec.current?.stop();
      return;
    }
    const r = crearReconocimiento();
    if (!r) return;
    r.lang = 'es-ES';
    r.interimResults = false;
    r.onresult = (e) => setTexto((x) => `${x} ${Array.from(e.results).map((res) => res[0].transcript).join(' ')}`.trim());
    r.onend = () => setOyendo(false);
    r.onerror = () => setOyendo(false);
    rec.current = r;
    setOyendo(true);
    r.start();
  };

  return (
    <aside aria-label="Habla con tu sistema" style={{ background: '#081134', color: '#fff', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, height: 'calc(100vh - 120px)', minHeight: 440 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <i aria-hidden style={{ width: 26, height: 26, borderRadius: '50%', background: 'conic-gradient(#22D3EE,#7c4ddb,#e08a14,#22D3EE)' }} />
        <b style={{ fontSize: 15 }}>Habla con tu sistema</b>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 2 }}>
        {mensajes.map((m, i) => (
          <div key={i} style={{ alignSelf: m.de === 'tu' ? 'flex-end' : 'flex-start', maxWidth: '92%', background: m.de === 'tu' ? '#1d5bd8' : 'rgba(255,255,255,.1)', borderRadius: 12, padding: '8px 11px', fontSize: 13, lineHeight: 1.45 }}>
            {m.texto}
            {m.sugeridas?.length ? (
              <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                {m.sugeridas.map((s) => (
                  <button key={`${s.receta || ''}${s.flujo || ''}`} type="button" onClick={() => onAbrir(s.carpeta, s.receta, s.flujo)} style={{ textAlign: 'left', background: '#fff', color: '#081134', border: 0, borderRadius: 9, padding: '7px 10px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                    {s.etiqueta}
                  </button>
                ))}
              </div>
            ) : null}
            {m.de === 'sistema' && !m.sugeridas?.length && i > 0 ? (
              <button type="button" onClick={() => void navigator.clipboard?.writeText(mensajes[i - 1].texto)} style={{ display: 'block', marginTop: 8, background: 'transparent', color: '#9fe7f4', border: 0, padding: 0, fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>
                Copiar mi frase
              </button>
            ) : null}
          </div>
        ))}
        <div ref={fin} />
      </div>
      {canEdit ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            enviar(texto);
          }}
          style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}
        >
          <textarea aria-label="Qué quieres hacer" rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribe o dicta lo que quieres hacer…" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(texto); } }} style={{ flex: 1, resize: 'none', borderRadius: 10, border: '1px solid rgba(255,255,255,.2)', background: 'rgba(255,255,255,.08)', color: '#fff', padding: 8, fontSize: 13, fontFamily: 'inherit' }} />
          {hayVoz ? (
            <button type="button" aria-label={oyendo ? 'Dejar de escuchar' : 'Dictar con la voz'} onClick={dictar} style={{ ...botonRedondo, background: oyendo ? '#d23c3c' : 'rgba(255,255,255,.14)' }}>
              <IconMicrophone size={18} aria-hidden />
            </button>
          ) : null}
          <button type="submit" aria-label="Enviar" style={{ ...botonRedondo, background: '#22D3EE', color: '#081134' }}>
            <IconSend size={18} aria-hidden />
          </button>
        </form>
      ) : (
        <p style={{ margin: 0, fontSize: 12, color: '#b9c4ef' }}>Solo el dueño o un administrador puede pedir trabajo.</p>
      )}
    </aside>
  );
}
const botonRedondo: CSSProperties = { width: 38, height: 38, borderRadius: '50%', border: 0, color: '#fff', display: 'grid', placeItems: 'center', cursor: 'pointer', flex: 'none' };

export default function InicioPage() {
  const canEdit = useCanEdit();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { d, setD, error, setError, enviar } = useAgentesDatos();
  const [accion, ventana] = useAccionesTarea(enviar, setError);
  const [lanzando, setLanzando] = useState<Plan | null>(null);
  const [rapida, setRapida] = useState(false);
  const [nueva, setNueva] = useState<string | null>(null);

  const abierta = d?.carpetas.find((c) => c.id === params.get('carpeta')) || null;
  const abrirFlujo = (carpeta: string, receta?: string, flujo?: number) => {
    if (flujo) navigate(`${RUTA_AGENTICO}/flujo/${flujo}`);
    else navigate(`${RUTA_AGENTICO}/flujo/nuevo?carpeta=${carpeta}${receta ? `&receta=${receta}` : ''}`);
  };
  const desvio = (f: { id: number; nombre: string; pasos: Plan['pasos'] }): Plan => ({ clave: `flujo:${f.id}`, nombre: f.nombre, descripcion: '', pasos: f.pasos });

  const lanzar = async (plan: Plan) => {
    setD(plan.clave.startsWith('flujo:') ? await sendJson<Datos>(`${AGENTES_API}/flujos/${plan.clave.slice(6)}/lanzar`, 'POST', {}) : await sendJson<Datos>(`${AGENTES_API}/pedido`, 'POST', { objetivo: plan.clave }));
  };

  const flujosDe = d && abierta ? d.flujos.filter((f) => f.carpeta === abierta.id) : [];
  const recetasDe = d && abierta ? d.recetas.filter((r) => r.carpeta === abierta.id) : [];

  return (
    <Page>
      <AgenticoShell d={d} error={error} izquierda={d ? <ChatSistema d={d} canEdit={canEdit} onAbrir={abrirFlujo} /> : undefined}>
        {d ? (
          <>
            {canEdit ? <TeEsperan d={d} accion={(t, a) => void accion(t, a)} /> : null}
            {abierta ? (
              <section aria-label={abierta.nombre} style={{ display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" style={soft} onClick={() => setParams({})}>
                    <IconArrowLeft size={15} aria-hidden /> Carpetas
                  </button>
                  <h2 style={{ ...h2, margin: 0, fontSize: 18 }}>{abierta.nombre}</h2>
                  {canEdit ? (
                    <button type="button" style={{ ...primary, marginLeft: 'auto' }} onClick={() => abrirFlujo(abierta.id)}>
                      <IconPlus size={15} aria-hidden /> Crear flujo
                    </button>
                  ) : null}
                </div>
                <h3 style={{ ...h2, fontSize: 14, margin: 0 }}>Tus flujos</h3>
                {flujosDe.length ? (
                  flujosDe.map((f) => (
                    <div key={f.id} style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 14, padding: 14, display: 'grid', gap: 8 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <b style={{ color: ds.textPrimary }}>{f.nombre}</b>
                        <span style={muted}>{f.pasos.length} tarjetas{f.veces ? ` · lanzado ${f.veces} ${f.veces === 1 ? 'vez' : 'veces'}${f.ultima_vez ? `, la última el ${fecha(f.ultima_vez)}` : ''}` : ''}</span>
                        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                          <button type="button" style={soft} onClick={() => abrirFlujo(abierta.id, undefined, f.id)}>{canEdit ? 'Abrir y editar' : 'Ver'}</button>
                          {canEdit ? <button type="button" style={primary} onClick={() => setLanzando(desvio(f))}>Ejecutar flujo</button> : null}
                        </span>
                      </div>
                      <VistaFlujo pasos={f.pasos} quien={quienDe(d)} />
                    </div>
                  ))
                ) : (
                  <p style={{ ...muted, margin: 0 }}>Aún no hay flujos en esta carpeta. Empieza con una plantilla o crea uno desde cero.</p>
                )}
                {recetasDe.length ? (
                  <>
                    <h3 style={{ ...h2, fontSize: 14, margin: '6px 0 0' }}>Plantillas para empezar</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
                      {recetasDe.map((r) => (
                        <button key={r.id} type="button" disabled={!canEdit} onClick={() => abrirFlujo(abierta.id, r.id)} style={{ textAlign: 'left', background: ds.bgCard, border: `1px dashed ${ds.borderCard}`, borderRadius: 14, padding: 14, cursor: canEdit ? 'pointer' : 'default' }}>
                          <b style={{ color: ds.textPrimary, fontSize: 13.5 }}>{r.nombre}</b>
                          <div style={{ ...muted, marginTop: 4 }}>{r.descripcion}</div>
                          <div style={{ ...muted, marginTop: 6, color: '#1d5bd8', fontWeight: 600 }}>{r.pasos.length} tarjetas · usar plantilla</div>
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
              </section>
            ) : (
              <section aria-label="¿Qué quieres hacer hoy?">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                  <h2 style={{ ...h2, margin: 0, fontSize: 18 }}>¿Qué quieres hacer hoy?</h2>
                  {canEdit ? (
                    <button type="button" style={{ ...soft, marginLeft: 'auto' }} onClick={() => setRapida(true)}>Pedir una tarea rápida</button>
                  ) : null}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12 }}>
                  {d.carpetas.map((c) => {
                    const Ic = ICONO[c.id] || IconFolder;
                    return (
                      <button key={c.id} type="button" onClick={() => setParams({ carpeta: c.id })} style={{ textAlign: 'left', background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderTop: `4px solid ${colorDe(c)}`, borderRadius: 14, padding: 14, cursor: 'pointer', display: 'grid', gap: 6 }}>
                        <Ic size={24} style={{ color: colorDe(c) }} aria-hidden />
                        <b style={{ color: ds.textPrimary, fontSize: 14 }}>{c.nombre}</b>
                        <span style={muted}>{c.descripcion}</span>
                        <span style={pill(c.flujos > 0)}>{c.flujos ? `${c.flujos} ${c.flujos === 1 ? 'flujo' : 'flujos'}` : 'Sin flujos'}</span>
                      </button>
                    );
                  })}
                  {canEdit ? (
                    nueva === null ? (
                      <button type="button" onClick={() => setNueva('')} style={{ background: 'transparent', border: `1px dashed ${ds.borderCard}`, borderRadius: 14, padding: 14, cursor: 'pointer', display: 'grid', placeItems: 'center', gap: 6, color: ds.textSecondary, minHeight: 130 }}>
                        <IconFolderPlus size={26} aria-hidden />
                        <b style={{ fontSize: 13.5 }}>Crear carpeta</b>
                      </button>
                    ) : (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void enviar('/carpetas', 'POST', { nombre: nueva }).then((ok) => ok && setNueva(null));
                        }}
                        style={{ border: `1px dashed ${ds.borderCard}`, borderRadius: 14, padding: 14, display: 'grid', gap: 8 }}
                      >
                        <input autoFocus aria-label="Nombre de la carpeta" style={{ ...input, height: 34 }} value={nueva} placeholder="Nombre de la carpeta" onChange={(e) => setNueva(e.target.value)} />
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="submit" style={primary}>Crear</button>
                          <button type="button" style={soft} onClick={() => setNueva(null)}>Cancelar</button>
                        </div>
                      </form>
                    )
                  ) : null}
                </div>
              </section>
            )}
            {!d.agentes.some((a) => a.activo) && !d.pausado ? <Notice tone="warn">Aún no tienes agentes activos. Actívalos en Agentes antes de lanzar un flujo con agentes.</Notice> : null}
          </>
        ) : null}
      </AgenticoShell>
      {d && lanzando ? <Pedido d={d} inicial={lanzando} onCerrar={() => setLanzando(null)} onVer={() => navigate(`${RUTA_AGENTICO}/ejecucion`)} onPedir={lanzar} /> : null}
      {d && rapida ? <Pedido d={d} onCerrar={() => setRapida(false)} onVer={() => navigate(`${RUTA_AGENTICO}/ejecucion`)} onPedir={lanzar} /> : null}
      {ventana}
    </Page>
  );
}
