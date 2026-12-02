import { useEffect, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import api from '../api/client'

const metrics = [
  ['activeStudents', 'Alunos ativos'],
  ['activeTeachers', 'Professores ativos'],
  ['activeClasses', 'Turmas ativas'],
  ['activeEnrollments', 'Matrículas ativas'],
]

export default function DashboardPage() {
  const [dashboard, setDashboard] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.get('/dashboard')
      .then(({ data }) => setDashboard(data))
      .catch((requestError) => setError(requestError.response?.data?.error || 'Não foi possível carregar o painel.'))
  }, [])

  if (error) return <ErrorPanel message={error} />
  if (!dashboard) return <p className="p-8 text-sm text-muted">Carregando indicadores…</p>

  const date = new Date(`${dashboard.date}T12:00:00`)
  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-brand">Visão geral</p>
          <h1 className="mt-1 text-2xl font-semibold">Painel da escola</h1>
        </div>
        <p className="text-sm text-muted">{date.toLocaleDateString('pt-BR', { dateStyle: 'full' })}</p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(([key, label]) => (
          <article key={key} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-panel">
            <p className="text-sm text-muted">{label}</p>
            <p className="mt-3 text-3xl font-semibold tabular-nums">{dashboard.counts[key].toLocaleString('pt-BR')}</p>
            <p className="mt-2 text-xs text-muted">Conforme cadastro atual</p>
          </article>
        ))}
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-panel sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Frequência dos últimos 7 dias</h2>
              <p className="mt-1 text-sm text-muted">Somente chamadas registradas ou fechadas.</p>
            </div>
            <div className="flex gap-3 text-xs text-muted">
              <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-brand" />Presente</span>
              <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400" />Atraso</span>
              <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-rose-400" />Ausente</span>
            </div>
          </div>
          <div className="mt-6 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dashboard.attendanceTrend} barGap={3}>
                <CartesianGrid vertical={false} stroke="#e8edf2" />
                <XAxis dataKey="date" tickFormatter={(value) => value.slice(5).replace('-', '/')} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
                <Tooltip labelFormatter={(value) => new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR')} />
                <Bar dataKey="present" name="Presente" fill="#246b62" radius={[4, 4, 0, 0]} />
                <Bar dataKey="late" name="Atraso" fill="#f3b84b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="absent" name="Ausente" fill="#e07a7a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-panel sm:p-6">
          <h2 className="font-semibold">Frequência de hoje</h2>
          <p className="mt-1 text-sm text-muted">Ausências só aparecem após o fechamento da chamada.</p>
          <div className="mt-5 space-y-3">
            {[
              ['present', 'Presentes', 'text-emerald-700', 'bg-emerald-50'],
              ['late', 'Atrasados', 'text-amber-700', 'bg-amber-50'],
              ['absent', 'Ausentes', 'text-rose-700', 'bg-rose-50'],
              ['justified', 'Justificados', 'text-sky-700', 'bg-sky-50'],
              ['pending', 'Pendentes', 'text-slate-700', 'bg-slate-100'],
            ].map(([key, label, color, background]) => (
              <div key={key} className={`flex items-center justify-between rounded-xl px-4 py-3 ${background}`}>
                <span className={`text-sm font-medium ${color}`}>{label}</span>
                <span className={`font-semibold tabular-nums ${color}`}>{dashboard.attendance[key].toLocaleString('pt-BR')}</span>
              </div>
            ))}
          </div>
        </article>
      </section>
    </div>
  )
}

function ErrorPanel({ message }) {
  return <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">{message}</div>
}
