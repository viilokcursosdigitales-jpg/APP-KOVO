/**
 * Submódulo Inicio: a la izquierda el chat «Habla con tu sistema» (alto completo); a la derecha «Te esperan» arriba
 * y debajo «¿Qué quieres hacer hoy?» con las carpetas. Al abrir una carpeta salen sus flujos y plantillas.
 * El chat no usa IA propia: entiende lo que escribes o dictas, sugiere flujos y te deja la frase lista para tu Claude con el conector.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { IconArrowLeft, IconArrowRight, IconBrandWhatsapp, IconChartLine, IconCompass, IconDots, IconFolder, IconFolderPlus, IconKeyboard, IconMicrophone, IconPlus, IconRobot, IconSend, IconSpeakerphone, IconVideo, IconWorld } from '@tabler/icons-react';
import { Page } from '../../control/ui';
import { useAuth } from '../../auth/AuthContext';
import { ds } from '../../design-system/ds';
import { sendJson } from '../../fisico/data';
import { input } from '../../marketing/shared';
import { useCanEdit } from '../../marketing/useCanEdit';
import { AGENTES_API, coincidencias, type Carpeta, type Datos } from '../../marketing/agentes';
import { useAgentesDatos } from '../../marketing/useAgentesDatos';
import { Pedido, TeEsperan, VistaFlujo } from './agentesUi';
import { fecha, h2, muted, pill, primary, quienDe, soft, type Plan } from './agentesEstilos';
import { IlustracionCarpeta, VistaPreviaPlantilla } from './IlustracionCarpeta';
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

const PRUEBA = ['Prepara mi semana de contenido', 'Arma un flujo para vender por WhatsApp', 'Revisa mis resultados y propón la siguiente prueba'];

function Esfera({ tam, activa }: { tam: number; activa?: boolean }) {
  return (
    <div aria-hidden style={{ width: tam, height: tam, borderRadius: '50%', padding: Math.max(3, tam / 28), background: 'conic-gradient(from 200deg,#22D3EE,#6b8bff,#c27bff,#ff8a6b,#7ad39a,#22D3EE)', boxShadow: `0 0 ${tam / 2}px rgba(107,139,255,.35)`, animation: activa ? 'kvPulso 1.2s ease-in-out infinite' : undefined, flex: 'none' }}>
      <div style={{ width: '100%', height: '100%', borderRadius: '50%', background: 'radial-gradient(circle at 50% 40%,#1b2566,#0a1138)' }} />
    </div>
  );
}

function ChatSistema({ d, canEdit, onAbrir }: { d: Datos; canEdit: boolean; onAbrir: (carpeta: string, receta?: string, flujo?: number) => void }) {
  const { user } = useAuth();
  const nombre = (user?.name || '').trim().split(/\s+/)[0];
  const [texto, setTexto] = useState('');
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [escribiendo, setEscribiendo] = useState(false);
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
      ? 'Esto se parece a lo que pides. Ábrelo, ajústalo y ejecútalo cuando quieras:'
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
    if (!r) return setEscribiendo(true);
    r.lang = 'es-ES';
    r.interimResults = false;
    r.onresult = (e) => {
      const dicho = Array.from(e.results).map((res) => res[0].transcript).join(' ').trim();
      if (dicho) enviar(dicho);
    };
    r.onend = () => setOyendo(false);
    r.onerror = () => setOyendo(false);
    rec.current = r;
    setOyendo(true);
    r.start();
  };

  const redondo: CSSProperties = { ...botonRedondo, width: 42, height: 42, background: 'rgba(255,255,255,.1)' };
  const hayConversacion = mensajes.length > 0;

  return (
    <aside aria-label="Habla con tu sistema" style={{ background: 'radial-gradient(120% 70% at 50% 0%,#101a52,#070d2b 70%)', color: '#fff', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, height: 'calc(100vh - 120px)', minHeight: 520 }}>
      <style>{'@keyframes kvPulso{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}'}</style>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: '#c9d2ff' }}>Habla con tu sistema</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, background: 'rgba(255,255,255,.1)', borderRadius: 999, padding: '4px 9px' }}>
          <i style={{ width: 6, height: 6, borderRadius: '50%', background: '#34d399' }} /> Tu sistema
        </span>
      </div>

      {!hayConversacion ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, textAlign: 'center', minHeight: 0, overflowY: 'auto' }}>
          <Esfera tam={112} activa={oyendo} />
          <div style={{ fontSize: 22, fontWeight: 800, marginTop: 14 }}>Hola{nombre ? `, ${nombre}` : ''}</div>
          <div style={{ fontSize: 14.5, color: '#7f93d6' }}>{oyendo ? 'Te escucho…' : '¿Qué ponemos a trabajar hoy?'}</div>
          {canEdit ? (
            <div style={{ width: '100%', display: 'grid', gap: 8, marginTop: 14 }}>
              <span style={{ fontSize: 10.5, letterSpacing: 1.4, color: '#6e80c4' }}>PRUEBA A DECIR</span>
              {PRUEBA.map((f) => (
                <button key={f} type="button" onClick={() => enviar(f)} style={{ textAlign: 'left', background: 'rgba(255,255,255,.07)', color: '#fff', border: '1px solid rgba(255,255,255,.14)', borderRadius: 12, padding: '10px 12px', fontSize: 13, cursor: 'pointer' }}>
                  «{f}»
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 2, minHeight: 0 }}>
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
      )}

      {canEdit ? (
        <>
          {escribiendo ? (
            <form onSubmit={(e) => { e.preventDefault(); enviar(texto); }} style={{ display: 'flex', gap: 6 }}>
              <input autoFocus aria-label="Qué quieres hacer" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribe lo que quieres hacer…" style={{ flex: 1, minWidth: 0, borderRadius: 999, border: '1px solid rgba(255,255,255,.2)', background: 'rgba(255,255,255,.08)', color: '#fff', padding: '0 14px', height: 40, fontSize: 13, fontFamily: 'inherit' }} />
              <button type="submit" aria-label="Enviar" style={{ ...botonRedondo, width: 40, height: 40, background: '#22D3EE', color: '#081134' }}><IconSend size={17} aria-hidden /></button>
            </form>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 14 }}>
            <button type="button" aria-label={escribiendo ? 'Ocultar el teclado' : 'Escribir con el teclado'} aria-pressed={escribiendo} onClick={() => setEscribiendo((v) => !v)} style={{ ...redondo, background: escribiendo ? 'rgba(34,211,238,.3)' : redondo.background }}>
              <IconKeyboard size={18} aria-hidden />
            </button>
            <button type="button" aria-label={oyendo ? 'Dejar de escuchar' : 'Hablar'} onClick={dictar} style={{ ...botonRedondo, width: 62, height: 62, background: oyendo ? '#ff6b6b' : '#fff', color: oyendo ? '#fff' : '#081134', boxShadow: '0 0 0 7px rgba(255,255,255,.08)' }}>
              <IconMicrophone size={26} aria-hidden />
            </button>
            <button type="button" aria-label="Nueva conversación" onClick={() => { setMensajes([]); setTexto(''); }} style={redondo}>
              <IconPlus size={18} aria-hidden />
            </button>
          </div>
          <div style={{ textAlign: 'center', fontSize: 11, color: '#6e80c4' }}>{hayVoz ? 'o escribe y pasa a texto' : 'Tu navegador no dicta: escribe tu pedido'}</div>
        </>
      ) : (
        <p style={{ margin: 0, fontSize: 12, color: '#b9c4ef', textAlign: 'center' }}>Solo el dueño o un administrador puede pedir trabajo.</p>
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
  const [menu, setMenu] = useState<string | null>(null);
  const quitarCarpeta = (c: Carpeta) => {
    setMenu(null);
    if (c.flujos > 0) {
      setError('Esta carpeta tiene flujos dentro. Ábrela y borra sus flujos antes de eliminarla.');
      return;
    }
    if (window.confirm(`¿Eliminar la carpeta «${c.nombre}»?${c.propia ? '' : ' Podrás restaurarla después.'}`)) void enviar(`/carpetas/${c.id}`, 'DELETE');
  };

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
              <section aria-label={abierta.nombre} style={{ display: 'grid', gap: 16 }}>
                <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 20, border: `1px solid ${ds.borderCard}`, background: ds.bgCard, boxShadow: '0 2px 10px rgba(8,17,52,.06)' }}>
                  <div style={{ position: 'absolute', inset: 0, opacity: 0.9 }}>
                    <IlustracionCarpeta id={abierta.id} color={colorDe(abierta)} alto={140} />
                  </div>
                  <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(90deg, ${ds.bgCard} 35%, rgba(255,255,255,0))` }} />
                  <div style={{ position: 'relative', padding: '18px 20px', display: 'grid', gap: 10, minHeight: 112, alignContent: 'center' }}>
                    <button type="button" style={{ ...soft, justifySelf: 'start', padding: '5px 11px' }} onClick={() => setParams({})}>
                      <IconArrowLeft size={14} aria-hidden /> Carpetas
                    </button>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <div>
                        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: ds.textPrimary }}>{abierta.nombre}</h2>
                        <div style={muted}>{abierta.descripcion}</div>
                      </div>
                      {canEdit ? (
                        <button type="button" style={{ ...primary, marginLeft: 'auto' }} onClick={() => abrirFlujo(abierta.id)}>
                          <IconPlus size={15} aria-hidden /> Crear flujo
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <h3 style={{ ...h2, fontSize: 16, margin: 0 }}>Tus flujos</h3>
                  <span style={pill(flujosDe.length > 0)}>{flujosDe.length}</span>
                </div>
                {flujosDe.length ? (
                  flujosDe.map((f) => (
                    <div key={f.id} style={{ background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderLeft: `4px solid ${colorDe(abierta)}`, borderRadius: 16, padding: 14, display: 'grid', gap: 8, boxShadow: '0 2px 10px rgba(8,17,52,.05)' }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <b style={{ color: ds.textPrimary, fontSize: 15 }}>{f.nombre}</b>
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', background: ds.bgCard, border: `1px dashed ${ds.borderCard}`, borderRadius: 18, padding: '18px 20px' }}>
                    <span style={{ width: 54, height: 54, borderRadius: 16, background: `${colorDe(abierta)}1f`, color: colorDe(abierta), display: 'grid', placeItems: 'center', flex: 'none' }}>
                      <IconFolderPlus size={28} aria-hidden />
                    </span>
                    <div style={{ flex: '1 1 240px' }}>
                      <b style={{ color: ds.textPrimary, fontSize: 15 }}>Aún no hay flujos en esta carpeta</b>
                      <div style={muted}>Empieza con una plantilla de abajo o crea uno desde cero.</div>
                    </div>
                    {canEdit ? (
                      <button type="button" style={soft} onClick={() => abrirFlujo(abierta.id)}>
                        <IconPlus size={15} aria-hidden /> Crear desde cero
                      </button>
                    ) : null}
                  </div>
                )}

                {recetasDe.length ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                      <h3 style={{ ...h2, fontSize: 16, margin: 0 }}>Plantillas para empezar</h3>
                      <span style={muted}>Cópialas y ajústalas a tu negocio</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 14 }}>
                      {recetasDe.map((r) => (
                        <button key={r.id} type="button" className="kv-carpeta" disabled={!canEdit} onClick={() => abrirFlujo(abierta.id, r.id)} style={{ textAlign: 'left', background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 20, padding: 0, overflow: 'hidden', cursor: canEdit ? 'pointer' : 'default', display: 'flex', flexDirection: 'column', boxShadow: '0 2px 10px rgba(8,17,52,.06)' }}>
                          <VistaPreviaPlantilla pasos={r.pasos} color={colorDe(abierta)} />
                          <span style={{ display: 'grid', gap: 6, padding: '12px 14px 14px' }}>
                            <b style={{ color: ds.textPrimary, fontSize: 14.5, lineHeight: 1.25 }}>{r.nombre}</b>
                            <span style={muted}>{r.descripcion}</span>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                              <span style={pill(true)}>{r.pasos.length} tarjetas</span>
                              <span style={pill()}>{new Set(r.pasos.filter((p) => p.tipo === 'agente').map((p) => p.slug)).size} agentes</span>
                              <span className="kv-carpeta-flecha" style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#1d5bd8' }}>
                                Usar plantilla <IconArrowRight size={14} aria-hidden />
                              </span>
                            </span>
                          </span>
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
                <style>{'.kv-carpeta{transition:transform .15s ease,box-shadow .15s ease}.kv-carpeta:hover{transform:translateY(-3px);box-shadow:0 10px 26px rgba(8,17,52,.14)!important}.kv-carpeta:hover .kv-carpeta-flecha{background:#081134!important;color:#fff!important}'}</style>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 14 }}>
                  {d.carpetas.map((c) => {
                    const Ic = ICONO[c.id] || IconFolder;
                    return (
                      <div key={c.id} style={{ position: 'relative' }}>
                      <button type="button" className="kv-carpeta" onClick={() => setParams({ carpeta: c.id })} style={{ width: '100%', height: '100%', textAlign: 'left', background: ds.bgCard, border: `1px solid ${ds.borderCard}`, borderRadius: 20, padding: 0, cursor: 'pointer', overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 2px 10px rgba(8,17,52,.06)' }}>
                        <IlustracionCarpeta id={c.id} color={colorDe(c)} />
                        <span style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px 14px' }}>
                          <span style={{ width: 38, height: 38, borderRadius: 12, background: '#081134', color: '#fff', display: 'grid', placeItems: 'center', flex: 'none' }}>
                            <Ic size={19} aria-hidden />
                          </span>
                          <span style={{ display: 'grid', gap: 3, flex: 1, minWidth: 0 }}>
                            <b style={{ color: ds.textPrimary, fontSize: 14.5, lineHeight: 1.2 }}>{c.nombre}</b>
                            <span style={muted}>{c.descripcion}</span>
                            <span style={{ ...pill(c.flujos > 0), justifySelf: 'start', marginTop: 4 }}>{c.flujos ? `${c.flujos} ${c.flujos === 1 ? 'flujo' : 'flujos'}` : 'Sin flujos'}</span>
                          </span>
                          <span className="kv-carpeta-flecha" style={{ width: 30, height: 30, borderRadius: '50%', background: ds.bgSubtle, border: `1px solid ${ds.borderCard}`, display: 'grid', placeItems: 'center', flex: 'none', color: ds.textPrimary }}>
                            <IconArrowRight size={15} aria-hidden />
                          </span>
                        </span>
                      </button>
                        {canEdit ? (
                          <>
                            <button type="button" aria-label={`Opciones de ${c.nombre}`} aria-haspopup="menu" aria-expanded={menu === c.id} onClick={() => setMenu(menu === c.id ? null : c.id)} style={{ position: 'absolute', top: 8, right: 8, width: 30, height: 30, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,.92)', color: '#081134', display: 'grid', placeItems: 'center', cursor: 'pointer', boxShadow: '0 1px 4px rgba(8,17,52,.25)' }}>
                              <IconDots size={17} aria-hidden />
                            </button>
                            {menu === c.id ? (
                              <div role="menu" style={{ position: 'absolute', top: 42, right: 8, zIndex: 5, background: '#fff', border: `1px solid ${ds.borderCard}`, borderRadius: 12, boxShadow: '0 8px 24px rgba(8,17,52,.18)', padding: 4, minWidth: 160 }}>
                                <button type="button" role="menuitem" onClick={() => { setMenu(null); setParams({ carpeta: c.id }); }} style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', padding: '8px 10px', borderRadius: 8, fontSize: 13, cursor: 'pointer', color: ds.textPrimary }}>Abrir</button>
                                <button type="button" role="menuitem" onClick={() => quitarCarpeta(c)} style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', padding: '8px 10px', borderRadius: 8, fontSize: 13, cursor: 'pointer', color: '#b42318' }}>Eliminar carpeta</button>
                              </div>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    );
                  })}
                  {canEdit && d.carpetas_ocultas ? (
                    <button type="button" onClick={() => void enviar('/carpetas/restaurar', 'POST')} style={{ ...soft, alignSelf: 'center', justifySelf: 'start' }}>Restaurar carpetas quitadas ({d.carpetas_ocultas})</button>
                  ) : null}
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
            {!d.agentes.some((a) => a.activo) && !d.pausado ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', background: '#fff6e8', border: '1px solid #f3d9a8', borderRadius: 16, padding: '12px 16px' }}>
                <span style={{ width: 36, height: 36, borderRadius: 12, background: '#ffe6bd', color: '#b45309', display: 'grid', placeItems: 'center', flex: 'none' }}>
                  <IconRobot size={20} aria-hidden />
                </span>
                <span style={{ flex: '1 1 240px', fontSize: 13.5, color: '#7a4a0a' }}>
                  <b>Aún no tienes agentes activos.</b> Actívalos antes de ejecutar un flujo con agentes.
                </span>
                <button type="button" style={soft} onClick={() => navigate(`${RUTA_AGENTICO}/agentes`)}>Ir a Agentes</button>
              </div>
            ) : null}
          </>
        ) : null}
      </AgenticoShell>
      {d && lanzando ? <Pedido d={d} inicial={lanzando} onCerrar={() => setLanzando(null)} onVer={() => navigate(`${RUTA_AGENTICO}/ejecucion`)} onPedir={lanzar} /> : null}
      {d && rapida ? <Pedido d={d} onCerrar={() => setRapida(false)} onVer={() => navigate(`${RUTA_AGENTICO}/ejecucion`)} onPedir={lanzar} /> : null}
      {ventana}
    </Page>
  );
}
