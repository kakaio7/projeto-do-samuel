import { useCallback, useEffect, useState } from 'react'
import api from '../api/client'

const statuses = [
  ['PRESENT', 'Presente'],
  ['LATE', 'Atrasado'],
  ['ABSENT', 'Ausente'],
  ['JUSTIFIED', 'Justificado'],
]

export default function AttendancePage() {
  const [date, setDate] = useState(todayInSchoolTimezone())
  const [items, setItems] = useState([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingId, setSavingId] = useState('')

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/attendance/school', { params: { date } })
      setItems(data.items)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível carregar a chamada.')
    } finally {
      setLoading(false)
    }
  }, [date])

  useEffect(() => { load() }, [load])

  async function updateStatus(item, status) {
    if (item.status === status) return
    const reason = item.attendance
      ? window.prompt('Informe o motivo obrigatório para corrigir este registro:')
      : undefined
    if (item.attendance && !reason?.trim()) return
    setError('')
    setSavingId(String(item.enrollment_id))
    setError('')
    try {
      await api.patch(`/attendance/school/${item.enrollment_id}`, {
        date,
        status,
        ...(reason ? { reason: reason.trim() } : {}),
      })
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível registrar a frequência.')
    } finally {
      setSavingId('')
    }
  }

  async function closeAttendance() {
    if (!window.confirm(`Fechar a chamada de ${formatDate(date)}? Pendências serão registradas como ausências.`)) return
    setError('')
    try {
      const { data } = await api.post('/attendance/school/close', { date })
      window.alert(`Chamada fechada. ${data.markedAbsent} ausência(s) registrada(s).`)
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível fechar a chamada.')
    }
  }

  const filtered = items.filter((item) => {
    const needle = query.trim().toLocaleLowerCase('pt-BR')
    return !needle || `${item.student.full_name} ${item.student.registration_number} ${item.class.name}`.toLocaleLowerCase('pt-BR').includes(needle)
  })

  const pendingCount = items.filter((item) => item.status === 'PENDING').length
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-sm font-medium text-brand">Frequência escolar</p><h1 className="mt-1 text-2xl font-semibold">Chamada diária</h1></div>
        <button onClick={closeAttendance} disabled={loading || pendingCount === 0} className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1c574f] disabled:cursor-not-allowed disabled:opacity-50">
          Fechar chamada ({pendingCount} pendente{pendingCount === 1 ? '' : 's'})
        </button>
      </header>
      <div className="flex flex-wrap gap-3">
        <label className="text-sm font-medium">Data
          <input type="date" value={date} onChange={(event) => { setError(''); setDate(event.target.value) }} className="ml-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
        </label>
        <input aria-label="Pesquisar chamada" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar aluno ou turma" className="w-full max-w-sm rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
      </div>
      <p className="text-sm text-muted">Leituras RFID não criam ausências automaticamente. Ausentes são marcados somente ao fechar a chamada.</p>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-panel">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-muted"><tr>
            <th className="px-5 py-3">Aluno</th><th className="px-5 py-3">Matrícula</th><th className="px-5 py-3">Turma</th><th className="px-5 py-3">Entrada</th><th className="px-5 py-3">Saída</th><th className="px-5 py-3">Situação</th><th className="px-5 py-3">Registrar</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? <tr><td colSpan="7" className="px-5 py-10 text-center text-muted">Carregando chamada…</td></tr>
              : filtered.length === 0 ? <tr><td colSpan="7" className="px-5 py-10 text-center text-muted">Nenhum aluno encontrado para esta data.</td></tr>
                : filtered.map((item) => (
                  <tr key={item.enrollment_id}>
                    <td className="px-5 py-4 font-medium">{item.student.full_name}</td>
                    <td className="px-5 py-4 text-muted">{item.student.registration_number}</td>
                    <td className="px-5 py-4">{item.class.name}</td>
                    <td className="px-5 py-4">{formatTime(item.attendance?.check_in)}</td>
                    <td className="px-5 py-4">{formatTime(item.attendance?.check_out)}</td>
                    <td className="px-5 py-4"><Status status={item.status} /></td>
                    <td className="px-5 py-4">
                      <select aria-label={`Situação de ${item.student.full_name}`} value={item.status === 'PENDING' ? '' : item.status} disabled={savingId === String(item.enrollment_id)} onChange={(event) => updateStatus(item, event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs">
                        <option value="">Pendente</option>
                        {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Status({ status }) {
  const styles = {
    PRESENT: 'bg-emerald-50 text-emerald-700',
    LATE: 'bg-amber-50 text-amber-700',
    ABSENT: 'bg-rose-50 text-rose-700',
    JUSTIFIED: 'bg-sky-50 text-sky-700',
    PENDING: 'bg-slate-100 text-slate-600',
  }
  const labels = { PRESENT: 'Presente', LATE: 'Atrasado', ABSENT: 'Ausente', JUSTIFIED: 'Justificado', PENDING: 'Pendente' }
  return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${styles[status] || styles.PENDING}`}>{labels[status] || status}</span>
}

function todayInSchoolTimezone() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

function formatDate(value) {
  return new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR')
}

function formatTime(value) {
  return value ? new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' }) : '—'
}
