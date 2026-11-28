import { apiFetch } from '../utils/api-fetch';
import { readErrorResponse } from '../utils/api-error';
export async function downloadTaskReport(cardId: number, departmentId: number, eventId?: number) {
  const token = localStorage.getItem('jwt_token');
  const response = await apiFetch(`${import.meta.env.VITE_API_BASE_URL || ''}/api/cards/${cardId}/task-report?department_id=${departmentId}${eventId === undefined ? '' : '&event_card_id=' + eventId}`, { credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new Error((await readErrorResponse(response)) || `Ошибка ${response.status}`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = `Отчёт-${cardId}.docx`; document.body.append(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
