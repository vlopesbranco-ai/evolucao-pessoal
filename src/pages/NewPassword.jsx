import { useState } from 'react'
import { useAuth } from '../context/AuthContext'

// Aparece quando a pessoa abre o link de "esqueci minha senha" do e-mail
export default function NewPassword() {
  const { updatePassword } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (password !== confirm) return setError('As senhas não são iguais.')
    setBusy(true)
    const { error } = await updatePassword(password)
    setBusy(false)
    if (error) setError(error.message)
    else window.history.replaceState(null, '', '/')
  }

  const input = 'w-full border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500'
  return (
    <div className="h-full flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm bg-white border border-slate-200 p-8">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mb-1">Nova senha</h1>
        <p className="text-sm text-slate-500 mb-6">Escolha uma senha nova para o Evolução Pessoal.</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm text-slate-600 mb-1">Nova senha</label>
            <input type="password" required minLength={6} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
          </div>
          <div>
            <label className="block text-sm text-slate-600 mb-1">Repita a senha</label>
            <input type="password" required minLength={6} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={input} />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={busy} className="w-full bg-brand-600 text-white py-2 text-sm font-medium hover:bg-brand-700 disabled:opacity-50">
            {busy ? 'Salvando...' : 'Salvar senha'}
          </button>
        </form>
      </div>
    </div>
  )
}
