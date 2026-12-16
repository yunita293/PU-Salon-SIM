import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Sparkles,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  Star,
  MapPin,
  Clock,
  User,
  UserPlus,
  KeyRound,
  ArrowLeft,
  Copy,
  Check
} from 'lucide-react';
import { LOGIN_IMAGE } from '../../data/priceList';

const inputClass =
  'w-full pl-10 pr-4 py-3 rounded-2xl bg-ivory-50 border border-ivory-300 text-sm text-charcoal-800 placeholder:text-charcoal-300 focus:outline-none focus:ring-4 focus:ring-champagne-200/60 focus:border-champagne-300 transition';

const LoginForm = ({ onForgotPassword }) => {
  const { login } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await login({ email, password });
      if (!res.success) setError(res.message);
    } catch {
      setError('Terjadi kesalahan saat masuk. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="mb-7">
        <h2 className="font-display text-2xl font-bold text-charcoal-900">Masuk ke Sistem</h2>
        <p className="text-xs text-charcoal-500 mt-1.5">
          Gunakan akun yang diberikan Owner salon untuk mengakses dashboard.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-500">Email</span>
          <div className="relative mt-1.5">
            <Mail className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@pusalon.co.id"
              autoComplete="username"
              className={inputClass}
              required
            />
          </div>
        </label>

        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-500">Password</span>
          <div className="relative mt-1.5">
            <Lock className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              className={`${inputClass} pr-11`}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-charcoal-400 hover:text-charcoal-700"
              aria-label="Tampilkan password"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </label>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-[11px] font-medium text-rose-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="btn-brand w-full py-3 text-sm disabled:opacity-70 disabled:cursor-not-allowed"
        >
          {loading ? 'Memverifikasi…' : 'Masuk ke Dashboard'}
          {!loading && <ArrowRight className="w-4 h-4" />}
        </button>
      </form>

      <div className="mt-6 flex items-start justify-between gap-3">
        <p className="text-[10px] text-charcoal-400 leading-relaxed">
          Percobaan masuk dibatasi 8 kali per 15 menit untuk keamanan.
        </p>
        <button
          type="button"
          onClick={onForgotPassword}
          className="shrink-0 text-[11px] font-bold text-champagne-700 hover:text-champagne-800 hover:underline underline-offset-2"
        >
          Lupa password?
        </button>
      </div>
    </>
  );
};

const SetupForm = () => {
  const { setupOwner } = useApp();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const update = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (form.password !== form.confirm) {
      setError('Konfirmasi password tidak sama.');
      return;
    }

    setLoading(true);
    try {
      const res = await setupOwner({
        name: form.name,
        email: form.email,
        password: form.password
      });
      if (!res.success) setError(res.message);
    } catch {
      setError('Terjadi kesalahan saat membuat akun.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="mb-6">
        <span className="chip bg-champagne-100 text-champagne-800 border border-champagne-200">
          <UserPlus className="w-3.5 h-3.5" /> Setup Awal
        </span>
        <h2 className="font-display text-2xl font-bold text-charcoal-900 mt-3">Buat Akun Owner</h2>
        <p className="text-xs text-charcoal-500 mt-1.5">
          Belum ada akun di sistem ini. Akun pertama otomatis menjadi <strong>Owner</strong> dan
          bisa menambahkan akun Admin maupun Staf setelah masuk.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-500">Nama Lengkap</span>
          <div className="relative mt-1.5">
            <User className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={form.name}
              onChange={update('name')}
              placeholder="Nama pemilik salon"
              className={inputClass}
              required
            />
          </div>
        </label>

        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-500">Email Owner</span>
          <div className="relative mt-1.5">
            <Mail className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="email"
              value={form.email}
              onChange={update('email')}
              placeholder="owner@salonanda.com"
              autoComplete="username"
              className={inputClass}
              required
            />
          </div>
        </label>

        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-500">Password</span>
          <div className="relative mt-1.5">
            <Lock className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type={showPassword ? 'text' : 'password'}
              value={form.password}
              onChange={update('password')}
              placeholder="Minimal 10 karakter, huruf + angka"
              autoComplete="new-password"
              className={`${inputClass} pr-11`}
              minLength={10}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-charcoal-400 hover:text-charcoal-700"
              aria-label="Tampilkan password"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </label>

        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-500">Ulangi Password</span>
          <div className="relative mt-1.5">
            <Lock className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type={showPassword ? 'text' : 'password'}
              value={form.confirm}
              onChange={update('confirm')}
              placeholder="Ulangi password"
              autoComplete="new-password"
              className={inputClass}
              required
            />
          </div>
        </label>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-[11px] font-medium text-rose-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="btn-brand w-full py-3 text-sm disabled:opacity-70 disabled:cursor-not-allowed"
        >
          {loading ? 'Membuat akun…' : 'Buat Akun Owner'}
          {!loading && <ArrowRight className="w-4 h-4" />}
        </button>
      </form>

      <p className="text-[10px] text-charcoal-400 mt-5 leading-relaxed">
        Password disimpan sebagai hash PBKDF2-SHA256 di database Cloudflare D1, bukan teks biasa.
      </p>
    </>
  );
};

const ForgotPasswordForm = ({ onBack }) => {
  const { recoverAccount, showToast } = useApp();
  const [form, setForm] = useState({ email: '', recoveryCode: '', password: '', confirm: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [newCode, setNewCode] = useState(null);
  const [copied, setCopied] = useState(false);

  const update = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(newCode || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('error', 'Gagal Menyalin', 'Salin kode pemulihan secara manual.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (form.password !== form.confirm) {
      setError('Konfirmasi password tidak sama.');
      return;
    }

    setLoading(true);
    try {
      const res = await recoverAccount({
        email: form.email,
        recoveryCode: form.recoveryCode,
        newPassword: form.password
      });
      if (!res.success) {
        setError(res.message);
        return;
      }
      setNewCode(res.recoveryCode || '');
      showToast('success', 'Password Dipulihkan', 'Silakan masuk dengan password baru Anda.');
    } catch {
      setError('Terjadi kesalahan. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  };

  if (newCode !== null) {
    return (
      <>
        <div className="mb-6">
          <span className="chip bg-emerald-50 text-emerald-700 border border-emerald-200">
            <Check className="w-3.5 h-3.5" /> Password Dipulihkan
          </span>
          <h2 className="font-display text-2xl font-bold text-charcoal-900 mt-3">Simpan Kode Pemulihan Baru</h2>
          <p className="text-xs text-charcoal-500 mt-1.5">
            Kode pemulihan lama sudah tidak berlaku. Simpan kode berikut di tempat aman — kode ini
            hanya ditampilkan sekali.
          </p>
        </div>

        <div className="rounded-2xl border border-dashed border-champagne-300 bg-champagne-50/70 px-4 py-5 text-center">
          <div className="text-[10px] uppercase tracking-[0.2em] text-champagne-700 font-bold mb-2">
            Kode Pemulihan
          </div>
          <div className="font-mono text-lg sm:text-xl font-bold tracking-[0.18em] text-charcoal-900 break-all">
            {newCode || '—'}
          </div>
          <button
            type="button"
            onClick={copyCode}
            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-champagne-200 text-[11px] font-bold text-charcoal-700 hover:bg-champagne-50"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Tersalin' : 'Salin Kode'}
          </button>
        </div>

        <p className="text-[10px] text-charcoal-400 mt-4 leading-relaxed">
          Tanpa kode ini, pemulihan hanya bisa dilakukan Owner/Admin lain lewat menu Manajemen Tim.
        </p>

        <button type="button" onClick={onBack} className="btn-brand w-full py-3 text-sm mt-5">
          Masuk dengan Password Baru
          <ArrowRight className="w-4 h-4" />
        </button>
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-charcoal-500 hover:text-charcoal-800 mb-4"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Kembali ke halaman masuk
      </button>

      <div className="mb-5">
        <span className="chip bg-champagne-100 text-champagne-800 border border-champagne-200">
          <KeyRound className="w-3.5 h-3.5" /> Lupa Password
        </span>
        <h2 className="font-display text-2xl font-bold text-charcoal-900 mt-3">Pulihkan Akses Akun</h2>
        <p className="text-xs text-charcoal-500 mt-1.5">
          Masukkan email akun, kode pemulihan yang Anda simpan, lalu tentukan password baru.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-500">Email Akun</span>
          <div className="relative mt-1.5">
            <Mail className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="email"
              value={form.email}
              onChange={update('email')}
              placeholder="nama@pusalon.co.id"
              autoComplete="username"
              className={inputClass}
              required
            />
          </div>
        </label>

        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-500">Kode Pemulihan</span>
          <div className="relative mt-1.5">
            <KeyRound className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={form.recoveryCode}
              onChange={update('recoveryCode')}
              placeholder="XXXX-XXXX-XXXX-XXXX"
              autoComplete="one-time-code"
              className={`${inputClass} font-mono tracking-wider uppercase`}
              required
            />
          </div>
        </label>

        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-500">Password Baru</span>
          <div className="relative mt-1.5">
            <Lock className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type={showPassword ? 'text' : 'password'}
              value={form.password}
              onChange={update('password')}
              placeholder="Minimal 10 karakter, huruf + angka"
              autoComplete="new-password"
              className={`${inputClass} pr-11`}
              minLength={10}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-charcoal-400 hover:text-charcoal-700"
              aria-label="Tampilkan password"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </label>

        <label className="block">
          <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal-500">Ulangi Password Baru</span>
          <div className="relative mt-1.5">
            <Lock className="w-4 h-4 text-charcoal-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type={showPassword ? 'text' : 'password'}
              value={form.confirm}
              onChange={update('confirm')}
              placeholder="Ulangi password baru"
              autoComplete="new-password"
              className={inputClass}
              required
            />
          </div>
        </label>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-[11px] font-medium text-rose-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="btn-brand w-full py-3 text-sm disabled:opacity-70 disabled:cursor-not-allowed"
        >
          {loading ? 'Memulihkan…' : 'Pulihkan & Pasang Password'}
          {!loading && <ArrowRight className="w-4 h-4" />}
        </button>
      </form>

      <p className="text-[10px] text-charcoal-400 mt-5 leading-relaxed">
        Tidak punya kode pemulihan? Minta Owner atau Admin mereset password Anda dari menu
        Manajemen Tim, atau minta bantuan operator sistem.
      </p>
    </>
  );
};

export const AuthModule = () => {
  const { authStatus, salonProfile } = useApp();
  const [view, setView] = useState('login');

  return (
    <div className="min-h-screen w-full grid lg:grid-cols-[1.05fr_.95fr] bg-ivory-100">
      {/* Left — visual */}
      <div className="relative hidden lg:block overflow-hidden">
        <img src={LOGIN_IMAGE} alt="PU Salon" className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-tr from-charcoal-950/80 via-charcoal-900/65 to-charcoal-950/50" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(236,76,135,.42),transparent_45%),radial-gradient(circle_at_80%_70%,rgba(38,190,130,.34),transparent_45%)]" />

        <div className="relative z-10 h-full flex flex-col justify-between p-12 text-white [text-shadow:0_3px_16px_rgba(0,0,0,0.9)]">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-charcoal-950 ring-1 ring-white/25 shadow-lg p-0.5 overflow-hidden">
              <img src="/logo.png" alt="PU Salon & Barbershop" className="w-full h-full object-contain rounded-xl" />
            </div>
            <div>
              <div className="font-display text-xl font-bold tracking-tight">PU SALON</div>
              <div className="text-[11px] uppercase tracking-[0.22em] text-pink-200">& Barbershop</div>
            </div>
          </div>

          <div className="max-w-md space-y-5">
            <span className="chip bg-charcoal-950/65 text-white border border-white/35 backdrop-blur">
              <Sparkles className="w-3.5 h-3.5" /> PU SALON MANAGEMENT SYSTEM
            </span>
            <h1 className="font-display text-4xl font-extrabold leading-tight">
              Satu Salon,{' '}
              <span className="bg-gradient-to-r from-pink-200 via-pink-100 to-emerald-200 bg-clip-text text-transparent">
                Semua Lebih Teratur.
              </span>
            </h1>
            <p className="text-sm text-white/90 leading-relaxed">
              Semua kebutuhan operasional — janji temu, pelanggan, layanan, kasir, stok, hingga laporan —
              dalam satu sistem yang mudah digunakan.
            </p>

            <div className="grid grid-cols-3 gap-3 pt-2">
              {[
                { icon: Star, top: '4.9', bottom: 'Rating pelanggan' },
                { icon: ShieldCheck, top: '100%', bottom: 'Data tersimpan' },
                { icon: Clock, top: '11—21', bottom: 'Jam operasional' },
              ].map((s, i) => (
                <div key={i} className="rounded-2xl bg-charcoal-950/60 border border-white/30 backdrop-blur px-3 py-2.5 shadow-lg">
                  <s.icon className="w-4 h-4 text-pink-200 mb-1.5" />
                  <div className="text-base font-bold leading-none">{s.top}</div>
                  <div className="text-[10px] text-white/85 mt-1">{s.bottom}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-white/85">
            <MapPin className="w-3.5 h-3.5" />
            {salonProfile?.address || 'Jl. Maera Sari No.11, Banjarsari, Kec. Tembalang, Kota Semarang, Jawa Tengah 50275'}
          </div>
        </div>
      </div>

      {/* Right — form */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md animate-fadeUp">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="w-11 h-11 rounded-2xl bg-charcoal-950 ring-1 ring-charcoal-800 shadow-sm p-0.5 overflow-hidden">
              <img src="/logo.png" alt="PU Salon & Barbershop" className="w-full h-full object-contain rounded-xl" />
            </div>
            <div>
              <div className="font-display font-bold text-lg text-charcoal-900">PU SALON</div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-champagne-600">& Barbershop</div>
            </div>
          </div>

          <div className="surface p-7 sm:p-9">
            {authStatus?.loading ? (
              <div className="py-10 text-center text-xs text-charcoal-500">Memeriksa status sistem…</div>
            ) : authStatus?.setupRequired ? (
              <SetupForm />
            ) : view === 'forgot' ? (
              <ForgotPasswordForm onBack={() => setView('login')} />
            ) : (
              <LoginForm onForgotPassword={() => setView('forgot')} />
            )}
          </div>

          <p className="text-center text-[10px] text-charcoal-400 mt-5">
            PU Salon & Barbershop ERP · © {new Date().getFullYear()}
          </p>
        </div>
      </div>
    </div>
  );
};
