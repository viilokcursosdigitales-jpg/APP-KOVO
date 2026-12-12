/**
 * Borrado definitivo de cuentas sin pagar (solo el dueño de Kovo).
 * No se borra: una cuenta protegida, la propia, una con suscripción en Whop o plan Pro vigente,
 * ni la única dueña de una empresa donde hay más personas.
 */

async function ownedOrganizations(db, userId) {
  const { rows } = await db.query(
    `SELECT o.id,
            (o.whop_membership_id IS NOT NULL AND o.whop_transferred_to IS NULL) AS whop,
            (o.plan = 'pro' AND COALESCE(o.subscription_expires_at > now(), false)) AS pro,
            EXISTS (SELECT 1 FROM organization_members x
                     WHERE x.organization_id = o.id AND x.user_id <> $1
                       AND (x.is_active OR x.archived_active)) AS shared,
            EXISTS (SELECT 1 FROM organization_members x
                     WHERE x.organization_id = o.id AND x.user_id <> $1
                       AND x.role = 'owner' AND x.is_active) AS other_owner
       FROM organization_members m
       JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND m.role = 'owner'`,
    [userId],
  );
  return rows;
}

/** Motivo por el que la cuenta no se puede borrar, o null si se puede. */
async function deleteBlockReason(db, user, { protectedEmails, selfId }) {
  const email = String(user.email || '').trim().toLowerCase();
  if (Number(user.id) === Number(selfId) || protectedEmails.includes(email)) return 'Cuenta protegida';
  const owned = await ownedOrganizations(db, user.id);
  if (owned.some((o) => o.whop)) return 'Tiene una suscripción en Whop';
  if (owned.some((o) => o.pro)) return 'Tiene un plan Pro activo';
  if (owned.some((o) => o.shared && !o.other_owner)) return 'Su empresa tiene otras personas';
  return null;
}

/** Aviso antes de borrar a alguien que está en el equipo de otra empresa (perderá el acceso). */
async function deleteWarning(db, userId) {
  const { rows } = await db.query(
    `SELECT o.name FROM organization_members m
       JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND m.is_active AND m.role <> 'owner' AND o.deleted_at IS NULL
      ORDER BY o.name`,
    [userId],
  );
  return rows.length ? `Es del equipo de ${rows.map((r) => r.name).join(', ')}: perderá el acceso` : null;
}

/** Borra una cuenta y sus empresas en una sola transacción: si algo falla, no se borra nada. */
async function deleteUnpaidUser(pool, userId, opts) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT id, email FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const user = found.rows[0];
    const reason = user ? await deleteBlockReason(client, user, opts) : 'La cuenta ya no existe';
    if (reason) {
      await client.query('ROLLBACK');
      return { id: userId, email: user?.email || null, deleted: false, reason };
    }
    const owned = await ownedOrganizations(client, userId);
    // Las invitaciones enviadas apuntan a la cuenta sin borrado en cascada.
    await client.query('DELETE FROM invitations WHERE invited_by = $1', [userId]);
    // Una empresa con otro dueño se conserva: solo sale esta cuenta.
    for (const org of owned.filter((o) => !o.shared)) {
      await client.query('UPDATE organizations SET whop_transferred_to = NULL WHERE whop_transferred_to = $1', [org.id]);
      await client.query('DELETE FROM organizations WHERE id = $1', [org.id]);
    }
    await client.query('DELETE FROM users WHERE id = $1', [userId]);
    await client.query('COMMIT');
    return { id: userId, email: user.email, deleted: true };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(`[admin/users delete] cuenta ${userId}:`, e.message);
    return { id: userId, email: null, deleted: false, reason: 'No se pudo borrar' };
  } finally {
    client.release();
  }
}

module.exports = { deleteBlockReason, deleteWarning, deleteUnpaidUser };
