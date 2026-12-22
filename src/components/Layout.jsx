import { NavLink, Outlet } from 'react-router-dom'
import { Sun, ListChecks, Heart, CalendarDays, Bookmark, LogOut } from 'lucide-react'
import { useAuth } from '../context/AuthContext'

const links = [
  { to: '/', label: 'Hoje', end: true, icon: Sun },
  { to: '/habitos', label: 'Hábitos', icon: ListChecks },
  { to: '/casamento', label: 'Casamento', icon: Heart },
  { to: '/calendario', label: 'Agenda', icon: CalendarDays },
  { to: '/conteudo', label: 'Quero ver', icon: Bookmark },
]

export default function Layout() {
  const { signOut, user } = useAuth()

  return (
    <div className="h-full flex flex-col overflow-hidden bg-white">
      <header
        className="shrink-0 bg-white"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-brand-600 text-white flex items-center justify-center text-sm font-bold">
              E
            </span>
            <span className="font-semibold text-slate-900 tracking-tight">Evolução Pessoal</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400 hidden sm:inline">{user?.email}</span>
            <button
              onClick={signOut}
              className="text-slate-500 hover:text-slate-800 active:bg-slate-100 transition-colors p-2 hover:bg-slate-100"
              aria-label="Sair"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* main nao rola mais: cada pagina possui seu proprio (e unico) container
          de scroll, evitando dois scrolls aninhados que causavam o efeito de
          "flutuar" ao rolar listas dentro de sub-paginas como o Casamento. */}
      <main className="flex-1 min-h-0 overflow-hidden max-w-4xl w-full mx-auto px-4">
        <Outlet />
      </main>

      <nav
        className="shrink-0 bg-white border-t border-slate-200"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="max-w-4xl mx-auto grid grid-cols-5 px-1">
          {links.map((l) => {
            const Icon = l.icon
            return (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className="flex items-center justify-center py-1.5"
              >
                {({ isActive }) => (
                  <span
                    className={`w-full flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[13px] transition-colors ${
                      isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-500 active:bg-slate-100'
                    }`}
                  >
                    <Icon size={20} strokeWidth={isActive ? 2.4 : 1.8} />
                    <span className={isActive ? 'font-bold' : 'font-medium'}>{l.label}</span>
                  </span>
                )}
              </NavLink>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
