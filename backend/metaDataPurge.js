/**
 * Borrado de lo que KOVO guarda de Meta cuando el cliente deja de usarlo
 * (Condiciones de la plataforma de Meta: se borran el token y los datos).
 * Las funciones reciben un cliente de Postgres ya dentro de una transacción.
 */

/**
 * Empresa archivada o eliminada: fuera las conexiones (con su token) y las métricas diarias.
 * Las asignaciones hechas a mano (campaña → producto o embudo) solo se borran si es eliminación definitiva,
 * porque una empresa archivada se puede reactivar.
 */
async function purgeMetaForOrganization(client, orgId, { permanent = false } = {}) {
  await client.query('DELETE FROM meta_connections WHERE organization_id = $1', [orgId]);
  await client.query('DELETE FROM meta_daily_snapshots WHERE organization_id = $1', [orgId]);
  if (permanent) {
    await client.query('DELETE FROM meta_campaign_product_links WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM embudo_campaign_overrides WHERE organization_id = $1', [orgId]);
  }
}

/**
 * Desconectar una conexión de Meta. Las métricas diarias suman todas las conexiones de la empresa,
 * así que se borran cuando ya no queda ninguna.
 * @returns {Promise<boolean>} false si la conexión no existe en esa empresa
 */
async function removeMetaConnection(client, orgId, connectionId) {
  const del = await client.query('DELETE FROM meta_connections WHERE id = $1 AND organization_id = $2', [
    connectionId,
    orgId,
  ]);
  if (del.rowCount === 0) return false;
  const left = await client.query('SELECT 1 FROM meta_connections WHERE organization_id = $1 LIMIT 1', [orgId]);
  if (left.rows.length === 0) {
    await client.query('DELETE FROM meta_daily_snapshots WHERE organization_id = $1', [orgId]);
  }
  return true;
}

module.exports = { purgeMetaForOrganization, removeMetaConnection };
