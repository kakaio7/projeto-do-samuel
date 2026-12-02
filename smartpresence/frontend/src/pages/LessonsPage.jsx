import { useCallback, useEffect, useState } from 'react'
import api from '../api/client'

const attendanceStatuses = [
  ['PRESENT', 'Presente'],
  ['LATE', 'Atrasado'],
  ['ABSENT', 'Ausente'],
  ['JUSTIFIED', 'Justificado'],
]

export default function LessonsPage() {
  const [mappings, setMappings] = useState([])
  const [classes, setClasses] = useState([])
  const [subjects, setSubjects] = useState([])
  const [teachers, setTeachers] = useState([])
  const [lessons, setLessons] = useState([])
  const [date, setDate] = useState(today())
  const [mappingForm, setMappingForm] = useState({ class_id: '', subject_id: '', teacher_id: '' })
  const [lessonForm, setLessonForm] = useState({ class_subject_id: '', class_id: '', lesson_date: today(), start_time: '07:20', end_time: '08:00', description: '' })
  const [selectedLesson, setSelectedLesson] = useState(null)
  const [roster, setRoster] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const [mappingsResponse, classesResponse, subjectsResponse, teachersResponse, lessonsResponse] = await Promise.all([
        api.get('/class-subjects'),
        api.get('/classes', { params: { active: 'true', page_size: 100 } }),
        api.get('/subjects', { params: { active: 'true', page_size: 100 } }),
        api.get('/teachers', { params: { active: 'true', page_size: 100 } }),
        api.get('/lessons', { params: { date } }),
      ])
      setMappings(mappingsResponse.data.items.filter((item) => item.active))
      setClasses(classesResponse.data.items)
      setSubjects(subjectsResponse.data.items)
      setTeachers(teachersResponse.data.items)
      setLessons(lessonsResponse.data.items)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível carregar as aulas.')
    } finally {
      setLoading(false)
    }
  }, [date])

  useEffect(() => { load() }, [load])

  async function createMapping(event) {
    event.preventDefault()
    setError('')
    try {
      await api.post('/class-subjects', Object.fromEntries(Object.entries(mappingForm).map(([key, value]) => [key, String(value)])))
      setMappingForm({ class_id: '', subject_id: '', teacher_id: '' })
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível vincular a disciplina.')
    }
  }

  async function createLesson(event) {
    event.preventDefault()
    setError('')
    const mapping = mappings.find((item) => String(item.id) === lessonForm.class_subject_id)
    if (!mapping) return setError('Selecione uma atribuição de turma e disciplina ativa.')
    try {
      await api.post('/lessons', {
        ...lessonForm,
        class_subject_id: String(mapping.id),
        class_id: String(mapping.class_id),
        description: lessonForm.description || null,
      })
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível criar a aula.')
    }
  }

  async function openRoster(lesson) {
    setSelectedLesson(lesson)
    setError('')
    try {
      const { data } = await api.get(`/lessons/${lesson.id}/attendance`)
      setRoster(data.items)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível carregar a chamada da aula.')
    }
  }

  async function changeAttendance(item, status) {
    if (item.status === status) return
    const reason = item.attendance ? window.prompt('Informe o motivo obrigatório para corrigir este registro:') : undefined
    if (item.attendance && !reason?.trim()) return
    try {
      await api.patch(`/lessons/${selectedLesson.id}/attendance/${item.enrollment_id}`, {
        status,
        ...(reason ? { correction_reason: reason.trim() } : {}),
      })
      await openRoster(selectedLesson)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível salvar a frequência.')
    }
  }

  async function closeLesson() {
    if (!window.confirm('Fechar a chamada desta aula e registrar como ausentes os alunos sem frequência?')) return
    try {
      const { data } = await api.post(`/lessons/${selectedLesson.id}/attendance/close`)
      window.alert(`Chamada fechada. ${data.markedAbsent} ausência(s) registrada(s).`)
      await load()
      await openRoster(data.lesson)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível fechar a chamada.')
    }
  }

  async function changeLessonStatus(lesson, status) {
    setError('')
    try {
      await api.patch(`/lessons/${lesson.id}/status`, { status })
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível atualizar a aula.')
    }
  }

  return (
    <div className="space-y-6">
      <header><p className="text-sm font-medium text-brand">Frequência por aula</p><h1 className="mt-1 text-2xl font-semibold">Aulas e chamadas</h1></header>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

      <details className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel">
        <summary className="cursor-pointer font-semibold">Vincular disciplina, turma e professor</summary>
        <form onSubmit={createMapping} className="mt-4 grid gap-3 sm:grid-cols-3">
          <Select label="Turma" value={mappingForm.class_id} onChange={(value) => setMappingForm({ ...mappingForm, class_id: value })} options={classes.map((item) => [item.id, item.name])} />
          <Select label="Disciplina" value={mappingForm.subject_id} onChange={(value) => setMappingForm({ ...mappingForm, subject_id: value })} options={subjects.map((item) => [item.id, item.name])} />
          <Select label="Professor" value={mappingForm.teacher_id} onChange={(value) => setMappingForm({ ...mappingForm, teacher_id: value })} options={teachers.map((item) => [item.id, item.full_name])} />
          <button className="w-fit rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white">Criar vínculo</button>
        </form>
      </details>

      <form onSubmit={createLesson} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-panel sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
        <h2 className="font-semibold sm:col-span-2 lg:col-span-5">Agendar aula</h2>
        <Select label="Turma / disciplina / professor" value={lessonForm.class_subject_id} onChange={(value) => setLessonForm({ ...lessonForm, class_subject_id: value })} options={mappings.map((item) => [item.id, `${item.classes.name} · ${item.subjects.name} · ${item.teachers.full_name}`])} />
        <label className="text-sm font-medium">Data<input required type="date" value={lessonForm.lesson_date} onChange={(event) => setLessonForm({ ...lessonForm, lesson_date: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2" /></label>
        <label className="text-sm font-medium">Início<input required type="time" value={lessonForm.start_time} onChange={(event) => setLessonForm({ ...lessonForm, start_time: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2" /></label>
        <label className="text-sm font-medium">Término<input required type="time" value={lessonForm.end_time} onChange={(event) => setLessonForm({ ...lessonForm, end_time: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2" /></label>
        <button disabled={!mappings.length} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Agendar</button>
        <input aria-label="Descrição da aula" placeholder="Descrição (opcional)" value={lessonForm.description} onChange={(event) => setLessonForm({ ...lessonForm, description: event.target.value })} className="rounded-lg border border-slate-200 px-3 py-2 sm:col-span-2 lg:col-span-5" />
      </form>

      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Aulas agendadas</h2>
        <label className="text-sm">Data<input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="ml-2 rounded-lg border border-slate-200 bg-white px-3 py-2" /></label>
      </div>
      <div className="space-y-3">
        {loading ? <p className="py-8 text-center text-sm text-muted">Carregando aulas…</p>
          : lessons.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-muted">Nenhuma aula nesta data.</p>
            : lessons.map((lesson) => <article key={lesson.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-panel">
              <div><p className="font-semibold">{lesson.classes.name} · {lesson.class_subjects.subjects.name}</p><p className="mt-1 text-sm text-muted">{lesson.class_subjects.teachers.full_name} · {time(lesson.start_time)}–{time(lesson.end_time)} · {lesson.status}</p></div>
              <div className="flex gap-2"><button onClick={() => openRoster(lesson)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-slate-50">Chamada</button>{lesson.status !== 'CANCELLED' && lesson.status !== 'FINISHED' && <button onClick={() => changeLessonStatus(lesson, 'CANCELLED')} className="rounded-lg px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50">Cancelar aula</button>}</div>
            </article>)}
      </div>

      {selectedLesson && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-sm font-medium text-brand">Lista de chamada</p><h2 className="font-semibold">{selectedLesson.classes?.name || 'Turma'} · {selectedLesson.class_subjects?.subjects?.name || 'Aula'}</h2></div>
          <div className="flex gap-2"><button onClick={closeLesson} className="rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white">Fechar chamada</button><button onClick={() => setSelectedLesson(null)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">Fechar lista</button></div>
        </div>
        {roster.length === 0 ? <p className="text-sm text-muted">Não há matrículas ativas para esta aula.</p> : <div className="space-y-2">{roster.map((item) => <div key={item.enrollment_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
          <span className="text-sm font-medium">{item.student.full_name} <span className="font-normal text-muted">· {item.student.registration_number}</span></span>
          <select aria-label={`Frequência de ${item.student.full_name}`} value={item.status === 'PENDING' ? '' : item.status} onChange={(event) => changeAttendance(item, event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs">
            <option value="">Pendente</option>{attendanceStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>)}</div>}
      </section>}
    </div>
  )
}

function Select({ label, value, onChange, options }) {
  return <label className="block text-sm font-medium">{label}<select required value={value} onChange={(event) => onChange(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"><option value="">Selecione…</option>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
}

function today() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

function time(value) {
  return value ? new Date(value).toISOString().slice(11, 16) : '—'
}
