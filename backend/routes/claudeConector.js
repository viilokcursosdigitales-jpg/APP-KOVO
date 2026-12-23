'use strict';

/**
 * Conector de Claude: KOVO como servidor MCP (Streamable HTTP, sin estado) con su propio OAuth 2.1.
 *
 *   /.well-known/oauth-protected-resource[/mcp]  y  /.well-known/oauth-authorization-server
 *   POST /oauth/register   registro dinámico (solo redirecciones de Claude o de este mismo equipo)
 *   GET  /oauth/authorize  valida y manda a la pantalla de permiso /conectar-claude/:id
 *   POST /oauth/token      código + PKCE, o refresh token (rota)
 *   POST /mcp              herramientas del Motor creativo, con Bearer
 *   /api/claude-conector   pantalla de permiso y gestión de conexiones (sesión normal de KOVO)
 *
 * Cada permiso queda atado a UNA empresa. En cada llamada se revisa de nuevo que la persona siga
 * siendo dueña o administradora, que la empresa exista, sea de servicios y tenga el plan activo.
 */

const crypto = require('crypto');
const express = require('express');
const { MotorError } = require('../motor/datos');
const imagenes = require('../motor/imagenes');
const { sinLogo } = require('../motor/cerebro');

const ACCESS_TTL_S = 3600;
const CODE_TTL_S = 300;
const REQUEST_TTL_S = 900;
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const CLAUDE_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];

const token = () => crypto.randomBytes(32).toString('base64url');
const hash = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

function redirectAllowed(uri) {
  if (CLAUDE_CALLBACKS.includes(uri)) return true;
  try {
    const u = new URL(uri);
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && !u.username && !u.hash;
  } catch {
    return false;
  }
}

const S = (description) => ({ type: 'string', description });
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const many = (items) => ({ type: 'array', items });

const TICKET_TTL_S = 600;

function buildTools(motor, pool, cerebro, base, agentes) {
  const TIPO = { type: 'string', enum: ['servicio', 'fisico', 'plataforma', 'curso'], description: 'Para qué son los creativos: servicio, fisico (productos físicos), plataforma o curso. Cada tipo tiene su propio avance.' };
  const conTipo = (schema) => ({ ...schema, properties: { tipo: TIPO, ...schema.properties }, required: ['tipo', ...(schema.required || [])] });
  const after = async (ctx, tipo, mensaje) => {
    const e = await motor.estadoParaClaude(ctx.orgId, ctx.empresa, tipo);
    return { guardado: mensaje, etapa: e.etapa, le_toca_a_la_persona: e.le_toca_a_la_persona, que_haces_tu: e.que_haces_tu };
  };
  const fila = (props, req) => many(obj(props, req));
  return [
    {
      name: 'kovo_cerebro',
      description: 'Devuelve el ADN de marca (Cerebro) de la empresa: quién es, su marca, voz e identidad visual, sus ofertas, sus avatares y lo que ya aprendió. Léelo antes de investigar, escribir o proponer cualquier cosa para esta empresa, y antes de guardar cambios en él.',
      inputSchema: obj({}),
      readOnly: true,
      run: async (ctx) => {
        const r = await cerebro.leer(ctx.orgId);
        return { empresa: ctx.empresa, ...r, cerebro: sinLogo(r.cerebro) };
      },
    },
    {
      name: 'kovo_guardar_cerebro',
      description: 'Guarda secciones del Cerebro de marketing. En empresa y marca solo cambian los campos que mandes. Ofertas, avatares y aprendizajes REEMPLAZAN la lista entera (manda también lo que quieras conservar, leído con kovo_cerebro). Las secciones que no mandes no cambian. Para llenarlo, entrevista a la persona con pocas preguntas cada vez, enséñale lo que vas a guardar y guarda cuando diga que sí. No inventes datos, cifras ni casos.',
      inputSchema: obj({
        empresa: obj({ dueno: S('Quién es el dueño'), que_hace: S('Qué hace la empresa'), meta: S('Meta del negocio'), historia: S('Historia real'), tiempo: S('Cuánto tiempo puede dedicar la persona al marketing'), proposito: S('Para qué existe la marca'), valores: S('Lo que la marca no negocia'), diferencial: S('Por qué elegirla y no a otra') }),
        marca: obj({ colores: many(S('Color en formato #rrggbb')), tono: S('Cómo habla la marca'), si_decimos: S('Palabras y expresiones que sí usa'), nunca_decimos: S('Lo que nunca dice'), pilares: S('Pilares de contenido'), frase: S('Promesa o frase de marca'), canales: S('Redes y canales'), tipografias: S('Tipografías de títulos y textos'), fotos: S('Estilo de fotos e imágenes') }),
        ofertas: fila({ nombre: S('Nombre de la oferta'), descripcion: S('Qué es y para quién'), precio: S('Precio con moneda; vacío si no se sabe') }, ['nombre']),
        avatares: fila({ nombre: S('Nombre corto del avatar'), descripcion: S('Quién es, qué le duele, qué quiere') }, ['nombre']),
        aprendizajes: fila({ tema: S('Gancho, formato, objeción, descartado…'), texto: S('Qué se aprendió y con qué evidencia') }, ['texto']),
      }),
      run: async (ctx, a) => {
        const r = await cerebro.guardar(ctx.orgId, a);
        return { guardado: 'ADN de marca actualizado. La persona lo ve en KOVO, en Marketing › ADN de marca.', ...r, cerebro: sinLogo(r.cerebro) };
      },
    },
    {
      name: 'kovo_base',
      description: 'Devuelve la base de marketing de la empresa («Recomiéndame todo»): la idea que escribió la persona, la investigación de mercado y los 13 puntos, que la persona aprueba en 4 bloques: mercado (segmento, avatares, sofisticacion), posición (enemigos, mecanismo, diferenciador), venta (oferta, objeciones, mensaje, angulos) y plan (funnel, estrategia, prueba). Cada punto viene con su estado: propuesto, aprobado, otra (pidió otra propuesta; lee su nota) o revisar (estaba aprobado y cambió algo anterior). `listo` es true cuando los 13 están aprobados. Léela antes de investigar o proponer, y antes de crear cualquier entregable: Instagram, flujo de WhatsApp, página web, calendario de contenido o anuncios NO se crean hasta que `listo` sea true.',
      inputSchema: obj({}),
      readOnly: true,
      run: async (ctx) => ({ empresa: ctx.empresa, ...(await base.leer(ctx.orgId)) }),
    },
    {
      name: 'kovo_proponer_base',
      description: 'Guarda en KOVO la investigación de mercado y/o propuestas para los puntos de la base. Orden de trabajo: 1) lee kovo_base y kovo_cerebro; 2) investiga de verdad en la web (competencia, anuncios activos, de qué se queja la gente y con qué palabras) y manda `investigacion` con sus fuentes; 3) manda en `puntos` los 13 puntos propuestos, cada uno con su porqué apoyado en la investigación. Escribe para un dueño de negocio, en español claro y sin tecnicismos. REGLAS: 1) Nada inventado: ni cifras, ni fuentes, ni testimonios, ni casos, ni frases de clientes; lo que no esté comprobado va como hipótesis. 2) Cada punto dice de dónde sale en `evidencia`, de lo más firme a lo más flojo: propia (datos o anuncios de la propia empresa), cliente (lo que dicen sus clientes: reseñas, mensajes, comentarios), competencia (lo que hace o paga la competencia) o hipotesis (idea sin dato); una hipótesis lleva en `validar` qué comprobar antes de gastar dinero. Prefiere la evidencia más firme que haya y no marques un punto con más firmeza de la que tiene. 3) Cero genérico: si el texto le serviría a cualquier competidor cambiando solo el nombre, reescríbelo con un detalle que solo tenga esta empresa o este cliente (un momento, un objeto, una frase textual, una cifra real); y en `porque` cita ese detalle. 4) Anuncios de la competencia: ordénalos por cuánto tiempo llevan activos (un anuncio que sigue pagándose desde hace meses suele estar dando resultado) y fíjate en los repetidos en varias versiones (suelen estar escalando); anótalos en `anuncios_revisados` solo si viste el anuncio y tienes su enlace. No puedes aprobar ni cambiar puntos aprobados: aprueba la persona en KOVO.',
      inputSchema: obj({
        investigacion: obj({
          resumen: S('Lo esencial del mercado en pocas líneas'),
          competencia: S('Quiénes venden algo parecido, qué prometen y a qué precio'),
          anuncios: S('Qué anuncios o contenidos llevan tiempo funcionando y qué tienen en común'),
          anuncios_revisados: many(obj({
            anunciante: S('Quién lo paga'),
            enlace: S('Enlace real del anuncio o de la Biblioteca de Anuncios'),
            dias_activo: { type: 'integer', description: 'Días que lleva activo, si se ven; vacío si no' },
            copias: { type: 'integer', description: 'Cuántas versiones casi iguales de este anuncio hay activas (1 si es uno solo)' },
            angulo: S('El ángulo o gancho que usa'),
            oferta: S('Lo que ofrece: qué incluye, precio, garantía'),
          }, ['anunciante', 'enlace'])),
          ganadores: S('Los ángulos de venta y las ofertas que están ganando en este mercado: quién los usa, gancho, promesa, qué incluye, precio, garantía y qué evidencia hay de que funcionan (días activo, repetición)'),
          dolores: S('De qué se queja el cliente, con sus palabras'),
          fuentes: many(S('Enlace revisado, o «Conocimiento de la persona»')),
        }, ['resumen', 'fuentes']),
        puntos: many(obj({
          punto: { type: 'string', enum: ['segmento', 'avatares', 'sofisticacion', 'enemigos', 'mecanismo', 'diferenciador', 'oferta', 'objeciones', 'mensaje', 'angulos', 'funnel', 'estrategia', 'prueba'] },
          texto: S('La propuesta completa. avatares: uno o varios, numerados. sofisticacion: en qué nivel está el mercado (1 nadie le ha prometido esto, 2 ya oyó la promesa, 3 ya oyó promesas grandes y pide un mecanismo, 4 ya oyó mecanismos y pide uno mejor, 5 no cree en nada y compra por identidad), la evidencia, y cómo hay que hablarle por eso, con un ejemplo de qué decir y qué no. mecanismo: el mecanismo único, con nombre propio, sus pasos y por qué logra el resultado; solo cosas que la empresa de verdad puede entregar. diferenciador: en qué es distinto de la competencia encontrada, comparado con ella. enemigos: contra qué se posiciona la marca (una creencia, una forma vieja de hacerlo, una alternativa que no funciona), sin atacar a personas ni empresas con nombre. oferta: promesa de valor, qué incluye y precio sugerido. angulos: de 3 a 5, cada uno con su gancho. oferta y angulos parten de los ganadores encontrados: di qué se toma de cada uno y cómo se comunica distinto, sin copiar textos. objeciones: las 5 a 8 objeciones reales y con qué se responde cada una (garantía, demostración o caso); si falta la prueba, dilo, no la inventes. funnel: por dónde entra la persona (anuncio o contenido), qué se le dice en WhatsApp, cómo se diagnostica, cómo se cierra y cómo se le hace seguimiento. estrategia: cuándo orgánico, cuándo anuncios, presupuesto y los números: precio, cuánto se puede pagar por un cliente y cuántas ventas hacen falta para la meta de la empresa, mostrando la cuenta; los datos que no tengas, márcalos como supuestos. prueba: la primera prueba, de 2 a 3 semanas, con UN avatar, UNA oferta y UN mensaje elegidos de lo anterior, el número que debe dar para darla por buena y qué avatares y ángulos quedan en fila para después'),
          porque: S('Por qué lo recomiendas, según la investigación, citando el detalle concreto que lo hace propio de esta empresa'),
          evidencia: { type: 'string', enum: ['propia', 'cliente', 'competencia', 'hipotesis'], description: 'De dónde sale: propia, cliente, competencia o hipotesis (sin dato)' },
          validar: S('Solo si es hipótesis: qué hay que comprobar antes de gastar dinero en ello'),
        }, ['punto', 'texto', 'porque', 'evidencia'])),
      }),
      run: async (ctx, a) => {
        const r = await base.proponer(ctx.orgId, a);
        return { guardado: 'Listo. La persona lo revisa y lo aprueba en KOVO, en Marketing › Recomiéndame todo.', ...r };
      },
    },
    {
      name: 'kovo_flujos',
      description: 'Flujos del Sistema agéntico. Devuelve los agentes que existen (y si están activos), los flujos que ya tiene la persona, las plantillas y las reglas para armar un flujo. Úsala antes de kovo_guardar_flujo.',
      inputSchema: obj({}),
      readOnly: true,
      run: async (ctx) => {
        const d = await agentes.leer(ctx.orgId, null);
        const adn = await cerebro.leer(ctx.orgId);
        return {
          empresa: ctx.empresa,
          adn_de_marca: sinLogo(adn.cerebro),
          agentes: d.agentes.filter((a) => !a.tecnico).map((a) => ({ slug: a.slug, nombre: a.nombre, descripcion: a.descripcion, activo: a.activo })),
          carpetas: d.carpetas.map((c) => ({ id: c.id, nombre: c.nombre, flujos: c.flujos })),
          flujos_guardados: d.flujos.map((f) => ({ id: f.id, carpeta: f.carpeta, nombre: f.nombre, pasos: f.pasos.length, veces_lanzado: f.veces })),
          plantillas: d.recetas.map((r) => ({ id: r.id, carpeta: r.carpeta, nombre: r.nombre, descripcion: r.descripcion, pasos: r.pasos })),
          reglas: [
            'Un flujo vive en una carpeta (usa el id de kovo_flujos › carpetas) y tiene entre 1 y 20 tarjetas. Cada tarjeta: id (p1, p2…), tipo, texto (nombre corto de la tarjeta), tareas (lista de lo que se hace en ese paso) y despues (ids de tarjetas que deben terminar antes; sin vueltas).',
            'tipo "tu": lo hace la persona (dar un dato, aprobar). tipo "agente": lo hace un agente (pon su slug). tipo "auto": lo hará el sistema; por ahora la persona lo marca como hecho. tipo "entregable": lo que recibe la persona al final; ponlo como última tarjeta.',
            'Los pasos sin "despues" empiezan a la vez. Úsalo para trabajo en paralelo y junta los resultados en un paso que dependa de todos.',
            'Pon un paso "tu" para pedir datos que solo la persona tiene y otro al final para que apruebe el resultado.',
            'Arma los pasos según adn_de_marca (voz, cliente, oferta e identidad). Si falta algo del ADN que un agente necesita, pon un paso "tu" que lo pida.',
            'Nunca inventes datos de la empresa en los textos de los pasos. Si falta un dato, haz un paso "tu" que lo pida.',
            'Tú solo guardas el flujo. La persona lo ve en KOVO, en Sistema agéntico › Inicio, dentro de su carpeta, y lo lanza cuando quiera.',
          ],
        };
      },
    },
    {
      name: 'kovo_guardar_flujo',
      description: 'Guarda un flujo del Sistema agéntico (o edita uno si das id). Antes pregúntale a la persona qué quiere lograr y enséñale los pasos; guarda solo cuando los apruebe. No lanza el flujo: lo lanza la persona en KOVO.',
      inputSchema: obj({
        id: { type: 'number', description: 'Solo para editar un flujo que ya existe (sale de kovo_flujos)' },
        nombre: S('Nombre corto y claro del flujo'),
        carpeta: S('Id de la carpeta donde vive (de kovo_flujos). Obligatorio al crear.'),
        pasos: many(obj({
          id: S('Identificador de la tarjeta: p1, p2, p3…'),
          tipo: { type: 'string', enum: ['tu', 'auto', 'agente', 'entregable'], description: 'Quién lo hace' },
          slug: S('Solo si tipo es agente: el slug del agente (de kovo_flujos)'),
          texto: S('Nombre corto de la tarjeta'),
          tareas: many(S('Una tarea de este paso')),
          despues: many(S('Id de una tarjeta que debe terminar antes')),
        }, ['id', 'tipo', 'texto'])),
      }, ['nombre', 'pasos']),
      run: async (ctx, a) => {
        const d = await agentes.guardarFlujo(ctx.orgId, null, a.id || null, a);
        return { guardado: 'Flujo guardado. La persona lo ve en KOVO, en Sistema agéntico › Inicio, y lo lanza cuando quiera.', flujos: d.flujos.map((f) => ({ id: f.id, nombre: f.nombre, pasos: f.pasos.length })) };
      },
    },
    {
      name: 'kovo_estado',
      description: 'Úsala siempre primero. Sin tipo, devuelve en qué va cada uno de los 4 tipos de Motor creativo. Con tipo, devuelve la etapa de ese Motor, qué debes hacer ahora, las reglas y todo lo guardado.',
      inputSchema: obj({ tipo: TIPO }),
      readOnly: true,
      run: (ctx, a) => motor.estadoParaClaude(ctx.orgId, ctx.empresa, a.tipo),
    },
    {
      name: 'kovo_guardar_servicios',
      description: 'Etapa 2. Guarda la lista completa de lo que se vende en ese tipo: servicios, productos, planes o cursos (reemplaza la anterior). La persona la confirma en KOVO.',
      inputSchema: conTipo(obj({ servicios: many(obj({ nombre: S('Nombre del servicio'), incluye: S('Qué incluye'), precio: S('Precio con moneda; vacío si no se sabe') }, ['nombre'])) }, ['servicios'])),
      run: async (ctx, a) => {
        await motor.guardarServicios(ctx.orgId, a.tipo, a, 'claude');
        return after(ctx, a.tipo, 'Servicios guardados. Falta que la persona los confirme en KOVO.');
      },
    },
    {
      name: 'kovo_guardar_datos',
      description: 'Etapa 3. Guarda la voz del cliente ya ordenada y el servicio que se va a empujar. Sin nombres, teléfonos ni correos de clientes.',
      inputSchema: conTipo(obj({ servicio_foco: S('Servicio que la persona decidió empujar primero'), voz_cliente: S('Dolores, deseos, objeciones y frases textuales'), sin_datos: { type: 'boolean', description: 'true si la persona dice que no tiene testimonios ni chats' } })),
      run: async (ctx, a) => {
        await motor.guardarDatos(ctx.orgId, a.tipo, a, 'claude');
        return after(ctx, a.tipo, 'Datos guardados.');
      },
    },
    {
      name: 'kovo_guardar_angulos',
      description: 'Etapa 4. Guarda avatares y hasta 5 ángulos (reemplaza los anteriores). La persona los aprueba en KOVO; si los cambias, hay que aprobarlos otra vez.',
      inputSchema: conTipo(obj(
        {
          avatares: many(obj({ nombre: S('Quién es'), momento: S('En qué momento le duele'), dolor: S('Dolor'), deseo: S('Deseo'), objecion: S('Objeción') }, ['nombre'])),
          angulos: { ...many(obj({ nombre: S('Nombre corto del ángulo'), avatar: S('A qué avatar le habla'), idea: S('La idea en 2 líneas'), gancho: S('Un gancho hablado'), prioridad: { type: 'string', enum: ['base', 'testeo'] }, evidencia: S('De dónde sale, o "hipótesis"') }, ['nombre', 'gancho', 'evidencia'])), maxItems: 5 },
        },
        ['angulos'],
      )),
      run: async (ctx, a) => {
        await motor.guardarAngulos(ctx.orgId, a.tipo, a, 'claude');
        return after(ctx, a.tipo, 'Ángulos guardados. Falta que la persona los apruebe en KOVO.');
      },
    },
    {
      name: 'kovo_agregar_referencias',
      description: 'Etapa 5. Agrega anuncios de referencia reales a Inteligencia de mercado.',
      inputSchema: conTipo(obj({ referencias: many(obj({ competidor: S('Quién lo paga'), titulo: S('De qué es el anuncio'), url: S('Enlace real'), dias_activo: { type: 'integer', description: 'Días activo, si se ve' }, angulo: S('Ángulo aprobado al que sirve'), como_adaptarla: S('Guion o idea adaptada a esta empresa') }, ['competidor', 'url', 'como_adaptarla'])) }, ['referencias'])),
      run: async (ctx, a) => after(ctx, a.tipo, `${await motor.agregarReferencias(ctx.orgId, a.tipo, a)} referencias guardadas en Inteligencia de mercado.`),
    },
    {
      name: 'kovo_guardar_estrategia',
      description: 'Etapa 6. Guarda la hoja de estrategia. La persona la aprueba en KOVO.',
      inputSchema: conTipo(obj({ a_quien: S('A quién le habla'), dolor: S('Qué le duele'), oferta: S('Qué le ofrece'), mensaje: S('Mensaje central'), angulos: S('Ángulos por orden de prioridad'), validar: S('Qué validar antes de invertir') }, ['a_quien', 'mensaje'])),
      run: async (ctx, a) => {
        await motor.guardarEstrategia(ctx.orgId, a.tipo, a);
        return after(ctx, a.tipo, 'Estrategia guardada. Falta que la persona la apruebe en KOVO.');
      },
    },
    {
      name: 'kovo_crear_piezas',
      description: 'Etapa 7. Crea los anuncios (guion, textos y brief) como tarjetas en Producción creativa, en la columna Guion.',
      inputSchema: conTipo(obj({ piezas: many(obj({ titulo: S('Título de la tarjeta'), angulo: S('Ángulo aprobado'), guion: S('Ganchos, guion o texto de la imagen, texto principal, título, botón y brief') }, ['titulo', 'angulo', 'guion'])) }, ['piezas'])),
      run: async (ctx, a) => {
        const nuevos = await motor.crearPiezas(ctx.orgId, a.tipo, a);
        return after(ctx, a.tipo, `Piezas creadas en Producción creativa (ids ${nuevos.join(', ')}).`);
      },
    },
    {
      name: 'kovo_actualizar_pieza',
      description: 'Reemplaza el guion de una pieza de esta ola que todavía no esté publicada.',
      inputSchema: conTipo(obj({ id: { type: 'integer' }, guion: S('Guion completo ya corregido') }, ['id', 'guion'])),
      run: async (ctx, a) => {
        await motor.actualizarPieza(ctx.orgId, a.tipo, a);
        return after(ctx, a.tipo, 'Guion actualizado.');
      },
    },
    {
      name: 'kovo_creativos',
      description: 'Piezas del módulo Creativos que aún no están publicadas, con su destino (social, whatsapp, web o tsl_vsl), formato, cliente, notas y guion, más el ADN de marca. Úsala antes de kovo_guardar_creativo.',
      inputSchema: obj({}),
      readOnly: true,
      run: async (ctx) => {
        const [q, adn] = await Promise.all([
          pool.query("SELECT id, destino, kind AS formato, funnel_stage AS tipo_contenido, stage AS columna, title AS titulo, segment AS cliente, notes AS notas, script AS guion FROM mk_pieces WHERE organization_id=$1 AND destino <> '' AND stage <> 'publicada' ORDER BY id DESC LIMIT 60", [ctx.orgId]),
          cerebro.leer(ctx.orgId),
        ]);
        return { empresa: ctx.empresa, adn_de_marca: sinLogo(adn.cerebro), piezas: q.rows };
      },
    },
    {
      name: 'kovo_guardar_creativo',
      description: 'Guarda el guion o texto de una pieza del módulo Creativos y la deja en la columna Guion si estaba en Idea. Respeta el ADN de marca (voz y palabras prohibidas) y no inventes datos ni cifras. Enséñaselo a la persona antes de guardar.',
      inputSchema: obj({ id: { type: 'integer', description: 'id de la pieza (de kovo_creativos)' }, guion: S('Guion o texto completo') }, ['id', 'guion']),
      run: async (ctx, a) => {
        const guion = String(a.guion || '').trim().slice(0, 20000);
        if (!guion) throw new MotorError('Manda el guion completo.');
        const q = await pool.query(
          "UPDATE mk_pieces SET script=$3, stage=CASE WHEN stage='idea' THEN 'guion' ELSE stage END WHERE id=$1 AND organization_id=$2 AND destino <> '' AND stage <> 'publicada' RETURNING title",
          [Number(a.id) || 0, ctx.orgId, guion],
        );
        if (!q.rows[0]) throw new MotorError('No encontré esa pieza en Creativos, o ya está publicada.');
        return { guardado: `Guion guardado en «${q.rows[0].title}». La persona lo ve en KOVO, en Marketing › Creativos.` };
      },
    },
    {
      name: 'kovo_subir_imagen',
      description: 'Etapas 7 y 8. Da un enlace de un solo uso (10 minutos) para subir la imagen ya diseñada de un anuncio a su tarjeta en Producción creativa, donde la persona la aprueba o pide cambios. Después de llamarla, envía el archivo con un POST a subir_a. Cada subida crea una versión nueva. Los cambios que pida la persona aparecen en kovo_estado, en imagenes de cada pieza.',
      inputSchema: conTipo(obj({ id: { type: 'integer', description: 'id de la pieza' } }, ['id'])),
      run: async (ctx, a) => {
        const id = Number(a.id);
        await motor.piezaParaImagen(ctx.orgId, a.tipo, id);
        const t = token();
        await pool.query('DELETE FROM mc_upload_tickets WHERE expires_at < now()');
        await pool.query(
          `INSERT INTO mc_upload_tickets (token_hash, grant_id, piece_id, expires_at) VALUES ($1,$2,$3, now() + ($4::int * interval '1 second'))`,
          [hash(t), ctx.grantId, id, TICKET_TTL_S],
        );
        const url = `${ctx.base}/mcp/subir/${t}`;
        return { subir_a: url, ejemplo: `curl -X POST -H "Content-Type: image/png" --data-binary @anuncio.png "${url}"`, formatos: 'PNG, JPG o WebP, hasta 4 MB', vence_en_minutos: TICKET_TTL_S / 60 };
      },
    },
    {
      name: 'kovo_resultados',
      description: 'Leads por pieza y ángulo, y gasto en anuncios, de los últimos 30 días. No incluye datos personales de los leads.',
      inputSchema: conTipo(obj({})),
      readOnly: true,
      run: (ctx, a) => motor.resultados(ctx.orgId, a.tipo),
    },
    {
      name: 'kovo_guardar_revision',
      description: 'Etapa 9. Guarda qué se aprendió y deja la siguiente prueba en Pruebas y aprendizajes.',
      inputSchema: conTipo(obj({ conclusiones: S('Qué repetir, iterar y cambiar, y con cuántos datos'), siguiente_prueba: S('La única cosa a probar ahora'), que_esperamos: S('Qué se espera que pase') }, ['conclusiones', 'siguiente_prueba'])),
      run: async (ctx, a) => {
        await motor.guardarRevision(ctx.orgId, a.tipo, a);
        return after(ctx, a.tipo, 'Revisión guardada.');
      },
    },
  ];
}

module.exports = function createClaudeConector({ pool, motor, cerebro, base, agentes, verifyToken, getRoleTier, computeSubscriptionAccess }) {
  const root = express.Router();
  const tools = buildTools(motor, pool, cerebro, base, agentes);

  function baseUrl(req) {
    const fixed = String(process.env.MCP_PUBLIC_URL || process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
    if (fixed) return fixed;
    return `${req.protocol}://${req.get('host')}`;
  }

  // Freno simple a los endpoints sin sesión (por IP, en memoria).
  const hits = new Map();
  function limit(max) {
    return (req, res, next) => {
      const now = Date.now();
      if (hits.size > 5000) hits.clear();
      const key = `${req.path}|${req.ip}`;
      const h = hits.get(key);
      if (!h || h.reset < now) {
        hits.set(key, { n: 1, reset: now + 600_000 });
        return next();
      }
      if (++h.n > max) return res.status(429).json({ error: 'temporarily_unavailable' });
      next();
    };
  }

  /* ------------------------------- descubrimiento ------------------------------- */
  root.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (req, res) => {
    const b = baseUrl(req);
    res.json({ resource: `${b}/mcp`, authorization_servers: [b], scopes_supported: ['motor'], bearer_methods_supported: ['header'], resource_name: 'KOVO' });
  });
  root.get(['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/mcp'], (req, res) => {
    const b = baseUrl(req);
    res.json({
      issuer: b,
      authorization_endpoint: `${b}/oauth/authorize`,
      token_endpoint: `${b}/oauth/token`,
      registration_endpoint: `${b}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['motor'],
    });
  });

  /* ------------------------------------ OAuth ----------------------------------- */
  root.post('/oauth/register', limit(30), async (req, res) => {
    const uris = req.body && req.body.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every((u) => typeof u === 'string' && redirectAllowed(u))) {
      return res.status(400).json({ error: 'invalid_redirect_uri', error_description: 'KOVO solo acepta conexiones desde Claude.' });
    }
    try {
      // Registros que nunca llegaron a conectarse: se limpian al día siguiente.
      await pool.query(
        `DELETE FROM mc_oauth_clients c WHERE c.created_at < now() - interval '1 day'
           AND NOT EXISTS (SELECT 1 FROM mc_grants g WHERE g.client_id = c.client_id)`,
      );
      const id = token();
      const name = String(req.body.client_name || 'Claude').slice(0, 120);
      await pool.query('INSERT INTO mc_oauth_clients (client_id, client_name, redirect_uris) VALUES ($1,$2,$3::jsonb)', [id, name, JSON.stringify(uris)]);
      res.status(201).json({
        client_id: id,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: name,
        redirect_uris: uris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      });
    } catch (e) {
      console.error('[claude-conector] register', e.message);
      res.status(500).json({ error: 'server_error' });
    }
  });

  root.get('/oauth/authorize', limit(120), async (req, res) => {
    const q = req.query;
    const fail = (msg) => res.status(400).type('text/plain').send(msg);
    try {
      const c = await pool.query('SELECT redirect_uris FROM mc_oauth_clients WHERE client_id=$1', [String(q.client_id || '')]);
      if (!c.rows[0]) return fail('Esta solicitud de conexión no es válida. Vuelve a agregar el conector de KOVO en Claude.');
      const redirect = String(q.redirect_uri || '');
      if (!c.rows[0].redirect_uris.includes(redirect)) return fail('La dirección de retorno no coincide con la registrada.');
      const challenge = String(q.code_challenge || '');
      if (q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) return fail('La solicitud de conexión está incompleta.');
      await pool.query('DELETE FROM mc_oauth_requests WHERE expires_at < now()');
      const id = token();
      await pool.query(
        `INSERT INTO mc_oauth_requests (id_hash, client_id, redirect_uri, state, code_challenge, expires_at)
         VALUES ($1,$2,$3,$4,$5, now() + ($6::int * interval '1 second'))`,
        [hash(id), String(q.client_id), redirect, q.state == null ? null : String(q.state).slice(0, 2000), challenge, REQUEST_TTL_S],
      );
      res.redirect(302, `${baseUrl(req)}/conectar-claude/${id}`);
    } catch (e) {
      console.error('[claude-conector] authorize', e.message);
      res.status(500).type('text/plain').send('No se pudo iniciar la conexión. Intenta otra vez.');
    }
  });

  root.post('/oauth/token', limit(300), express.urlencoded({ extended: false, limit: '32kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const b = req.body || {};
    const access = token();
    const refresh = token();
    const ok = () => res.json({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: 'motor' });
    const bad = () => res.status(400).json({ error: 'invalid_grant' });
    try {
      if (b.grant_type === 'authorization_code') {
        if (!b.code || !b.code_verifier) return bad();
        const challenge = crypto.createHash('sha256').update(String(b.code_verifier)).digest('base64url');
        // Un solo UPDATE: el código se consume y no puede usarse dos veces.
        const q = await pool.query(
          `UPDATE mc_grants SET code_hash = NULL, code_challenge = NULL, code_expires_at = NULL,
                  access_hash = $1, access_expires_at = now() + ($2::int * interval '1 second'), refresh_hash = $3
            WHERE code_hash = $4 AND code_challenge = $5 AND code_expires_at > now() AND client_id = $6 AND redirect_uri = $7
            RETURNING id, organization_id, user_id`,
          [hash(access), ACCESS_TTL_S, hash(refresh), hash(b.code), challenge, String(b.client_id || ''), String(b.redirect_uri || '')],
        );
        const g = q.rows[0];
        if (!g) return bad();
        // Volver a conectar la misma persona y empresa reemplaza el permiso anterior.
        await pool.query('DELETE FROM mc_grants WHERE organization_id=$1 AND user_id=$2 AND id <> $3', [g.organization_id, g.user_id, g.id]);
        return ok();
      }
      if (b.grant_type === 'refresh_token') {
        if (!b.refresh_token) return bad();
        const q = await pool.query(
          `UPDATE mc_grants SET access_hash = $1, access_expires_at = now() + ($2::int * interval '1 second'), refresh_hash = $3
            WHERE refresh_hash = $4 AND ($5 = '' OR client_id = $5) RETURNING id`,
          [hash(access), ACCESS_TTL_S, hash(refresh), hash(b.refresh_token), String(b.client_id || '')],
        );
        return q.rowCount ? ok() : bad();
      }
      return res.status(400).json({ error: 'unsupported_grant_type' });
    } catch (e) {
      console.error('[claude-conector] token', e.message);
      res.status(500).json({ error: 'server_error' });
    }
  });

  /** null si la empresa puede usar el conector con esta persona; si no, el motivo. */
  async function motivoSinAcceso(org, userId, email) {
    if (!org || org.deleted_at) return 'Esta empresa ya no está disponible en KOVO.';
    if (org.business_model !== 'servicio') return 'El Motor creativo es solo para empresas de servicios.';
    const tier = await getRoleTier(userId, org.id);
    if (tier !== 'owner' && tier !== 'admin') return 'Solo el dueño o un administrador de la empresa puede usar esta conexión.';
    const access = await computeSubscriptionAccess(org.id, email);
    if (!access.canAccess) return 'El plan de esta empresa en KOVO no está activo.';
    return null;
  }

  /* ------------------ pantalla de permiso y gestión (sesión de KOVO) ------------------ */
  const api = express.Router();
  api.use(verifyToken);

  api.get('/solicitudes/:id', async (req, res) => {
    try {
      const r = await pool.query('SELECT 1 FROM mc_oauth_requests WHERE id_hash=$1 AND expires_at > now()', [hash(req.params.id)]);
      if (!r.rowCount) return res.status(404).json({ error: 'Esta solicitud venció o ya se usó. Vuelve a Claude y toca Conectar otra vez.' });
      const q = await pool.query(
        `SELECT o.id, o.name, o.business_model, o.deleted_at FROM organizations o
           JOIN organization_members m ON m.organization_id = o.id
          WHERE m.user_id = $1 AND m.is_active AND m.role IN ('owner','admin')
            AND o.deleted_at IS NULL AND o.business_model = 'servicio'
          ORDER BY o.name`,
        [req.user.userId],
      );
      const empresas = [];
      for (const o of q.rows) if (!(await motivoSinAcceso(o, req.user.userId, req.user.email))) empresas.push({ id: o.id, name: o.name });
      res.json({ empresas });
    } catch (e) {
      console.error('[claude-conector] solicitud', e.message);
      res.status(500).json({ error: 'No se pudo abrir la solicitud' });
    }
  });

  api.post('/solicitudes/:id/responder', async (req, res) => {
    try {
      const permitir = req.body && req.body.permitir === true;
      const orgId = Number(req.body && req.body.organization_id);
      if (permitir) {
        if (!Number.isInteger(orgId) || orgId <= 0) return res.status(400).json({ error: 'Elige una empresa' });
        const o = await pool.query('SELECT id, business_model, deleted_at FROM organizations WHERE id=$1', [orgId]);
        const motivo = await motivoSinAcceso(o.rows[0], req.user.userId, req.user.email);
        if (motivo) return res.status(403).json({ error: motivo });
      }
      const r = await pool.query('DELETE FROM mc_oauth_requests WHERE id_hash=$1 AND expires_at > now() RETURNING *', [hash(req.params.id)]);
      const s = r.rows[0];
      if (!s) return res.status(404).json({ error: 'Esta solicitud venció o ya se usó. Vuelve a Claude y toca Conectar otra vez.' });
      const url = new URL(s.redirect_uri);
      if (permitir) {
        const code = token();
        await pool.query(
          `INSERT INTO mc_grants (organization_id, user_id, client_id, redirect_uri, code_hash, code_challenge, code_expires_at)
           VALUES ($1,$2,$3,$4,$5,$6, now() + ($7::int * interval '1 second'))`,
          [orgId, req.user.userId, s.client_id, s.redirect_uri, hash(code), s.code_challenge, CODE_TTL_S],
        );
        url.searchParams.set('code', code);
      } else {
        url.searchParams.set('error', 'access_denied');
      }
      if (s.state != null) url.searchParams.set('state', s.state);
      res.json({ redirect: url.toString() });
    } catch (e) {
      console.error('[claude-conector] responder', e.message);
      res.status(500).json({ error: 'No se pudo completar la conexión' });
    }
  });

  api.get('/conexiones', async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT g.id, g.created_at, g.last_used_at, u.name AS persona FROM mc_grants g JOIN users u ON u.id = g.user_id
          WHERE g.organization_id = $1 AND g.refresh_hash IS NOT NULL
            AND EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id = $1 AND m.user_id = $2 AND m.is_active)
          ORDER BY g.created_at DESC`,
        [req.user.organizationId, req.user.userId],
      );
      res.json({ url: `${baseUrl(req)}/mcp`, conexiones: q.rows });
    } catch (e) {
      console.error('[claude-conector] conexiones', e.message);
      res.status(500).json({ error: 'No se pudieron leer las conexiones' });
    }
  });

  api.delete('/conexiones/:id', async (req, res) => {
    try {
      const tier = await getRoleTier(req.user.userId, req.user.organizationId);
      if (tier !== 'owner' && tier !== 'admin') return res.status(403).json({ error: 'No tienes permisos para esta acción' });
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Conexión no válida' });
      const q = await pool.query('DELETE FROM mc_grants WHERE id=$1 AND organization_id=$2', [id, req.user.organizationId]);
      if (!q.rowCount) return res.status(404).json({ error: 'Esa conexión ya no existe' });
      res.json({ ok: true });
    } catch (e) {
      console.error('[claude-conector] desconectar', e.message);
      res.status(500).json({ error: 'No se pudo desconectar' });
    }
  });
  root.use('/api/claude-conector', api);

  /* ------------------------------------- MCP ------------------------------------ */
  function unauthorized(req, res) {
    res
      .status(401)
      .set('WWW-Authenticate', `Bearer resource_metadata="${baseUrl(req)}/.well-known/oauth-protected-resource/mcp"`)
      .json({ error: 'invalid_token' });
  }

  root.post('/mcp', async (req, res) => {
    const auth = String(req.headers.authorization || '');
    if (!auth.startsWith('Bearer ')) return unauthorized(req, res);
    let ctx;
    try {
      const q = await pool.query(
        `UPDATE mc_grants g SET last_used_at = now() FROM users u, organizations o
          WHERE g.access_hash = $1 AND g.access_expires_at > now() AND u.id = g.user_id AND o.id = g.organization_id
          RETURNING g.id AS grant_id, g.user_id, u.email, o.id, o.name, o.business_model, o.deleted_at`,
        [hash(auth.slice(7))],
      );
      const g = q.rows[0];
      if (!g) return unauthorized(req, res);
      ctx = { orgId: g.id, grantId: g.grant_id, base: baseUrl(req), empresa: g.name, motivo: await motivoSinAcceso(g, g.user_id, g.email) };
    } catch (e) {
      console.error('[claude-conector] mcp auth', e.message);
      return res.status(500).json({ error: 'server_error' });
    }

    const msg = req.body;
    if (!msg || Array.isArray(msg) || msg.jsonrpc !== '2.0') {
      return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
    }
    if (msg.id === undefined || msg.id === null) return res.status(202).end();
    const reply = (result) => res.json({ jsonrpc: '2.0', id: msg.id, result });
    const rpcError = (code, message) => res.json({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
    const text = (t, isError = false) => reply({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

    switch (msg.method) {
      case 'initialize': {
        const asked = msg.params && msg.params.protocolVersion;
        return reply({
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'kovo', title: 'KOVO · Motor creativo', version: '1.0.0' },
          instructions: 'KOVO guía el marketing de una empresa. kovo_cerebro tiene quién es la empresa, su marca, ofertas, avatares y aprendizajes: léelo antes de crear cualquier cosa. Cuando la persona quiera que investigues y le recomiendes cómo vender algo, usa kovo_base y kovo_proponer_base: primero investigación, luego la base que ella aprueba punto por punto, y solo después los entregables. Para creativos, llama a kovo_estado antes de hacer nada: ahí están la etapa actual del Motor creativo, qué toca y las reglas.',
        });
      }
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({
          tools: tools.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: { readOnlyHint: Boolean(t.readOnly), destructiveHint: false, openWorldHint: false },
          })),
        });
      case 'tools/call': {
        const tool = tools.find((t) => t.name === (msg.params && msg.params.name));
        if (!tool) return rpcError(-32602, 'Herramienta desconocida');
        if (ctx.motivo) return text(ctx.motivo, true);
        const args = msg.params.arguments;
        try {
          return text(JSON.stringify(await tool.run(ctx, args && typeof args === 'object' ? args : {}), null, 2));
        } catch (e) {
          if (e instanceof MotorError) return text(e.message, true);
          console.error(`[claude-conector] ${tool.name}`, e.message);
          return text('KOVO tuvo un problema al hacer eso. Intenta otra vez en un momento.', true);
        }
      }
      default:
        return rpcError(-32601, 'Método no soportado');
    }
  });
  // Subida de la imagen con el enlace de un solo uso que dio kovo_subir_imagen.
  root.post('/mcp/subir/:ticket', limit(60), express.raw({ type: () => true, limit: imagenes.MAX_BYTES }), async (req, res) => {
    try {
      const q = await pool.query(
        `DELETE FROM mc_upload_tickets t USING mc_grants g, users u, organizations o
          WHERE t.token_hash = $1 AND t.expires_at > now() AND g.id = t.grant_id AND u.id = g.user_id AND o.id = g.organization_id
          RETURNING t.piece_id, g.user_id, u.email, o.id, o.business_model, o.deleted_at`,
        [hash(req.params.ticket)],
      );
      const t = q.rows[0];
      if (!t) return res.status(404).json({ error: 'Este enlace venció o ya se usó. Pide otro con kovo_subir_imagen.' });
      const motivo = await motivoSinAcceso(t, t.user_id, t.email);
      if (motivo) return res.status(403).json({ error: motivo });
      const img = await imagenes.guardar(pool, t.id, t.piece_id, req.body);
      res.status(201).json({ guardado: `Versión ${img.version} subida a la tarjeta. Falta que la persona la apruebe en KOVO.` });
    } catch (e) {
      if (e instanceof imagenes.ImagenError) return res.status(e.status).json({ error: e.message });
      console.error('[claude-conector] subir imagen', e.message);
      res.status(500).json({ error: 'No se pudo subir la imagen' });
    }
  });

  root.all('/mcp', (req, res) => res.status(405).set('Allow', 'POST').json({ error: 'method_not_allowed' }));

  return root;
};
