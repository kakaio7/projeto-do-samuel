import { useCallback, useEffect, useState } from 'react'
import { useOutletContext, useParams } from 'react-router-dom'
import api from '../api/client'

const resources = {
  students: {
    title: 'Alunos',
    singular: 'aluno',
    columns: [['registration_number', 'Matrícula'], ['full_name', 'Nome'], ['active', 'Situação']],
    fields: [
      ['registration_number', 'Matrícula', 'text', true],
      ['full_name', 'Nome completo', 'text', true],
      ['birth_date', 'Data de nascimento', 'date'],
      ['email', 'E-mail', 'email'],
      ['guardian_name', 'Responsável', 'text'],
      ['guardian_phone', 'Telefone do responsável', 'tel'],
    ],
  },
  teachers: {
    title: 'Professores',
    singular: 'professor',
    columns: [['registration_number', 'Registro'], ['full_name', 'Nome'], ['active', 'Situação']],
    fields: [
      ['registration_number', 'Registro', 'text', true],
      ['full_name', 'Nome completo', 'text', true],
      ['user_id', 'Conta de acesso (opcional)', 'relation', false, '/teacher-accounts', 'email'],
    ],
  },
  classes: {
    title: 'Turmas',
    singular: 'turma',
    columns: [['name', 'Turma'], ['grade', 'Série'], ['school_years.year_number', 'Ano letivo'], ['active', 'Situação']],
    fields: [
      ['name', 'Nome da turma', 'text', true],
      ['grade', 'Série', 'text'],
      ['school_year_id', 'Ano letivo', 'relation', true, '/school-years', 'year_number'],
    ],
  },
  subjects: {
    title: 'Disciplinas',
    singular: 'disciplina',
    columns: [['name', 'Disciplina'], ['description', 'Descrição'], ['active', 'Situação']],
    fields: [['name', 'Nome', 'text', true], ['description', 'Descrição', 'textarea']],
  },
  'school-years': {
    title: 'Anos letivos',
    singular: 'ano letivo',
    columns: [['year_number', 'Ano'], ['start_date', 'Início'], ['end_date', 'Término'], ['active', 'Situação']],
    fields: [
      ['year_number', 'Ano', 'number', true],
      ['start_date', 'Data de início', 'date', true],
      ['end_date', 'Data de término', 'date', true],
    ],
  },
  enrollments: {
    title: 'Matrículas',
    singular: 'matrícula',
    columns: [['students.full_name', 'Aluno'], ['classes.name', 'Turma'], ['school_years.year_number', 'Ano'], ['status', 'Situação']],
    fields: [
      ['student_id', 'Aluno', 'relation', true, '/students', 'full_name'],
      ['class_id', 'Turma', 'relation', true, '/classes', 'name'],
      ['school_year_id', 'Ano letivo', 'relation', true, '/school-years', 'year_number'],
      ['enrollment_date', 'Data da matrícula', 'date'],
      ['status', 'Situação', 'select', true, [['ACTIVE', 'Ativa'], ['TRANSFERRED', 'Transferida'], ['CANCELLED', 'Cancelada'], ['COMPLETED', 'Concluída']]],
    ],
  },
}

export default function RecordsPage() {
  const { resource = 'students' } = useParams()
  const { canManageUsers } = useOutletContext()
  const config = resources[resource]
  const [items, setItems] = useState([])
  const [relations, setRelations] = useState({})
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({})
  const [history, setHistory] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!config) return
    try {
      const { data } = await api.get(`/${resource}`, { params: { q: query, page_size: 100 } })
      setItems(data.items)
      const visibleFields = config.fields.filter((field) => field[0] !== 'user_id' || canManageUsers)
      const paths = [...new Set(visibleFields.filter((field) => field[2] === 'relation').map((field) => field[4]))]
      const relationResults = await Promise.all(paths.map((path) => api.get(path, { params: { page_size: 100, active: 'true' } })))
      setRelations(Object.fromEntries(paths.map((path, index) => [path, relationResults[index].data.items])))
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível carregar os registros.')
    } finally {
      setLoading(false)
    }
  }, [canManageUsers, config, query, resource])

  useEffect(() => { load() }, [load])

  if (!config) return <p className="text-sm text-muted">Área não encontrada.</p>

  function startCreate() {
    setError('')
    const defaults = {}
    config.fields.forEach(([key, , type]) => {
      if (key === 'status') defaults[key] = 'ACTIVE'
      else if (type === 'checkbox') defaults[key] = true
      else defaults[key] = ''
    })
    setEditing('new')
    setForm(defaults)
  }

  function startEdit(item) {
    const next = {}
    config.fields.forEach(([key, , type]) => {
      const value = item[key]
      next[key] = type === 'date' && value ? value.slice(0, 10) : value ?? ''
    })
    setEditing(item.id)
    setForm(next)
  }

  function changeField(key, value) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  function preparePayload() {
    const payload = { ...form }
    config.fields.forEach(([key, , type]) => {
      if (type === 'number' && payload[key] !== '') payload[key] = Number(payload[key])
      if (type === 'date' && payload[key] === '') {
        if (key === 'enrollment_date') delete payload[key]
        else payload[key] = null
      }
      if (type === 'relation' && payload[key] === '') delete payload[key]
      if (type === 'text' || type === 'email' || type === 'tel' || type === 'textarea') {
        if (payload[key] === '') payload[key] = null
      }
    })
    return payload
  }

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      if (editing === 'new') await api.post(`/${resource}`, preparePayload())
      else await api.patch(`/${resource}/${editing}`, preparePayload())
      setEditing(null)
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível salvar. Verifique os campos e tente novamente.')
    } finally {
      setSaving(false)
    }
  }

  async function deactivate(item) {
    if (!window.confirm(`Deseja desativar este ${config.singular}?`)) return
    setError('')
    setError('')
    try {
      await api.delete(`/${resource}/${item.id}`)
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível desativar o registro.')
    }
  }

  async function showHistory(item) {
    setError('')
    try {
      const { data } = await api.get(`/students/${item.id}/attendance`)
      setHistory(data)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível carregar o histórico de frequência.')
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-brand">Cadastros</p>
          <h1 className="mt-1 text-2xl font-semibold">{config.title}</h1>
        </div>
        <button onClick={startCreate} className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1c574f]">
          + Novo {config.singular}
        </button>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="sr-only" htmlFor="record-search">Pesquisar registros</label>
        <input
          id="record-search"
          value={query}
          onChange={(event) => {
            setError('')
            setQuery(event.target.value)
          }}
          placeholder={`Pesquisar ${config.title.toLowerCase()}...`}
          className="w-full max-w-sm rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-brand"
        />
        <p className="text-sm text-muted">{items.length} registro(s) nesta página</p>
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {history && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-panel">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-sm font-medium text-brand">Histórico individual</p><h2 className="mt-1 font-semibold">{history.student.full_name} · {history.student.registration_number}</h2></div>
            <button onClick={() => setHistory(null)} className="text-sm text-muted hover:text-ink">Fechar</button>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Frequência escolar</h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-muted"><tr><th className="px-3 py-2">Data</th><th className="px-3 py-2">Turma</th><th className="px-3 py-2">Entrada</th><th className="px-3 py-2">Saída</th><th className="px-3 py-2">Situação</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{history.schoolAttendance.map((record) => <tr key={record.id}>
                  <td className="px-3 py-2">{formatDate(record.attendance_date)}</td><td className="px-3 py-2">{record.enrollments.classes.name}</td><td className="px-3 py-2">{formatTime(record.check_in)}</td><td className="px-3 py-2">{formatTime(record.check_out)}</td><td className="px-3 py-2">{record.status}</td>
                </tr>)}{history.schoolAttendance.length === 0 && <tr><td colSpan="5" className="px-3 py-5 text-center text-muted">Sem registros escolares.</td></tr>}</tbody>
              </table>
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Frequência por aula</h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-muted"><tr><th className="px-3 py-2">Data</th><th className="px-3 py-2">Turma</th><th className="px-3 py-2">Disciplina</th><th className="px-3 py-2">Situação</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{history.lessonAttendance.map((record) => <tr key={record.id}>
                  <td className="px-3 py-2">{formatDate(record.lessons.lesson_date)}</td><td className="px-3 py-2">{record.classes.name}</td><td className="px-3 py-2">{record.lessons.class_subjects.subjects.name}</td><td className="px-3 py-2">{record.status}</td>
                </tr>)}{history.lessonAttendance.length === 0 && <tr><td colSpan="4" className="px-3 py-5 text-center text-muted">Sem registros por aula.</td></tr>}</tbody>
              </table>
            </div>
          </div>
        </section>
      )}
      {editing !== null && (
        <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel sm:p-6">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="font-semibold">{editing === 'new' ? `Cadastrar ${config.singular}` : `Editar ${config.singular}`}</h2>
            <button type="button" onClick={() => setEditing(null)} className="text-sm text-muted hover:text-ink">Fechar</button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {config.fields.filter((field) => field[0] !== 'user_id' || canManageUsers).map((field) => (
              <RecordField
                key={field[0]}
                field={field}
                value={form[field[0]]}
                options={field[2] === 'relation' ? relations[field[4]] || [] : field[2] === 'select' ? field[4] : []}
                onChange={(value) => changeField(field[0], value)}
              />
            ))}
          </div>
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancelar</button>
            <button disabled={saving} className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white disabled:opacity-60">{saving ? 'Salvando…' : 'Salvar'}</button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-panel">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-muted">
              <tr>
                {config.columns.map(([, label]) => <th key={label} className="px-5 py-3 font-semibold">{label}</th>)}
                <th className="px-5 py-3 font-semibold">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={config.columns.length + 1} className="px-5 py-10 text-center text-muted">Carregando registros…</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={config.columns.length + 1} className="px-5 py-10 text-center text-muted">Nenhum registro encontrado.</td></tr>
              ) : items.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  {config.columns.map(([key]) => <td key={key} className="px-5 py-4">{renderValue(item, key)}</td>)}
                  <td className="px-5 py-4">
                    <div className="flex gap-3">
                      {resource === 'students' && <button onClick={() => showHistory(item)} className="font-medium text-sky-700 hover:underline">Frequência</button>}
                      <button onClick={() => startEdit(item)} className="font-medium text-brand hover:underline">Editar</button>
                      {item.active !== false && item.status !== 'CANCELLED' && (
                        <button onClick={() => deactivate(item)} className="font-medium text-rose-700 hover:underline">Desativar</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

function RecordField({ field, value, options, onChange }) {
  const [, label, type, required, , optionLabel] = field
  const className = 'mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-emerald-900/10'
  if (type === 'relation' || type === 'select') {
    return (
      <label className="block text-sm font-medium">
        {label}{required && <span className="ml-1 text-rose-600">*</span>}
        <select required={required} value={value ?? ''} onChange={(event) => onChange(event.target.value)} className={className}>
          <option value="">Selecione…</option>
          {type === 'relation'
            ? options.map((item) => <option key={item.id} value={item.id}>{item[optionLabel]}</option>)
            : options.map(([optionValue, optionText]) => <option key={optionValue} value={optionValue}>{optionText}</option>)}
        </select>
      </label>
    )
  }
  if (type === 'textarea') {
    return <label className="block text-sm font-medium">{label}<textarea value={value ?? ''} onChange={(event) => onChange(event.target.value)} className={className} rows={2} /></label>
  }
  return (
    <label className="block text-sm font-medium">
      {label}{required && <span className="ml-1 text-rose-600">*</span>}
      <input
        required={required}
        type={type}
        min={type === 'number' ? 2000 : undefined}
        max={type === 'number' ? 2200 : undefined}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
        className={className}
      />
    </label>
  )
}

function renderValue(item, path) {
  const value = path.split('.').reduce((result, part) => result?.[part], item)
  if (path === 'active') return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${value ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{value ? 'Ativo' : 'Inativo'}</span>
  if (path === 'status') return value || '—'
  if (path.endsWith('_date') && value) return new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR')
  return value ?? '—'
}

function formatDate(value) {
  return value ? new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '—'
}

function formatTime(value) {
  return value ? new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' }) : '—'
}
