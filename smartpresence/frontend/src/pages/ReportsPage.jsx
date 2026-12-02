import { useEffect, useState } from 'react'
import api from '../api/client'

export default function ReportsPage() {
  const [range, setRange] = useState(initialRange)
  const [classId, setClassId] = useState('')
  const [report, setReport] = useState(null)
  const [classes, setClasses] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    api.get('/classes', { params: { active: 'true', page_size: 100 } })
      .then(({ data }) => setClasses(data.items))
      .catch((requestError) => setError(requestError.response?.data?.error || 'Não foi possível carregar as turmas.'))
  }, [])

  useEffect(() => {
    let active = true
    api.get('/reports/attendance', { params: { start: range.start, end: range.end, ...(classId ? { class_id: classId } : {}) } })
      .then(({ data }) => { if (active) { setReport(data); setError('') } })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Não foi possível gerar o relatório.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [range, classId])

  function updateRange(key, value) {
    setLoading(true)
    setReport(null)
    setRange((current) => ({ ...current, [key]: value }))
  }

  function exportCsv() {
    if (!report) return
    const rows = [
      ['Data', 'Presentes', 'Atrasos', 'Ausentes', 'Justificados', 'Pendentes'],
      ...report.trend.map((item) => [item.date, item.present, item.late, item.absent, item.justified, item.pending]),
    ]
    const content = `\uFEFF${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}`
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `smartpresence-frequencia-${report.start}-${report.end}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const summary = report?.summary || {}
  const metrics = [
    ['present', 'Presentes', 'text-emerald-700'],
    ['late', 'Atrasos', 'text-amber-700'],
    ['absent', 'Ausentes', 'text-rose-700'],
    ['justified', 'Justificados', 'text-sky-700'],
    ['pending', 'Pendentes', 'text-slate-600'],
  ]

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-sm font-medium text-brand">Análise escolar</p><h1 className="mt-1 text-2xl font-semibold">Relatório de frequência</h1></div>
        <button disabled={!report} onClick={exportCsv} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50">Exportar CSV</button>
      </header>
      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-panel">
        <label className="text-sm font-medium">De<input type="date" value={range.start} onChange={(event) => updateRange('start', event.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-2" /></label>
        <label className="text-sm font-medium">Até<input type="date" value={range.end} onChange={(event) => updateRange('end', event.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-2" /></label>
        <label className="text-sm font-medium">Turma<select value={classId} onChange={(event) => { setLoading(true); setReport(null); setClassId(event.target.value) }} className="mt-1 block min-w-48 rounded-lg border border-slate-200 bg-white px-3 py-2"><option value="">Todas as turmas</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      </section>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {loading && <p className="text-sm text-muted">Atualizando relatório…</p>}
      {report && <>
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {metrics.map(([key, label, color]) => <article key={key} className="rounded-xl border border-slate-200 bg-white p-4 shadow-panel"><p className="text-sm text-muted">{label}</p><p className={`mt-2 text-2xl font-semibold tabular-nums ${color}`}>{(summary[key] || 0).toLocaleString('pt-BR')}</p></article>)}
        </section>
        <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-panel">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-muted"><tr><th className="px-5 py-3">Data</th><th className="px-5 py-3">Presente</th><th className="px-5 py-3">Atraso</th><th className="px-5 py-3">Ausente</th><th className="px-5 py-3">Justificado</th><th className="px-5 py-3">Pendente</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{report.trend.map((item) => <tr key={item.date}>
              <td className="px-5 py-3 font-medium">{formatDate(item.date)}</td><td className="px-5 py-3">{item.present}</td><td className="px-5 py-3">{item.late}</td><td className="px-5 py-3">{item.absent}</td><td className="px-5 py-3">{item.justified}</td><td className="px-5 py-3">{item.pending}</td>
            </tr>)}{report.trend.length === 0 && <tr><td colSpan="6" className="px-5 py-8 text-center text-muted">Nenhuma frequência registrada no período selecionado.</td></tr>}</tbody>
          </table>
        </section>
        <p className="text-xs leading-5 text-muted">Relatório calculado a partir dos registros de frequência escolar existentes. Pendências não são tratadas como ausências. Totais representam registros por aluno e por dia.</p>
      </>}
    </div>
  )
}

function initialRange() {
  const now = new Date()
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map(({ type, value }) => [type, value]))
  const end = `${parts.year}-${parts.month}-${parts.day}`
  const startDate = new Date(`${end}T00:00:00.000Z`)
  startDate.setUTCDate(startDate.getUTCDate() - 6)
  return { start: startDate.toISOString().slice(0, 10), end }
}

function csvCell(value) {
  return `"${String(value).replaceAll('"', '""')}"`
}

function formatDate(value) {
  return new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR')
}
