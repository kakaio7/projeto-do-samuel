import { useCallback, useEffect, useState } from 'react'
import api from '../api/client'

export default function UsersPage() {
  const [users, setUsers] = useState([])
  const [roles, setRoles] = useState([])
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [selectedRoles, setSelectedRoles] = useState([])
  const [temporaryPassword, setTemporaryPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const [usersResponse, rolesResponse] = await Promise.all([api.get('/users'), api.get('/roles')])
      setUsers(usersResponse.data.items)
      setRoles(rolesResponse.data.items)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível carregar os usuários.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function createUser(event) {
    event.preventDefault()
    setError('')
    setTemporaryPassword('')
    try {
      const { data } = await api.post('/users', { full_name: fullName, email, roles: selectedRoles })
      setTemporaryPassword(data.temporaryPassword)
      setFullName('')
      setEmail('')
      setSelectedRoles([])
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível criar o usuário.')
    }
  }

  async function toggleActive(user) {
    setError('')
    try {
      await api.patch(`/users/${user.id}`, { active: !user.active })
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível atualizar o usuário.')
    }
  }

  function toggleRole(role) {
    setSelectedRoles((current) => current.includes(role)
      ? current.filter((value) => value !== role)
      : [...current, role])
  }

  return (
    <div className="space-y-6">
      <header><p className="text-sm font-medium text-brand">Acesso ao sistema</p><h1 className="mt-1 text-2xl font-semibold">Usuários e permissões</h1></header>
      <form onSubmit={createUser} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-panel">
        <h2 className="font-semibold">Criar conta</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">Nome completo<input required maxLength="150" value={fullName} onChange={(event) => setFullName(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
          <label className="text-sm font-medium">E-mail<input required type="email" maxLength="180" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5" /></label>
        </div>
        <fieldset><legend className="text-sm font-medium">Perfis autorizados</legend><div className="mt-2 flex flex-wrap gap-4">
          {roles.map((role) => <label key={role.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedRoles.includes(role.name)} onChange={() => toggleRole(role.name)} />{role.name}</label>)}
        </div></fieldset>
        <button disabled={selectedRoles.length === 0} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Criar usuário</button>
      </form>
      {temporaryPassword && <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="font-semibold">Senha temporária — copie e entregue ao usuário com segurança</p>
        <p className="mt-1">Será exibida somente nesta tela até sair ou atualizar. O usuário precisará trocá-la no primeiro acesso.</p>
        <code className="mt-3 block select-all break-all rounded bg-white px-3 py-2">{temporaryPassword}</code>
      </section>}
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-panel">
        <table className="w-full min-w-[700px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-muted"><tr><th className="px-5 py-3">Usuário</th><th className="px-5 py-3">E-mail</th><th className="px-5 py-3">Perfis</th><th className="px-5 py-3">Estado</th><th className="px-5 py-3">Ação</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? <tr><td colSpan="5" className="px-5 py-10 text-center text-muted">Carregando usuários…</td></tr>
              : users.map((user) => <tr key={user.id}>
                <td className="px-5 py-4 font-medium">{user.full_name}{user.must_change_password && <span className="ml-2 text-xs text-amber-700">Troca de senha pendente</span>}</td>
                <td className="px-5 py-4">{user.email}</td><td className="px-5 py-4">{user.user_roles.map(({ roles: role }) => role.name).join(' · ') || 'Sem perfil'}</td>
                <td className="px-5 py-4">{user.active ? 'Ativo' : 'Inativo'}</td>
                <td className="px-5 py-4"><button onClick={() => toggleActive(user)} className="font-medium text-brand hover:underline">{user.active ? 'Desativar' : 'Ativar'}</button></td>
              </tr>)}
            {!loading && users.length === 0 && <tr><td colSpan="5" className="px-5 py-10 text-center text-muted">Nenhum usuário cadastrado.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs leading-5 text-muted">Senhas são geradas aleatoriamente, armazenadas como hash bcrypt e nunca retornadas em consultas. A conta ADMIN ativa final não pode ser desativada.</p>
    </div>
  )
}
