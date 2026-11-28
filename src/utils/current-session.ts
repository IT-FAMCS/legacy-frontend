import { useUserStore } from '../stores/user';
export function captureSession() {
  return { userId: useUserStore.getState().user?.id, token: localStorage.getItem('jwt_token') };
}
export function isCurrentSession(session: ReturnType<typeof captureSession> | undefined) {
  return !!session?.token && session.token === localStorage.getItem('jwt_token') && session.userId === useUserStore.getState().user?.id;
}
