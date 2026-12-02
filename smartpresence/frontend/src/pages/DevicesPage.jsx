import { useCallback, useEffect, useState } from 'react'
import api from '../api/client'

export default function DevicesPage() {
  const [devices, setDevices] = useState([])
  const [name, setName] = useState('')
  const [type, setType] = useState('ESP32')
  const [location, setLocation] = useState('')
  const [credential, setCredential] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/devices')
      setDevices(data.items)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível carregar os dispositivos.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function createDevice(event) {
    event.preventDefault()
    setError('')
    setCredential('')
    try {
      const { data } = await api.post('/devices', { name, device_type: type, location: location || null })
      setCredential(data.credential)
      setName('')
      setLocation('')
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível cadastrar o dispositivo.')
    }
  }

  async function updateStatus(device, status) {
    setError('')
    try {
      await api.patch(`/devices/${device.id}/status`, { status })
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível atualizar o dispositivo.')
    }
  }

  async function copyCredential() {
    try {
      await navigator.clipboard.writeText(credential)
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione e copie a chave exibida.')
    }
  }

  return (
    <div className="space-y-6">
      <header><p className="text-sm font-medium text-brand">Integração RFID</p><h1 className="mt-1 text-2xl font-semibold">Dispositivos</h1></header>
      <form onSubmit={createDevice} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-panel sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
        <label className="text-sm font-medium">Nome<input required maxLength="100" value={name} onChange={(event) => setName(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
        <label className="text-sm font-medium">Tipo<select value={type} onChange={(event) => setType(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5"><option>ESP32</option><option>ARDUINO</option><option>OTHER</option></select></label>
        <label className="text-sm font-medium">Localização<input maxLength="150" value={location} onChange={(event) => setLocation(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
        <button className="rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1c574f]">Cadastrar dispositivo</button>
      </form>
      {credential && <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="font-semibold">Chave de dispositivo — mostrada somente agora</p>
        <p className="mt-1">Guarde-a em local seguro e configure-a no firmware. Ela não poderá ser consultada novamente.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2"><code className="break-all rounded bg-white px-3 py-2">{credential}</code><button onClick={copyCredential} className="rounded border border-amber-300 px-3 py-2 font-medium">Copiar</button><button onClick={() => setCredential('')} className="px-3 py-2">Ocultar</button></div>
      </section>}
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-panel">
        <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-muted"><tr><th className="px-5 py-3">Dispositivo</th><th className="px-5 py-3">Tipo</th><th className="px-5 py-3">Local</th><th className="px-5 py-3">Última comunicação</th><th className="px-5 py-3">Estado</th><th className="px-5 py-3">Ação</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? <tr><td colSpan="6" className="px-5 py-10 text-center text-muted">Carregando dispositivos…</td></tr>
              : devices.map((device) => <tr key={device.id}>
                <td className="px-5 py-4 font-medium">{device.name}</td><td className="px-5 py-4">{device.device_type}</td><td className="px-5 py-4">{device.location || '—'}</td>
                <td className="px-5 py-4">{device.last_seen_at ? new Date(device.last_seen_at).toLocaleString('pt-BR') : 'Nunca conectado'}</td><td className="px-5 py-4">{device.status}</td>
                <td className="px-5 py-4"><button onClick={() => updateStatus(device, device.status === 'ACTIVE' ? 'BLOCKED' : 'ACTIVE')} className="font-medium text-brand hover:underline">{device.status === 'ACTIVE' ? 'Bloquear' : 'Ativar'}</button></td>
              </tr>)}
            {!loading && devices.length === 0 && <tr><td colSpan="6" className="px-5 py-10 text-center text-muted">Nenhum dispositivo cadastrado.</td></tr>}
          </tbody>
        </table></div>
      </div>
      <p className="text-xs leading-5 text-muted">A API autentica cada dispositivo com uma chave própria, nunca somente pelo UID do cartão. Chaves revogadas não podem ser reativadas nesta tela.</p>
    </div>
  )
}
