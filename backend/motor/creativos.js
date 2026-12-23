'use strict';

/**
 * Genera el texto de un creativo con la llave de Anthropic de la propia empresa: ADN de marca + prompt.
 * Respeta el tope mensual y anota cada uso en mk_ai_usage. La llave nunca sale de aquí.
 */

const { MotorError } = require('./datos');
const { sinLogo } = require('./cerebro');

const MODELO = 'claude-opus-5-6';
// USD por millón de tokens [entrada, salida]. Si responde otro modelo (respaldo), se cuenta con la tarifa más alta.
const TARIFA = { [MODELO]: [4, 20] };
const TARIFA_OTRO = [5, 25];

const FORMATOS = {
  reel: 'un reel: gancho, guion por escenas con lo que se dice y lo que se ve, y llamada a la acción',
  carrusel: 'un carrusel: el texto de cada lámina, numeradas, y el texto de la publicación',
  historia: 'una secuencia de historias: cada pantalla numerada con su texto, lo que se ve y el sticker o la pregunta',
  anuncio_imagen: 'un anuncio de imagen: titular, texto en la imagen, texto principal y botón, más la descripción de la imagen',
  anuncio_video: 'un anuncio en video de menos de 45 segundos: guion por escenas y texto principal',
  mensajes: 'los mensajes del chat de venta: bienvenida, preguntas, oferta, objeciones y cierre',
  seccion_web: 'una sección de página de venta: titular, subtítulo, cuerpo y botón',
  vsl: 'el guion de un video de ventas (VSL), por bloques',
  carta_tsl: 'una carta de ventas (TSL), por secciones con subtítulos',
  anuncio_vsl: 'un anuncio corto que lleva a ver el video de ventas',
};

const SISTEMA = [
  'Escribes creativos de marketing y ventas en español neutro, tuteando, para la empresa descrita en el ADN de marca.',
  'Respeta su voz y sus palabras prohibidas. Habla a un solo tipo de cliente por pieza.',
  'No inventes cifras, casos, testimonios, precios ni garantías: si falta un dato, escribe [dato pendiente].',
  'Entrega solo la pieza, en texto plano sin formato Markdown, lista para usar.',
].join('\n');

function createCreativos({ pool, ia, cerebro, fetchImpl = globalThis.fetch }) {
  return {
    async generar(orgId, { id, prompt }) {
      const pedido = String(prompt == null ? '' : prompt).trim();
      if (!pedido) throw new MotorError('Escribe el prompt de lo que quieres crear.');
      if (pedido.length > 4000) throw new MotorError('El prompt es demasiado largo (máximo 4.000 caracteres).');
      const q = await pool.query('SELECT id, title, kind, segment, notes, script, stage FROM mk_pieces WHERE id=$1 AND organization_id=$2', [Number(id) || 0, orgId]);
      const pieza = q.rows[0];
      if (!pieza) throw new MotorError('No encontré esa pieza.');

      // La ficha guarda hasta 20.000 caracteres: no se genera si la versión nueva no va a caber.
      if (String(pieza.script || '').length > 14000) throw new MotorError('Esta tarjeta ya tiene mucho texto. Borra las versiones que no uses y vuelve a intentar.');

      const estado = await ia.leer(orgId);
      if (estado.gasto_mes_usd >= estado.tope_usd) throw new MotorError(`Llegaste al tope de IA de este mes (${estado.tope_usd} USD). Súbelo en Conexión con Claude.`);
      const llave = await ia.obtenerLlave(orgId);
      if (!llave) throw new MotorError('Primero conecta la llave de Anthropic de tu empresa.');
      const adn = sinLogo((await cerebro.leer(orgId)).cerebro);

      // Para «más corto» u «otro gancho» hace falta la última versión escrita.
      const actual = String(pieza.script || '').split('\n\n———\n\n').pop().slice(0, 6000);

      let r;
      try {
        r = await fetchImpl('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: { 'x-api-key': llave, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01', 'content-type': 'application/json' },
          body: JSON.stringify({
            model: MODELO,
            max_tokens: 8000,
            output_config: { effort: 'medium' },
            fallbacks: 'default',
            system: `${SISTEMA}\n\nADN de marca:\n${JSON.stringify(adn)}`,
            messages: [{ role: 'user', content: `Crea ${FORMATOS[pieza.kind] || 'la pieza'}.\n${pieza.segment ? `Cliente ideal: ${pieza.segment}\n` : ''}${pieza.notes ? `Notas: ${pieza.notes}\n` : ''}${actual ? `Texto actual:\n${actual}\n\nDevuelve la pieza completa con este cambio. ` : ''}Lo que pido: ${pedido}` }],
          }),
          signal: AbortSignal.timeout(120_000),
        });
      } catch {
        throw new MotorError('Claude no respondió a tiempo. Intenta otra vez.');
      }
      const data = await r.json().catch(() => ({}));
      if (r.status === 401 || r.status === 403) throw new MotorError('Anthropic rechazó la llave. Revísala en Conexión con Claude.');
      if (!r.ok) {
        console.error('[creativos] anthropic', r.status, data?.error?.type || '');
        throw new MotorError(r.status === 429 || r.status >= 500 ? 'Claude está ocupado. Intenta en un minuto.' : 'No se pudo generar. Revisa que tu cuenta de Anthropic tenga saldo.');
      }

      // Se anota el gasto antes de mirar la respuesta: una respuesta cortada también se cobra.
      const u = data.usage || {};
      const entrada = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      const salida = u.output_tokens || 0;
      const [pe, ps] = TARIFA[data.model] || TARIFA_OTRO;
      await pool.query('INSERT INTO mk_ai_usage (organization_id, kind, model, input_tokens, output_tokens, cost_usd) VALUES ($1,$2,$3,$4,$5,$6)', [orgId, 'creativo', String(data.model || MODELO), entrada, salida, (entrada * pe + salida * ps) / 1e6]);

      if (data.stop_reason === 'refusal') throw new MotorError('Claude no quiso escribir esa pieza. Cambia el prompt.');
      const texto = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (!texto || data.stop_reason === 'max_tokens') throw new MotorError('La respuesta quedó incompleta. Pide algo más corto.');

      // Nunca se borra lo que ya estaba escrito: lo nuevo va debajo.
      const script = pieza.script ? `${pieza.script}\n\n———\n\n${texto}` : texto;
      await pool.query("UPDATE mk_pieces SET script=$3, stage = CASE WHEN stage='idea' THEN 'guion' ELSE stage END WHERE id=$1 AND organization_id=$2", [pieza.id, orgId, script]);
      return { id: pieza.id };
    },
  };
}

module.exports = { createCreativos, MODELO };
