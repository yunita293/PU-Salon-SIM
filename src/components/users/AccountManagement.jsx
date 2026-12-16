import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Users,
  UserPlus,
  KeyRound,
  ShieldCheck,
  ShieldOff,
  RefreshCw,
  Mail,
  Loader2
} from 'lucide-react';

const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', staff: 'Staf' };
const ROLE_STYLE = {
  owner: 'bg-champagne-100 text-champagne-800 border-champagne-200',
  admin: 'bg-blue-50 text-blue-700 border-blue-200',
  staff: 'bg-emerald-50 text-emerald-700 border-emerald-200'
};

const fieldClass =
  'w-full px-3.5 py-2.5 rounded-xl bg-ivory-50 border border-ivory-300 text-xs text-charcoal-800 placeholder:text-charcoal-300 focus:outline-none focus:ring-4 focus:ring-champagne-200/60 focus:border-champagne-300 transition';

export const AccountManagement = () => {
  const { apiFetch, showToast, currentUser, refreshSession, generateRecoveryCode } = useApp();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', role: 'staff', password: '' });
  const [saving, setSaving] = useState(false);
  const [resetFor, setResetFor] = useState(null);
  const [resetPassword, setResetPassword] = useState('');
  const [editEmailFor, setEditEmailFor] = useState(null);
  const [emailDraft, setEmailDraft] = useState('');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/users', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Gagal memuat daftar akun.');
        return;
      }
      setUsers(data.users || []);
    } catch {
      setError('Tidak dapat menghubungi server.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const update = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const createUser = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showToast('error', 'Gagal Membuat Akun', data?.error || 'Periksa data yang diisi.');
        return;
      }
      showToast('success', 'Akun Dibuat', `${form.email} bisa login sekarang.`);
      setForm({ name: '', email: '', role: 'staff', password: '' });
      setShowCreate(false);
      loadUsers();
    } catch {
      showToast('error', 'Gagal Membuat Akun', 'Tidak dapat menghubungi server.');
    } finally {
      setSaving(false);
    }
  };

  const patchUser = async (id, payload, successMessage) => {
    const res = await apiFetch(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      showToast('error', 'Gagal Memperbarui Akun', data?.error || 'Coba lagi.');
      return;
    }
    if (successMessage) showToast('success', 'Berhasil', successMessage);
    loadUsers();
  };

  const resetUserPassword = async (user) => {
    if (resetPassword.length < 10) {
      showToast('error', 'Password Terlalu Pendek', 'Minimal 10 karakter, huruf dan angka.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(user.id)}/password`, {
        method: 'POST',
        body: JSON.stringify({ password: resetPassword })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showToast('error', 'Gagal Reset Password', data?.error || 'Coba lagi.');
        return;
      }
      showToast('success', 'Password Direset', `Sesi lama ${user.email} otomatis berakhir.`);
      setResetFor(null);
      setResetPassword('');
    } catch {
      showToast('error', 'Gagal Reset Password', 'Tidak dapat menghubungi server.');
    } finally {
      setSaving(false);
    }
  };

  const createRecoveryCode = async (user) => {
    setSaving(true);
    try {
      const res = await generateRecoveryCode(user.id);
      if (!res.success) {
        showToast('error', 'Gagal Membuat Kode', res.message || 'Coba lagi.');
        return;
      }
      showToast('success', 'Kode Pemulihan Dibuat', 'Salin dan simpan kode yang tampil — hanya ditampilkan sekali.');
      loadUsers();
    } catch {
      showToast('error', 'Gagal Membuat Kode', 'Tidak dapat menghubungi server.');
    } finally {
      setSaving(false);
    }
  };

  const updateUserEmail = async (user) => {
    const nextEmail = emailDraft.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      showToast('error', 'Email Tidak Valid', 'Masukkan alamat email yang benar.');
      return;
    }
    if (nextEmail === String(user.email || '').toLowerCase()) {
      setEditEmailFor(null);
      setEmailDraft('');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ email: nextEmail })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showToast('error', 'Gagal Mengubah Email', data?.error || 'Coba lagi.');
        return;
      }
      if (user.id === currentUser?.id) {
        await refreshSession();
      }
      showToast('success', 'Email Diperbarui', `Email login ${user.name} kini ${nextEmail}.`);
      setEditEmailFor(null);
      setEmailDraft('');
      loadUsers();
    } catch {
      showToast('error', 'Gagal Mengubah Email', 'Tidak dapat menghubungi server.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-3xl border border-ivory-300/80 shadow-soft p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-champagne-600" />
            <h3 className="font-serif font-bold text-lg text-charcoal-900">Akun & Akses Sistem</h3>
          </div>
          <p className="text-xs text-charcoal-500 mt-1">
            Akun untuk login. Password disimpan sebagai hash di database, tidak pernah ditampilkan.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={loadUsers}
            className="px-3 py-2 rounded-xl border border-ivory-300 text-[11px] font-semibold text-charcoal-600 hover:bg-ivory-50 inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Muat Ulang
          </button>
          <button onClick={() => setShowCreate((v) => !v)} className="btn-brand text-xs">
            <UserPlus className="w-3.5 h-3.5" />
            <span>{showCreate ? 'Tutup' : 'Tambah Akun'}</span>
          </button>
        </div>
      </div>

      {showCreate && (
        <form onSubmit={createUser} className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-ivory-50 border border-ivory-200">
          <input value={form.name} onChange={update('name')} placeholder="Nama lengkap" className={fieldClass} required />
          <input
            type="email"
            value={form.email}
            onChange={update('email')}
            placeholder="email@salonanda.com"
            className={fieldClass}
            required
          />
          <select value={form.role} onChange={update('role')} className={fieldClass}>
            <option value="staff">Staf</option>
            <option value="admin">Admin</option>
            <option value="owner">Owner</option>
          </select>
          <input
            type="password"
            value={form.password}
            onChange={update('password')}
            placeholder="Password (min. 10, huruf + angka)"
            className={fieldClass}
            minLength={10}
            required
          />
          <div className="sm:col-span-2 flex justify-end">
            <button type="submit" disabled={saving} className="btn-brand text-xs disabled:opacity-60">
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>Simpan Akun</span>
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-[11px] font-medium text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-xs text-charcoal-400 inline-flex items-center gap-2 justify-center w-full">
          <Loader2 className="w-4 h-4 animate-spin" /> Memuat akun…
        </div>
      ) : (
        <div className="space-y-2">
          {users.map((user) => {
            const isSelf = user.id === currentUser?.id;
            return (
              <div
                key={user.id}
                className="flex flex-col lg:flex-row lg:items-center gap-3 p-3.5 rounded-2xl border border-ivory-200 bg-ivory-50/60"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-charcoal-900 truncate">{user.name}</span>
                    <span className={`chip border ${ROLE_STYLE[user.role] || ROLE_STYLE.staff}`}>
                      {ROLE_LABEL[user.role] || user.role}
                    </span>
                    {isSelf && (
                      <span className="chip bg-white text-charcoal-600 border border-ivory-300">Anda</span>
                    )}
                    <span
                      className={`chip border ${
                        user.is_active
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {user.is_active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-charcoal-500">
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="w-3 h-3 text-charcoal-300" /> {user.email}
                    </span>
                    <span>
                      Login terakhir: {user.last_login_at || 'belum pernah'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={user.role}
                    disabled={isSelf}
                    onChange={(e) => patchUser(user.id, { role: e.target.value }, `Role ${user.email} diubah.`)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-ivory-300 text-[11px] font-semibold text-charcoal-700 disabled:opacity-60"
                  >
                    <option value="staff">Staf</option>
                    <option value="admin">Admin</option>
                    <option value="owner">Owner</option>
                  </select>

                  <button
                    onClick={() => {
                      setEditEmailFor(editEmailFor === user.id ? null : user.id);
                      setEmailDraft(user.email || '');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-ivory-300 text-[11px] font-semibold text-charcoal-700 hover:bg-ivory-50 inline-flex items-center gap-1.5"
                  >
                    <Mail className="w-3 h-3" /> Ubah Email
                  </button>

                  <button
                    onClick={() => {
                      setResetFor(resetFor === user.id ? null : user.id);
                      setResetPassword('');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-ivory-300 text-[11px] font-semibold text-charcoal-700 hover:bg-ivory-50 inline-flex items-center gap-1.5"
                  >
                    <KeyRound className="w-3 h-3" /> Reset Password
                  </button>

                  <button
                    onClick={() => createRecoveryCode(user)}
                    disabled={saving}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-ivory-300 text-[11px] font-semibold text-charcoal-700 hover:bg-ivory-50 inline-flex items-center gap-1.5 disabled:opacity-60"
                    title="Buat kode untuk opsi Lupa Password"
                  >
                    <ShieldCheck className="w-3 h-3" /> Kode Pemulihan
                    {user.has_recovery ? (
                      <span className="text-[9px] font-bold text-emerald-600">AKTIF</span>
                    ) : (
                      <span className="text-[9px] font-bold text-charcoal-400">BELUM</span>
                    )}
                  </button>

                  <button
                    disabled={isSelf}
                    onClick={() =>
                      patchUser(
                        user.id,
                        { is_active: !user.is_active },
                        `${user.email} ${user.is_active ? 'dinonaktifkan' : 'diaktifkan'}.`
                      )
                    }
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 ${
                      user.is_active
                        ? 'bg-white border-rose-200 text-rose-700 hover:bg-rose-50'
                        : 'bg-white border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                    }`}
                  >
                    {user.is_active ? <ShieldOff className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3" />}
                    {user.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
                </div>

                {resetFor === user.id && (
                  <div className="w-full lg:w-auto flex flex-col sm:flex-row gap-2 pt-2 lg:pt-0">
                    <input
                      type="password"
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      placeholder="Password baru (min. 10)"
                      className={`${fieldClass} lg:w-64`}
                    />
                    <button
                      onClick={() => resetUserPassword(user)}
                      disabled={saving}
                      className="btn-brand text-[11px] disabled:opacity-60"
                    >
                      Simpan
                    </button>
                  </div>
                )}

                {editEmailFor === user.id && (
                  <div className="w-full lg:w-auto flex flex-col sm:flex-row gap-2 pt-2 lg:pt-0">
                    <input
                      type="email"
                      value={emailDraft}
                      onChange={(e) => setEmailDraft(e.target.value)}
                      placeholder="Email login baru"
                      className={`${fieldClass} lg:w-64`}
                    />
                    <button
                      onClick={() => updateUserEmail(user)}
                      disabled={saving}
                      className="btn-brand text-[11px] disabled:opacity-60"
                    >
                      Simpan Email
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {users.length === 0 && (
            <p className="text-xs text-charcoal-400 py-4 text-center">Belum ada akun.</p>
          )}
        </div>
      )}
    </div>
  );
};
