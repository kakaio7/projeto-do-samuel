import { useEffect, useState } from 'react'
import api from '../api/client'

export default function AuditPage() {
  const [items, setItems] = useState([])
  const [tableName, setTableName] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    api.get('/audit', { params: tableName ? { table_name: tableName } : {} })
      .then(({ data }) => { if (active) setItems(data.items) })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Não foi possível carregar a auditoria.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tableName])

  return (
    <div className="space-y-6">
      <header><p className="text-sm font-medium text-brand">Rastreabilidade</p><h1 className="mt-1 text-2xl font-semibold">Histórico de alterações</h1></header>
      <label className="block max-w-sm text-sm font-medium">Filtrar por tabela
        <input value={tableName} onChange={(event) => { setError(''); setLoading(true); setItems([]); setTableName(event.target.value) }} placeholder="Ex.: students" className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5" />
      </label>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      <div className="space-y-3">
        {loading ? <p className="py-8 text-center text-sm text-muted">Carregando auditoria…</p>
          : items.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-muted">Nenhuma alteração encontrada.</p>
            : items.map((item) => <details key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-panel">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-semibold">{item.action} · {item.table_name} #{item.record_id}</span>
                <span className="text-muted">{item.app_users?.full_name || 'Sistema'} · {new Date(item.changed_at).toLocaleString('pt-BR')}</span>
              </summary>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {item.old_data && <JsonBlock title="Antes" data={item.old_data} />}
                {item.new_data && <JsonBlock title="Depois" data={item.new_data} />}
              </div>
            </details>)}
      </div>
      <p className="text-xs text-muted">Exibindo até 100 alterações mais recentes. Dados pessoais são visíveis somente a perfis administrativos autorizados.</p>
    </div>
  )
}

function JsonBlock({ title, data }) {
  return <div><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{title}</p><pre className="max-h-64 overflow-auto rounded-lg bg-slate-50 p-3 text-xs leading-5">{JSON.stringify(data, null, 2)}</pre></div>
}
