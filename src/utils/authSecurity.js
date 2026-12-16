/**
 * Matriks navigasi sisi klien.
 *
 * Catatan keamanan: ini HANYA untuk menyembunyikan menu yang tidak relevan.
 * Otorisasi sesungguhnya (baca/tulis data, PII, keuangan) ditegakkan di server
 * (Cloudflare Worker) berdasarkan token dan role pengguna.
 */

export const ROLE_ALLOWED_TABS = {
  owner: ['dashboard', 'analytics', 'finance', 'payroll', 'booking', 'pricelist', 'pos', 'crm', 'inventory', 'procurement', 'scm', 'users'],
  admin: ['dashboard', 'analytics', 'booking', 'pricelist', 'pos', 'crm', 'inventory', 'procurement', 'scm', 'users'],
  staff: ['dashboard', 'booking', 'pricelist']
};

export const canRoleAccessTab = (role, tabId) => {
  const allowed = ROLE_ALLOWED_TABS[role] || ROLE_ALLOWED_TABS.staff;
  return allowed.includes(tabId);
};
