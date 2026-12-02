import { useCallback, useEffect, useState } from 'react'
import api from '../api/client'

const statuses = [
  ['PRESENT', 'Presente'],
  ['LATE', 'Atrasado'],
  ['ABSENT', 'Ausente'],
  ['JUSTIFIED', 'Justificado'],
]

export default function TeacherPage() {
  const [date, setDate] = useState(today())
  const [lessons, setLessons] = useState([])
  const [lesson, setLesson] = useState(null)
  const [roster, setRoster] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const loadLessons = useCallback(async () => {
    try {
      const { data } = await api.get('/teacher/lessons', { params: { date } })
      setLessons(data.items)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível carregar suas aulas.')
    } finally {
      setLoading(false)
    }
  }, [date])

  useEffect(() => { loadLessons() }, [loadLessons])

  async function openLesson(item) {
    setError('')
    setLesson(item)
    try {
      const { data } = await api.get(`/teacher/lessons/${item.id}/attendance`)
      setLesson(data.lesson)
      setRoster(data.items)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível carregar a chamada.')
    }
  }

  async function mark(item, status) {
    if (item.status === status) return
    const reason = item.attendance ? window.prompt('Informe o motivo obrigatório para corrigir este registro:') : undefined
    if (item.attendance && !reason?.trim()) return
    setError('')
    try {
      await api.patch(`/teacher/lessons/${lesson.id}/attendance/${item.enrollment_id}`, {
        status,
        ...(reason ? { correction_reason: reason.trim() } : {}),
      })
      await openLesson(lesson)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível registrar a frequência.')
    }
  }

  async function closeAttendance() {
    if (!window.confirm('Fechar esta chamada? Alunos sem registro serão marcados como ausentes.')) return
    try {
      const { data } = await api.post(`/teacher/lessons/${lesson.id}/attendance/close`)
      window.alert(`Chamada fechada. ${data.markedAbsent} ausência(s) registrada(s).`)
      await loadLessons()
      await openLesson(data.lesson)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível fechar a chamada.')
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-sm font-medium text-brand">Área do professor</p><h1 className="mt-1 text-2xl font-semibold">Minhas aulas</h1></div>
        <label className="text-sm font-medium">Data<input type="date" value={date} onChange={(event) => { setError(''); setDate(event.target.value) }} className="ml-3 rounded-lg border border-slate-200 bg-white px-3 py-2" /></label>
      </header>
      <p className="text-sm text-muted">Você verá somente as turmas e aulas vinculadas ao seu perfil.</p>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {loading ? <p className="py-8 text-center text-sm text-muted">Carregando aulas…</p>
        : lessons.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-muted">Nenhuma aula vinculada nesta data.</p>
          : <div className="space-y-3">{lessons.map((item) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-panel">
            <div><h2 className="font-semibold">{item.classes.name} · {item.class_subjects.subjects.name}</h2><p className="mt-1 text-sm text-muted">{formatTime(item.start_time)}–{formatTime(item.end_time)} · {item.status}</p></div>
            <button onClick={() => openLesson(item)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-slate-50">Abrir chamada</button>
          </article>)}</div>}

      {lesson && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-sm font-medium text-brand">Chamada</p><h2 className="font-semibold">{lesson.classes.name} · {lesson.class_subjects.subjects.name}</h2></div>
          <div className="flex gap-2"><button onClick={closeAttendance} disabled={lesson.status === 'FINISHED'} className="rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Fechar chamada</button><button onClick={() => setLesson(null)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">Fechar</button></div>
        </div>
        {roster.length === 0 ? <p className="text-sm text-muted">Não há matrículas ativas nesta aula.</p>
          : <div className="space-y-2">{roster.map((item) => <div key={item.enrollment_id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
            <span className="text-sm font-medium">{item.student.full_name} <span className="font-normal text-muted">· {item.student.registration_number}</span></span>
            <select aria-label={`Frequência de ${item.student.full_name}`} value={item.status === 'PENDING' ? '' : item.status} disabled={lesson.status === 'FINISHED'} onChange={(event) => mark(item, event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs">
              <option value="">Pendente</option>{statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>)}</div>}
      </section>}
    </div>
  )
}

function today() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

function formatTime(value) {
  return value ? new Date(value).toISOString().slice(11, 16) : '—'
}
