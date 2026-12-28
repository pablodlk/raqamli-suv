import { useState, type FormEvent } from 'react';
import { Droplets, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from './AuthProvider';

export function LoginScreen() {
  const { signInWithCredentials, signInWithGoogle, authError, clearAuthError } = useAuth();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!login.trim() || !password) return;
    setSubmitting(true);
    clearAuthError();
    try {
      await signInWithCredentials(login, password);
    } catch {
      // Handled by authError
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-[#111827] border border-[#1E293B] rounded-2xl p-6 sm:p-7 space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
            <Droplets className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-50">
            Suv Ta’minoti
          </h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-400">
              Login
            </label>
            <input
              type="text"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              required
              autoComplete="username"
              placeholder="Loginni kiriting"
              className="w-full h-11 px-3.5 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-400">
              Parol
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                placeholder="••••••••"
                className="w-full h-11 pl-3.5 pr-10 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                className="p-2 text-slate-500 hover:text-slate-300 absolute right-1 top-1/2 -translate-y-1/2"
                aria-label="Parolni ko‘rsatish"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300 leading-relaxed">
              {authError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Kirish
          </button>
        </form>

        <div className="relative">
          <div className="border-t border-[#1E293B]" />
          <span className="px-2 bg-[#111827] text-[11px] text-slate-500 absolute left-1/2 -translate-x-1/2 -top-2">
            yoki
          </span>
        </div>

        <button
          type="button"
          onClick={handleGoogle}
          disabled={submitting}
          className="w-full h-10 rounded-lg bg-[#0B1120] hover:bg-[#172033] border border-[#1E293B] text-slate-200 font-medium text-sm transition-colors"
        >
          Google orqali kirish
        </button>
      </div>
    </div>
  );
}
