import { useCallback, useEffect, useState } from 'react'
import api from '../api/client'

export default function RfidCardsPage() {
  const [cards, setCards] = useState([])
  const [students, setStudents] = useState([])
  const [uid, setUid] = useState('')
  const [studentId, setStudentId] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const [cardsResponse, studentsResponse] = await Promise.all([
        api.get('/rfid/cards'),
        api.get('/students', { params: { active: 'true', page_size: 100 } }),
      ])
      setCards(cardsResponse.data.items)
      setStudents(studentsResponse.data.items)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível carregar os cartões.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function createCard(event) {
    event.preventDefault()
    setError('')
    try {
      await api.post('/rfid/cards', { uid: uid.trim().toUpperCase(), ...(studentId ? { student_id: studentId } : {}) })
      setUid('')
      setStudentId('')
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível cadastrar o cartão.')
    }
  }

  async function changeStatus(card, status) {
    setError('')
    try {
      await api.patch(`/rfid/cards/${card.id}/status`, { status })
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível atualizar o cartão.')
    }
  }

  async function unassign(card) {
    const reason = window.prompt('Informe o motivo para desassociar o cartão:')
    if (!reason?.trim()) return
    setError('')
    try {
      await api.post(`/rfid/cards/${card.id}/unassign`, { reason: reason.trim() })
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível desassociar o cartão.')
    }
  }

  async function assign(card, nextStudentId) {
    if (!nextStudentId) return
    setError('')
    try {
      await api.post(`/rfid/cards/${card.id}/assign`, { student_id: nextStudentId })
      await load()
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Não foi possível associar o cartão.')
    }
  }

  return (
    <div className="space-y-6">
      <header><p className="text-sm font-medium text-brand">Integração RFID</p><h1 className="mt-1 text-2xl font-semibold">Cartões e associações</h1></header>
      <form onSubmit={createCard} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-panel sm:grid-cols-[1fr_1.5fr_auto] sm:items-end">
        <label className="text-sm font-medium">UID do cartão
          <input required minLength="4" maxLength="50" value={uid} onChange={(event) => setUid(event.target.value.toUpperCase())} placeholder="A1B2C3D4" className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm uppercase" />
        </label>
        <label className="text-sm font-medium">Associar ao aluno (opcional)
          <select value={studentId} onChange={(event) => setStudentId(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm">
            <option value="">Sem associação</option>
            {students.map((student) => <option key={student.id} value={student.id}>{student.full_name} — {student.registration_number}</option>)}
          </select>
        </label>
        <button className="rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1c574f]">Cadastrar cartão</button>
      </form>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-panel">
        <table className="w-full min-w-[700px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-muted"><tr><th className="px-5 py-3">UID</th><th className="px-5 py-3">Aluno associado</th><th className="px-5 py-3">Estado</th><th className="px-5 py-3">Ações</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? <tr><td colSpan="4" className="px-5 py-10 text-center text-muted">Carregando cartões…</td></tr>
              : cards.length === 0 ? <tr><td colSpan="4" className="px-5 py-10 text-center text-muted">Nenhum cartão cadastrado.</td></tr>
                : cards.map((card) => {
                  const student = card.rfid_assignments?.students
                  return <tr key={card.id}>
                    <td className="px-5 py-4 font-mono font-medium">{card.uid}</td>
                    <td className="px-5 py-4">{student ? `${student.full_name} · ${student.registration_number}` : (
                      <select aria-label={`Associar cartão ${card.uid}`} defaultValue="" disabled={card.status !== 'ACTIVE'} onChange={(event) => assign(card, event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs">
                        <option value="">Sem associação</option>{students.map((item) => <option key={item.id} value={item.id}>{item.full_name}</option>)}
                      </select>
                    )}</td>
                    <td className="px-5 py-4">{card.status}</td>
                    <td className="px-5 py-4"><div className="flex flex-wrap gap-3">
                      {card.rfid_assignments && <button onClick={() => unassign(card)} className="font-medium text-brand hover:underline">Desassociar</button>}
                      {card.status !== 'ACTIVE' && <button onClick={() => changeStatus(card, 'ACTIVE')} className="font-medium text-emerald-700 hover:underline">Ativar</button>}
                      {card.status === 'ACTIVE' && <button onClick={() => changeStatus(card, 'BLOCKED')} className="font-medium text-rose-700 hover:underline">Bloquear</button>}
                    </div></td>
                  </tr>
                })}
          </tbody>
        </table>
      </div>
      <p className="text-xs leading-5 text-muted">UIDs são normalizados para maiúsculas. Cada aluno e cada cartão podem ter somente uma associação ativa; para trocar, desassocie primeiro.</p>
    </div>
  )
}
