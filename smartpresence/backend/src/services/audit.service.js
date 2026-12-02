export async function writeAudit(tx, { tableName, recordId, action, actorUserId, oldData, newData }) {
  const data = {
    table_name: tableName,
    record_id: BigInt(recordId),
    action,
    actor_user_id: actorUserId ? BigInt(actorUserId) : null,
  }

  if (oldData !== undefined) data.old_data = jsonSafe(oldData)
  if (newData !== undefined) data.new_data = jsonSafe(newData)

  await tx.audit_logs.create({ data })
}

function jsonSafe(value) {
  return JSON.parse(
    JSON.stringify(value, (_key, item) => {
      if (typeof item === 'bigint') return item.toString()
      if (item instanceof Date) return item.toISOString()
      return item
    }),
  )
}
