// e2e access to /internal/admin/v1 (softv-admin → Caixa), which replaced the old /backoffice routes.
// Call enableInternalAdmin() before the Nest app is created.
export const IA = '/internal/admin/v1';
const TOKEN = 'e2e-'.padEnd(64, 'x');
export const iaAuth = {
  Authorization: `Bearer ${TOKEN}`,
  'X-Admin-Actor': 'e2e@softv.cloud',
};
export function enableInternalAdmin() {
  process.env.ADMIN_INTERNAL_TOKEN = TOKEN;
}
