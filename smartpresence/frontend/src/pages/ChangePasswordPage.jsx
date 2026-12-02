import { useState } from 'react'
import api from '../api/client'

export default function ChangePasswordPage({ user, onComplete, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (newPassword !== confirmation) {
      setError('As senhas novas não coincidem.')
      return
    }
    setSaving(true)
    try {
      await api.post('/account/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      })
      onComplete({ ...user, mustChangePassword: false })
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível trocar a senha.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-canvas px-5 py-10 text-ink">
      <form onSubmit={submit} className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-7 shadow-panel">
        <div><p className="text-sm font-semibold text-brand">Primeiro acesso</p><h1 className="mt-1 text-2xl font-semibold">Troque sua senha</h1><p className="mt-2 text-sm leading-6 text-muted">Por segurança, defina uma senha pessoal com pelo menos 12 caracteres.</p></div>
        <label className="block text-sm font-medium">Senha temporária<input required type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
        <label className="block text-sm font-medium">Nova senha<input required minLength="12" maxLength="128" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
        <label className="block text-sm font-medium">Confirmar nova senha<input required minLength="12" maxLength="128" type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
        {error && <p role="alert" className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        <button disabled={saving} className="w-full rounded-lg bg-brand px-4 py-2.5 font-semibold text-white disabled:opacity-60">{saving ? 'Salvando…' : 'Atualizar senha'}</button>
        <button type="button" onClick={onLogout} className="w-full text-sm text-muted hover:text-ink">Sair</button>
      </form>
    </main>
  )
}
