import { useState } from 'react'
import api from '../api/client'

export default function LoginPage({ onLogin }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      const { data } = await api.post('/auth/login', { email, password })
      sessionStorage.setItem('smartpresence.token', data.accessToken)
      sessionStorage.setItem('smartpresence.user', JSON.stringify(data.user))
      onLogin(data.user)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível conectar à API.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="grid min-h-screen bg-canvas text-ink lg:grid-cols-[1.05fr_0.95fr]">
      <section className="hidden flex-col justify-between bg-[#173b39] p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-white/10 text-lg font-bold">S</span>
          <span className="text-sm font-semibold tracking-[0.18em]">SMARTPRESENCE</span>
        </div>
        <div className="max-w-xl">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-emerald-200">Gestão escolar</p>
          <h1 className="mt-4 text-5xl font-semibold leading-tight">Presença clara. Rotina organizada.</h1>
          <p className="mt-5 max-w-lg text-base leading-7 text-emerald-50/75">
            Acesse os registros reais da escola, acompanhe as turmas e gerencie a frequência em um só lugar.
          </p>
        </div>
        <p className="text-sm text-emerald-50/60">Acesso restrito à equipe autorizada.</p>
      </section>

      <section className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand font-bold text-white">S</span>
            <span className="text-sm font-bold tracking-widest text-brand">SMARTPRESENCE</span>
          </div>
          <p className="text-sm font-semibold text-brand">PAINEL ADMINISTRATIVO</p>
          <h2 className="mt-2 text-3xl font-semibold">Entre na sua conta</h2>
          <p className="mt-2 text-sm leading-6 text-muted">Use as credenciais fornecidas pela administração da escola.</p>

          <form onSubmit={submit} className="mt-8 space-y-5">
            <label className="block text-sm font-medium">
              E-mail
              <input
                autoComplete="username"
                required
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 outline-none transition focus:border-brand focus:ring-4 focus:ring-emerald-900/10"
              />
            </label>
            <label className="block text-sm font-medium">
              Senha
              <input
                autoComplete="current-password"
                required
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 outline-none transition focus:border-brand focus:ring-4 focus:ring-emerald-900/10"
              />
            </label>
            {error && <p role="alert" className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-brand px-4 py-3 font-semibold text-white transition hover:bg-[#1c574f] disabled:cursor-wait disabled:opacity-60"
            >
              {submitting ? 'Verificando…' : 'Entrar no painel'}
            </button>
          </form>
          <p className="mt-8 text-xs leading-5 text-muted">
            Os dados exibidos após o login vêm do banco da escola. Se ainda não há uma conta, peça ao administrador para provisionar o primeiro acesso.
          </p>
        </div>
      </section>
    </main>
  )
}
