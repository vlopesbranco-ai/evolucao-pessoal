import { useState } from 'react'
import { useAuth } from '../context/AuthContext'

export default function Login() {
  const { signIn, signUp, resetPassword } = useAuth()
  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setInfo('')
    setBusy(true)
    const action = mode === 'reset' ? resetPassword(email) : mode === 'signin' ? signIn(email, password) : signUp(email, password)
    const { error } = await action
    setBusy(false)
    if (error) {
      setError(error.message)
    } else if (mode === 'reset') {
      setInfo('Enviamos um link para o seu e-mail. Abra o link neste aparelho para criar uma senha nova.')
    } else if (mode === 'signup') {
      setInfo('Conta criada. Verifique seu e-mail para confirmar o login.')
    }
  }

  return (
    <div
      className="h-full flex items-center justify-center bg-slate-50 px-4"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div className="w-full max-w-sm bg-white border border-slate-200 p-8">
        <div className="w-11 h-11 bg-brand-600 text-white flex items-center justify-center text-lg font-semibold mb-4">
          E
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mb-1">Evolução Pessoal</h1>
        <p className="text-sm text-slate-500 mb-6">
          {mode === 'signin' ? 'Entre na sua conta' : mode === 'reset' ? 'Recuperar a senha' : 'Crie sua conta'}
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm text-slate-600 mb-1">E-mail</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
            />
          </div>
          {mode !== 'reset' && (
          <div>
            <label className="block text-sm text-slate-600 mb-1">Senha</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
            />
          </div>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          {info && <p className="text-sm text-emerald-600">{info}</p>}
          <button
            type="submit"
            disabled={busy}
            className="w-full bg-brand-600 text-white py-2 text-sm font-medium hover:bg-brand-700 disabled:opacity-50"
          >
            {busy ? 'Aguarde...' : mode === 'signin' ? 'Entrar' : mode === 'reset' ? 'Enviar link' : 'Criar conta'}
          </button>
        </form>
        <div className="mt-4 flex justify-between gap-4">
          <button
            onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); setInfo('') }}
            className="text-xs text-slate-500 hover:text-slate-700"
          >
            {mode === 'signin' ? 'Não tem conta? Criar uma' : 'Já tem conta? Entrar'}
          </button>
          {mode === 'signin' && (
            <button
              onClick={() => { setMode('reset'); setError(''); setInfo('') }}
              className="text-xs text-slate-500 hover:text-slate-700"
            >
              Esqueci minha senha
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
