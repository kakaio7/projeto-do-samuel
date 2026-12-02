import { lazy, Suspense, useState } from 'react'
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import LoginPage from './pages/LoginPage'
import RecordsPage from './pages/RecordsPage'
import AttendancePage from './pages/AttendancePage'
import RfidCardsPage from './pages/RfidCardsPage'
import DevicesPage from './pages/DevicesPage'
import UsersPage from './pages/UsersPage'
import SettingsPage from './pages/SettingsPage'
import AuditPage from './pages/AuditPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import LessonsPage from './pages/LessonsPage'
import TeacherPage from './pages/TeacherPage'
import ReportsPage from './pages/ReportsPage'
const DashboardPage = lazy(() => import('./pages/DashboardPage'))

const officeNavigation = [
  ['/', 'Painel'],
  ['/records/students', 'Alunos'],
  ['/records/teachers', 'Professores'],
  ['/records/classes', 'Turmas'],
  ['/records/subjects', 'Disciplinas'],
  ['/records/school-years', 'Anos letivos'],
  ['/records/enrollments', 'Matrículas'],
  ['/attendance', 'Chamada diária'],
  ['/lessons', 'Aulas e chamadas'],
  ['/reports', 'Relatórios'],
  ['/rfid/cards', 'Cartões RFID'],
  ['/devices', 'Dispositivos'],
  ['/users', 'Usuários'],
  ['/settings', 'Configurações'],
  ['/audit', 'Auditoria'],
]
const staffNavigation = officeNavigation.filter(([href]) => !['/users', '/settings', '/audit'].includes(href))
const teacherNavigation = [['/', 'Minhas aulas']]

export default function App() {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('smartpresence.user') || 'null')
    } catch {
      return null
    }
  })

  function logout() {
    sessionStorage.removeItem('smartpresence.token')
    sessionStorage.removeItem('smartpresence.user')
    setUser(null)
  }

  return (
    <Suspense fallback={<main className="grid min-h-screen place-items-center text-sm text-muted">Carregando painel…</main>}>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage onLogin={setUser} />} />
        <Route path="/" element={user
          ? user.mustChangePassword
            ? <ChangePasswordPage user={user} onComplete={(nextUser) => {
                sessionStorage.setItem('smartpresence.user', JSON.stringify(nextUser))
                setUser(nextUser)
              }} onLogout={logout} />
            : <AppShell user={user} onLogout={logout} />
          : <Navigate to="/login" replace />}>
          <Route index element={user?.roles?.some((role) => ['ADMIN', 'COORDINATOR', 'SECRETARY'].includes(role)) ? <DashboardPage /> : <TeacherPage />} />
          <Route path="records/:resource" element={<RoleGate user={user} allowed={officeRoles}><RecordsPage /></RoleGate>} />
          <Route path="attendance" element={<RoleGate user={user} allowed={officeRoles}><AttendancePage /></RoleGate>} />
          <Route path="lessons" element={<RoleGate user={user} allowed={officeRoles}><LessonsPage /></RoleGate>} />
          <Route path="reports" element={<RoleGate user={user} allowed={officeRoles}><ReportsPage /></RoleGate>} />
          <Route path="rfid/cards" element={<RoleGate user={user} allowed={officeRoles}><RfidCardsPage /></RoleGate>} />
          <Route path="devices" element={<RoleGate user={user} allowed={officeRoles}><DevicesPage /></RoleGate>} />
          <Route path="users" element={<RoleGate user={user} allowed={['ADMIN', 'COORDINATOR']}><UsersPage /></RoleGate>} />
          <Route path="settings" element={<RoleGate user={user} allowed={['ADMIN', 'COORDINATOR']}><SettingsPage /></RoleGate>} />
          <Route path="audit" element={<RoleGate user={user} allowed={['ADMIN', 'COORDINATOR']}><AuditPage /></RoleGate>} />
        </Route>
        <Route path="*" element={<Navigate to={user ? '/' : '/login'} replace />} />
      </Routes>
    </Suspense>
  )
}

function AppShell({ user, onLogout }) {
  const location = useLocation()
  const isAdministrator = user.roles.some((role) => ['ADMIN', 'COORDINATOR'].includes(role))
  const isOfficeUser = user.roles.some((role) => ['ADMIN', 'COORDINATOR', 'SECRETARY'].includes(role))
  const navigation = isAdministrator ? officeNavigation : isOfficeUser ? staffNavigation : teacherNavigation
  return (
    <div className="min-h-screen bg-canvas text-ink lg:flex">
      <aside className="bg-[#173b39] text-white lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col">
        <div className="flex items-center gap-3 px-5 py-5">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 font-bold">S</span>
          <div><p className="text-sm font-bold tracking-wider">SMARTPRESENCE</p><p className="mt-0.5 text-xs text-emerald-50/60">Gestão escolar</p></div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:block lg:flex-1 lg:space-y-1 lg:overflow-y-auto lg:px-3">
          {navigation.map(([href, label]) => {
            const active = href === '/' ? location.pathname === '/' : location.pathname.startsWith(href)
            return <Link key={href} to={href} className={`block shrink-0 rounded-lg px-3 py-2.5 text-sm transition ${active ? 'bg-white/15 font-semibold text-white' : 'text-emerald-50/75 hover:bg-white/10 hover:text-white'}`}>{label}</Link>
          })}
        </nav>
        <div className="hidden border-t border-white/10 p-4 lg:block">
          <p className="truncate text-sm font-medium">{user.fullName}</p>
          <p className="mt-1 truncate text-xs text-emerald-50/60">{user.roles.join(' · ')}</p>
          <button onClick={onLogout} className="mt-4 text-sm text-emerald-50/80 hover:text-white">Sair da conta</button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 sm:p-7 lg:ml-64 lg:p-9">
        <div className="mx-auto max-w-7xl"><Outlet context={{ isOfficeUser, canManageUsers: isAdministrator }} /></div>
      </main>
      <button onClick={onLogout} className="fixed bottom-4 right-4 rounded-full bg-white px-4 py-2 text-xs font-medium text-ink shadow-panel lg:hidden">Sair</button>
    </div>
  )
}

const officeRoles = ['ADMIN', 'COORDINATOR', 'SECRETARY']

function RoleGate({ user, allowed, children }) {
  return user.roles.some((role) => allowed.includes(role)) ? children : <Navigate to="/" replace />
}
