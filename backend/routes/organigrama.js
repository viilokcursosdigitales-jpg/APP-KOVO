'use strict';

/**
 * Organigrama: la cabeza (puesto sin área), las áreas con su color y los puestos de cada una con misión,
 * funciones, indicadores y herramientas. Leer: cualquiera del equipo. Escribir: owner/admin.
 *
 *   GET    /api/organigrama                   → { areas, roles }
 *   POST   /api/organigrama/template          → si está vacío, crea la plantilla de marketing o un organigrama en blanco ({ blank: true })
 *   POST   /api/organigrama/areas             → crea un área   · PUT /areas/:id · DELETE /areas/:id (borra sus puestos)
 *   POST   /api/organigrama/roles             → crea un puesto · PUT /roles/:id · DELETE /roles/:id (la cabeza no se borra)
 *   PUT    /api/organigrama/roles/:id/move    → { area_id, before_id } cambia de área u orden
 */

const express = require('express');

const COLOR = /^#[0-9a-fA-F]{6}$/;
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const intIn = (v, min, max) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const list = (v, max, len) =>
  (Array.isArray(v) ? v : [])
    .slice(0, max)
    .map((x) => str(x, len))
    .filter(Boolean);

/** Plantilla de un equipo de marketing que vende por redes orgánicas, anuncios, WhatsApp y página web. */
const TEMPLATE = {
  head: {
    title: 'Director/a de Marketing y Crecimiento',
    summary: 'Fija la meta de ventas, reparte el presupuesto entre orgánico, anuncios, WhatsApp y web, y revisa los números cada semana.',
  },
  areas: [
    {
      name: 'Contenido orgánico', color: '#7c4ddb', icon: '🎬', objective: 'Atraer y calentar audiencia en redes sin pagar anuncios, y llevarla a WhatsApp.',
      roles: [
        ['Gerente de Redes Sociales', 'Calendario, responsables y calidad de cada publicación. Mide qué contenido trae mensajes.', ['Mensajes por mes', 'Alcance'], ['Planificar el calendario de contenido', 'Asignar y revisar cada pieza', 'Medir qué contenido trae mensajes']],
        ['Estratega de contenido y guiones', 'Define pilares, ganchos y guiones de reels y carruseles para cada tipo de cliente.', ['Retención', 'Guiones por semana'], ['Definir los pilares de contenido', 'Escribir ganchos y guiones']],
        ['Editor/a de vídeo', 'Corta, subtitula y pone música a reels y shorts. Entrega en 48 h.', ['Reels por semana'], ['Editar reels y shorts', 'Subtitular y poner música']],
        ['Diseñador/a gráfico', 'Carruseles, portadas y miniaturas con la marca.', [], ['Diseñar carruseles y portadas', 'Mantener la identidad visual']],
        ['Community manager', 'Responde comentarios y mensajes y pasa a los interesados al chat de ventas.', ['Respuesta en menos de 1 h'], ['Responder comentarios y mensajes', 'Pasar los interesados a WhatsApp']],
      ],
    },
    {
      name: 'Publicidad pagada', color: '#2f6fe4', icon: '🎯', objective: 'Traer tráfico frío a WhatsApp y a la página con anuncios que se pagan solos.',
      roles: [
        ['Media buyer (Meta y TikTok Ads)', 'Crea campañas, vigila el presupuesto y corta o escala según el costo por mensaje y por venta.', ['CPA', 'ROAS', 'Costo por mensaje'], ['Crear y lanzar campañas de mensajes a WhatsApp y de tráfico a la página', 'Revisar el gasto cada día y pausar lo que no rinde', 'Escalar el presupuesto de los anuncios ganadores', 'Reportar costo por mensaje y por venta cada semana']],
        ['Estratega creativo de anuncios', 'Ángulos, guiones y variantes para probar cada semana. Decide qué anuncio vive.', ['Variantes por semana', 'CTR'], ['Proponer ángulos y guiones de anuncios', 'Decidir qué anuncio sigue']],
        ['Analista de datos y tracking', 'Píxel, conversiones y tableros: de qué canal sale cada venta.', [], ['Configurar el píxel y las conversiones', 'Armar tableros de resultados']],
      ],
    },
    {
      name: 'Venta directa por WhatsApp', color: '#1f9d55', icon: '💬', objective: 'Convertir cada mensaje en una venta dentro del mismo chat.',
      roles: [
        ['Líder de ventas WhatsApp', 'Guion de venta, metas diarias y revisión de chats. Entrena al equipo.', ['Cierre %', 'Ventas por día'], ['Mantener el guion de venta', 'Revisar chats y entrenar al equipo']],
        ['Asesores comerciales', 'Responden en menos de 5 minutos, resuelven dudas, cotizan y cierran el pedido.', ['Respuesta en menos de 5 min', 'Pedidos'], ['Responder en menos de 5 minutos', 'Cotizar y cerrar el pedido']],
        ['Automatización y chatbots', 'Flujos de ManyChat, respuestas rápidas, etiquetas y paso a una persona.', ['% automático'], ['Crear flujos en ManyChat', 'Etiquetar y pasar a una persona']],
        ['Seguimiento y recompra', 'Recupera a los que no compraron, postventa y reseñas.', [], ['Recuperar a los que no compraron', 'Postventa y reseñas']],
      ],
    },
    {
      name: 'Venta directa en la web', color: '#e08a14', icon: '🛒', objective: 'Convertir las visitas de la página en pedidos, sin pasar por el chat.',
      roles: [
        ['Líder de e-commerce', 'Ofertas, precios y experiencia de compra. Responde por la conversión de la tienda.', ['Conversión %', 'Ticket medio'], ['Definir ofertas y precios', 'Cuidar la experiencia de compra']],
        ['Desarrollador/a web (Shopify)', 'Construye y mantiene la página: velocidad, pagos y envíos.', ['Velocidad', 'Errores'], ['Construir y mantener la página', 'Cuidar pagos y envíos']],
        ['Optimizador/a de conversión', 'Pruebas A/B, pago en la tienda y carritos abandonados.', [], ['Hacer pruebas A/B', 'Recuperar carritos abandonados']],
        ['Copywriter de páginas y correos', 'Textos de venta, correos de remarketing y secuencias de recuperación.', ['Apertura', 'Ingresos por correo'], ['Escribir textos de venta', 'Escribir correos de remarketing']],
      ],
    },
  ],
};

module.exports = function createOrganigramaRouter({ pool, verifyToken, scopeToOrganization, requireRole }) {
  const router = express.Router();
  router.use(verifyToken, scopeToOrganization);
  const admin = requireRole('owner', 'admin');
  const fail = (res, where, e, msg) => {
    console.error(`[organigrama] ${where}`, e.message);
    res.status(500).json({ error: msg });
  };
  const isMember = async (orgId, userId) =>
    (await pool.query('SELECT 1 FROM organization_members WHERE organization_id=$1 AND user_id=$2 AND is_active', [orgId, userId])).rowCount > 0;

  const roleValue = (b, c) => {
    const pick = (k) => (b[k] !== undefined ? b[k] : c[k]);
    const title = str(pick('title'), 120);
    if (!title) return { error: 'Escribe el nombre del puesto' };
    return {
      value: {
        title,
        user_id: intIn(pick('user_id'), 1, 2147483647),
        person_name: str(pick('person_name'), 120),
        mission: str(pick('mission'), 600),
        summary: str(pick('summary'), 400),
        functions: JSON.stringify(list(pick('functions'), 30, 240)),
        kpis: JSON.stringify(list(pick('kpis'), 12, 60)),
        tools: JSON.stringify(list(pick('tools'), 20, 60)),
      },
    };
  };

  /** Reescribe las posiciones de los puestos de un área (null = cabeza) con el orden dado. */
  const renumber = async (orgId, areaId, ids) => {
    for (let i = 0; i < ids.length; i += 1) await pool.query('UPDATE og_roles SET position=$3 WHERE id=$1 AND organization_id=$2', [ids[i], orgId, i]);
  };

  router.get('/', async (req, res) => {
    try {
      const a = await pool.query('SELECT * FROM og_areas WHERE organization_id=$1 ORDER BY position, id', [req.organizationId]);
      const r = await pool.query('SELECT * FROM og_roles WHERE organization_id=$1 ORDER BY position, id', [req.organizationId]);
      res.json({ areas: a.rows, roles: r.rows });
    } catch (e) {
      fail(res, 'GET', e, 'No se pudo leer el organigrama');
    }
  });

  router.post('/template', admin, async (req, res) => {
    try {
      const org = req.organizationId;
      const has = await pool.query('SELECT (SELECT count(*) FROM og_areas WHERE organization_id=$1) + (SELECT count(*) FROM og_roles WHERE organization_id=$1) AS n', [org]);
      if (Number(has.rows[0].n) > 0) return res.status(400).json({ error: 'El organigrama ya tiene contenido' });
      const blank = req.body && req.body.blank === true;
      await pool.query('INSERT INTO og_roles (organization_id, area_id, title, summary, position) VALUES ($1, NULL, $2, $3, 0)', [
        org,
        blank ? 'Dirección' : TEMPLATE.head.title,
        blank ? '' : TEMPLATE.head.summary,
      ]);
      if (!blank) {
        for (let i = 0; i < TEMPLATE.areas.length; i += 1) {
          const ar = TEMPLATE.areas[i];
          const q = await pool.query('INSERT INTO og_areas (organization_id, name, color, icon, objective, position) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [org, ar.name, ar.color, ar.icon, ar.objective, i]);
          for (let j = 0; j < ar.roles.length; j += 1) {
            const [title, summary, kpis, functions] = ar.roles[j];
            await pool.query(
              `INSERT INTO og_roles (organization_id, area_id, title, summary, kpis, functions, position) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,
              [org, q.rows[0].id, title, summary, JSON.stringify(kpis), JSON.stringify(functions), j],
            );
          }
        }
      }
      const a = await pool.query('SELECT * FROM og_areas WHERE organization_id=$1 ORDER BY position, id', [org]);
      const r = await pool.query('SELECT * FROM og_roles WHERE organization_id=$1 ORDER BY position, id', [org]);
      res.status(201).json({ areas: a.rows, roles: r.rows });
    } catch (e) {
      fail(res, 'template', e, 'No se pudo crear el organigrama');
    }
  });

  /* -------------------------------- áreas -------------------------------- */
  const areaValue = (b, c) => {
    const pick = (k) => (b[k] !== undefined ? b[k] : c[k]);
    const name = str(pick('name'), 80);
    if (!name) return { error: 'Escribe el nombre del área' };
    const color = COLOR.test(String(pick('color'))) ? String(pick('color')) : '#2f6fe4';
    return { value: { name, color, icon: str(pick('icon'), 8), objective: str(pick('objective'), 300) } };
  };

  router.post('/areas', admin, async (req, res) => {
    try {
      const { value, error } = areaValue(req.body || {}, {});
      if (error) return res.status(400).json({ error });
      const q = await pool.query(
        `INSERT INTO og_areas (organization_id, name, color, icon, objective, position)
         VALUES ($1,$2,$3,$4,$5,(SELECT COALESCE(MAX(position), -1) + 1 FROM og_areas WHERE organization_id=$1)) RETURNING *`,
        [req.organizationId, value.name, value.color, value.icon, value.objective],
      );
      res.status(201).json(q.rows[0]);
    } catch (e) {
      fail(res, 'areas POST', e, 'No se pudo crear el área');
    }
  });

  router.put('/areas/:id', admin, async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      const cur = id ? await pool.query('SELECT * FROM og_areas WHERE id=$1 AND organization_id=$2', [id, req.organizationId]) : { rows: [] };
      if (!cur.rows[0]) return res.status(404).json({ error: 'No existe el área' });
      const { value, error } = areaValue(req.body || {}, cur.rows[0]);
      if (error) return res.status(400).json({ error });
      const q = await pool.query('UPDATE og_areas SET name=$3, color=$4, icon=$5, objective=$6 WHERE id=$1 AND organization_id=$2 RETURNING *', [id, req.organizationId, value.name, value.color, value.icon, value.objective]);
      res.json(q.rows[0]);
    } catch (e) {
      fail(res, 'areas PUT', e, 'No se pudo guardar el área');
    }
  });

  router.delete('/areas/:id', admin, async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      if (!id) return res.status(400).json({ error: 'Área no válida' });
      await pool.query('DELETE FROM og_areas WHERE id=$1 AND organization_id=$2', [id, req.organizationId]);
      res.json({ ok: true });
    } catch (e) {
      fail(res, 'areas DELETE', e, 'No se pudo borrar el área');
    }
  });

  /* -------------------------------- puestos -------------------------------- */
  router.post('/roles', admin, async (req, res) => {
    try {
      const b = req.body || {};
      const areaId = intIn(b.area_id, 1, 2147483647);
      if (!areaId) return res.status(400).json({ error: 'Elige el área del puesto' });
      const ar = await pool.query('SELECT 1 FROM og_areas WHERE id=$1 AND organization_id=$2', [areaId, req.organizationId]);
      if (!ar.rowCount) return res.status(400).json({ error: 'Esa área no existe' });
      const { value, error } = roleValue(b, {});
      if (error) return res.status(400).json({ error });
      if (value.user_id && !(await isMember(req.organizationId, value.user_id))) return res.status(400).json({ error: 'Esa persona no es del equipo' });
      const q = await pool.query(
        `INSERT INTO og_roles (organization_id, area_id, title, user_id, person_name, mission, summary, functions, kpis, tools, position)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,(SELECT COALESCE(MAX(position), -1) + 1 FROM og_roles WHERE organization_id=$1 AND area_id=$2)) RETURNING *`,
        [req.organizationId, areaId, value.title, value.user_id, value.person_name, value.mission, value.summary, value.functions, value.kpis, value.tools],
      );
      res.status(201).json(q.rows[0]);
    } catch (e) {
      fail(res, 'roles POST', e, 'No se pudo crear el puesto');
    }
  });

  router.put('/roles/:id', admin, async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      const cur = id ? await pool.query('SELECT * FROM og_roles WHERE id=$1 AND organization_id=$2', [id, req.organizationId]) : { rows: [] };
      if (!cur.rows[0]) return res.status(404).json({ error: 'No existe el puesto' });
      const { value, error } = roleValue(req.body || {}, cur.rows[0]);
      if (error) return res.status(400).json({ error });
      if (value.user_id && !(await isMember(req.organizationId, value.user_id))) return res.status(400).json({ error: 'Esa persona no es del equipo' });
      const q = await pool.query(
        `UPDATE og_roles SET title=$3, user_id=$4, person_name=$5, mission=$6, summary=$7, functions=$8::jsonb, kpis=$9::jsonb, tools=$10::jsonb
          WHERE id=$1 AND organization_id=$2 RETURNING *`,
        [id, req.organizationId, value.title, value.user_id, value.person_name, value.mission, value.summary, value.functions, value.kpis, value.tools],
      );
      res.json(q.rows[0]);
    } catch (e) {
      fail(res, 'roles PUT', e, 'No se pudo guardar el puesto');
    }
  });

  router.put('/roles/:id/move', admin, async (req, res) => {
    try {
      const org = req.organizationId;
      const id = intIn(req.params.id, 1, 2147483647);
      const cur = id ? await pool.query('SELECT * FROM og_roles WHERE id=$1 AND organization_id=$2', [id, org]) : { rows: [] };
      const role = cur.rows[0];
      if (!role) return res.status(404).json({ error: 'No existe el puesto' });
      if (role.area_id === null) return res.status(400).json({ error: 'La cabeza del organigrama no se mueve' });
      const areaId = intIn(req.body && req.body.area_id, 1, 2147483647);
      const before = intIn(req.body && req.body.before_id, 1, 2147483647);
      const ar = areaId ? await pool.query('SELECT 1 FROM og_areas WHERE id=$1 AND organization_id=$2', [areaId, org]) : { rowCount: 0 };
      if (!ar.rowCount) return res.status(400).json({ error: 'Esa área no existe' });
      const sibs = (await pool.query('SELECT id FROM og_roles WHERE organization_id=$1 AND area_id=$2 AND id<>$3 ORDER BY position, id', [org, areaId, id])).rows.map((r) => r.id);
      const at = before ? sibs.indexOf(before) : -1;
      sibs.splice(at >= 0 ? at : sibs.length, 0, id);
      await pool.query('UPDATE og_roles SET area_id=$3 WHERE id=$1 AND organization_id=$2', [id, org, areaId]);
      await renumber(org, areaId, sibs);
      if (role.area_id !== areaId) {
        const old = (await pool.query('SELECT id FROM og_roles WHERE organization_id=$1 AND area_id=$2 ORDER BY position, id', [org, role.area_id])).rows.map((r) => r.id);
        await renumber(org, role.area_id, old);
      }
      res.json({ ok: true });
    } catch (e) {
      fail(res, 'roles move', e, 'No se pudo mover el puesto');
    }
  });

  router.delete('/roles/:id', admin, async (req, res) => {
    try {
      const id = intIn(req.params.id, 1, 2147483647);
      if (!id) return res.status(400).json({ error: 'Puesto no válido' });
      const q = await pool.query('DELETE FROM og_roles WHERE id=$1 AND organization_id=$2 AND area_id IS NOT NULL', [id, req.organizationId]);
      if (!q.rowCount) return res.status(400).json({ error: 'No se puede borrar (la cabeza del organigrama se queda)' });
      res.json({ ok: true });
    } catch (e) {
      fail(res, 'roles DELETE', e, 'No se pudo borrar el puesto');
    }
  });

  return router;
};
