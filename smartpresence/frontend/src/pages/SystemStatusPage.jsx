import { useCallback, useEffect, useState } from 'react'
import api from '../api/client'

function StatusIndicator({ state, label }) {
  const styles = {
    connected: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    unavailable: 'bg-rose-50 text-rose-700 ring-rose-200',
    loading: 'bg-slate-100 text-slate-600 ring-slate-200',
  }

  return (
    <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset ${styles[state]}`}>
      <span className={`h-2 w-2 rounded-full ${state === 'connected' ? 'bg-emerald-500' : state === 'unavailable' ? 'bg-rose-500' : 'bg-slate-400'}`} />
      {label}
    </span>
  )
}

export default function SystemStatusPage() {
  const [status, setStatus] = useState('loading')
  const [lastChecked, setLastChecked] = useState(null)

  const fetchHealth = useCallback(async () => {
    try {
      const { data } = await api.get('/health')
      return data.status === 'ok' && data.database === 'connected' ? 'connected' : 'unavailable'
    } catch {
      return 'unavailable'
    }
  }, [])

  const checkHealth = useCallback(async () => {
    setStatus('loading')
    setStatus(await fetchHealth())
    setLastChecked(new Date())
  }, [fetchHealth])

  useEffect(() => {
    let active = true

    fetchHealth().then((nextStatus) => {
      if (active) {
        setStatus(nextStatus)
        setLastChecked(new Date())
      }
    })

    return () => {
      active = false
    }
  }, [fetchHealth])

  return (
    <main className="min-h-screen bg-canvas px-5 py-10 text-ink sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-col gap-5 border-b border-slate-200 pb-8 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-brand text-lg font-bold text-white" aria-hidden="true">
              S
            </div>
            <div>
              <p className="text-sm font-semibold tracking-wide text-brand">SMARTPRESENCE</p>
              <h1 className="mt-1 text-2xl font-semibold">Preparação do sistema</h1>
            </div>
          </div>
          <span className="w-fit rounded-full bg-white px-3 py-1.5 text-xs font-medium text-muted ring-1 ring-slate-200">
            Ambiente administrativo
          </span>
        </header>

        <section className="mt-8 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <div className="rounded-2xl bg-white p-6 shadow-panel sm:p-8">
            <p className="text-sm font-semibold uppercase tracking-wider text-brand">Status da conexão</p>
            <h2 className="mt-3 text-xl font-semibold">API e banco de dados</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
              Esta verificação consulta a API e o PostgreSQL configurado. Nenhum indicador escolar é exibido até os dados reais serem conectados.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <StatusIndicator
                state={status}
                label={status === 'connected' ? 'API e banco conectados' : status === 'loading' ? 'Verificando conexão' : 'Serviço indisponível'}
              />
              <button
                type="button"
                onClick={() => {
                  setStatus('loading')
                  checkHealth()
                }}
                disabled={status === 'loading'}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-ink transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
              >
                Verificar novamente
              </button>
            </div>
            <p className="mt-4 text-xs text-muted" aria-live="polite">
              {lastChecked ? `Última verificação: ${lastChecked.toLocaleTimeString('pt-BR')}` : 'Aguardando verificação.'}
            </p>
          </div>

          <aside className="rounded-2xl border border-slate-200 bg-white p-6 shadow-panel sm:p-8">
            <h2 className="text-base font-semibold">Próxima etapa</h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              A API de autenticação está disponível. O painel escolar e as rotas de gestão serão implementados usando os modelos reais do Neon.
            </p>
            <div className="mt-5 rounded-xl bg-slate-50 p-4 text-sm">
              <p className="font-medium text-ink">Schema existente preservado</p>
              <p className="mt-1 text-muted">O Prisma foi introspectado sem migrações ou alterações nas tabelas do Neon.</p>
            </div>
          </aside>
        </section>
      </div>
    </main>
  )
}
