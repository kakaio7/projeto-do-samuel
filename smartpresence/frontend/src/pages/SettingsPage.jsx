import { useEffect, useState } from 'react'
import api from '../api/client'

export default function SettingsPage() {
  const [settings, setSettings] = useState(null)
  const [form, setForm] = useState({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api.get('/settings')
      .then(({ data }) => {
        setSettings(data.settings)
        setForm({
          school_name: data.settings.school_name,
          entry_time: formatTime(data.settings.entry_time),
          exit_time: formatTime(data.settings.exit_time),
          late_tolerance_minutes: data.settings.late_tolerance_minutes,
        })
      })
      .catch((requestError) => setError(requestError.response?.data?.error || 'Não foi possível carregar as configurações.'))
  }, [])

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setMessage('')
    setError('')
    try {
      const { data } = await api.patch('/settings', {
        ...form,
        late_tolerance_minutes: Number(form.late_tolerance_minutes),
      })
      setSettings(data.settings)
      setMessage('Configurações salvas e registradas na auditoria.')
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível salvar as configurações.')
    } finally {
      setSaving(false)
    }
  }

  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header><p className="text-sm font-medium text-brand">Administração</p><h1 className="mt-1 text-2xl font-semibold">Configurações da escola</h1></header>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</p>}
      <form onSubmit={submit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-panel">
        <label className="block text-sm font-medium">Nome da escola<input required maxLength="180" value={form.school_name || ''} onChange={(event) => setField('school_name', event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">Horário de entrada<input required type="time" value={form.entry_time || ''} onChange={(event) => setField('entry_time', event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
          <label className="text-sm font-medium">Horário de saída<input required type="time" value={form.exit_time || ''} onChange={(event) => setField('exit_time', event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
        </div>
        <label className="block max-w-xs text-sm font-medium">Tolerância de atraso (minutos)<input required type="number" min="0" max="180" value={form.late_tolerance_minutes ?? ''} onChange={(event) => setField('late_tolerance_minutes', event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
        <div className="rounded-xl bg-slate-50 p-4 text-sm text-muted">
          <p>Período: <strong className="text-ink">{settings?.school_period || 'Integral'}</strong></p>
          <p className="mt-1">Fuso horário: <strong className="text-ink">{settings?.timezone || 'America/Fortaleza'}</strong></p>
        </div>
        <button disabled={!settings || saving} className="rounded-lg bg-brand px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Salvando…' : 'Salvar configurações'}</button>
      </form>
    </div>
  )
}

function formatTime(value) {
  return value ? new Date(value).toISOString().slice(11, 16) : ''
}
