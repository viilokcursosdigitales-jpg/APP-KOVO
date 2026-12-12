/**
 * Borrado definitivo de cuentas que nunca han pagado (solo el dueño de Kovo).
 * No se borra: una cuenta protegida, la propia, alguien del equipo de otra empresa,
 * una cuenta con un plan pagado o una empresa en la que hay más personas.
 */

async function ownedOrganizations(db, userId) {
  const { rows } = await db.query(
    `SELECT o.id,
            (o.whop_membership_id IS NOT NULL OR o.subscription_expires_at IS NOT NULL) AS paid,
            EXISTS (SELECT 1 FROM organization_members x
                     WHERE x.organization_id = o.id AND x.user_id <> $1
                       AND (x.is_active OR x.archived_active)) AS shared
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
  const team = await db.query(
    `SELECT 1 FROM organization_members m
       JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND m.is_active AND m.role <> 'owner' AND o.deleted_at IS NULL
      LIMIT 1`,
    [user.id],
  );
  if (team.rows.length) return 'Es del equipo de una empresa';
  const owned = await ownedOrganizations(db, user.id);
  if (owned.some((o) => o.paid)) return 'Tiene un plan pagado o activado';
  if (owned.some((o) => o.shared)) return 'Su empresa tiene otras personas';
  return null;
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
    for (const org of owned) {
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

module.exports = { deleteBlockReason, deleteUnpaidUser };
