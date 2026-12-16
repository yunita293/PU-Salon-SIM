import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { KeyRound, Copy, Check, ShieldAlert, X } from 'lucide-react';

/**
 * Menampilkan kode pemulihan (untuk opsi "Lupa Password").
 * Kode hanya muncul sekali setelah dibuat — pengguna wajib menyimpannya.
 */
export const RecoveryCodeModal = () => {
  const { pendingRecoveryCode, dismissRecoveryCode, showToast, currentUser } = useApp();
  const [copied, setCopied] = useState(false);

  if (!pendingRecoveryCode) return null;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(pendingRecoveryCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('error', 'Gagal Menyalin', 'Salin kode pemulihan secara manual.');
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-charcoal-900/60 backdrop-blur-sm">
      <div className="bg-white rounded-3xl shadow-2xl border border-ivory-200 w-full max-w-md p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-champagne-100 text-champagne-700 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base text-charcoal-900">Kode Pemulihan Akun</h3>
              <p className="text-[11px] text-charcoal-500">
                {currentUser?.email ? `Untuk akun ${currentUser.email}` : 'Simpan di tempat aman'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismissRecoveryCode}
            className="text-charcoal-400 hover:text-charcoal-700 p-1"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl border border-dashed border-champagne-300 bg-champagne-50/70 px-4 py-5 text-center">
          <div className="text-[10px] uppercase tracking-[0.2em] text-champagne-700 font-bold mb-2">
            Kode Pemulihan
          </div>
          <div className="font-mono text-lg font-bold tracking-[0.18em] text-charcoal-900 break-all">
            {pendingRecoveryCode}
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

        <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-[11px] text-amber-900">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <span>
            Kode ini hanya ditampilkan <b>sekali</b>. Gunakan bersama email akun di menu
            “Lupa password?” pada halaman masuk.
          </span>
        </div>

        <button type="button" onClick={dismissRecoveryCode} className="btn-brand w-full py-2.5 text-sm">
          <Check className="w-4 h-4" /> Saya Sudah Menyimpannya
        </button>
      </div>
    </div>
  );
};
