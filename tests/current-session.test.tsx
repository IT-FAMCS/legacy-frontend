import test from 'node:test';
import assert from 'node:assert/strict';
import { captureSession, isCurrentSession } from '../src/utils/current-session';
import { useUserStore, type UserInfo } from '../src/stores/user';

test('late profile and preference responses are rejected after logout or account switch', () => {
  const old = useUserStore.getState().user;
  const token = localStorage.getItem('jwt_token');
  try {
    localStorage.setItem('jwt_token', 'session-a');
    useUserStore.getState().setUserInfo({ id: 1 } as UserInfo);
    const pending = captureSession();
    assert.equal(isCurrentSession(pending), true);
    useUserStore.getState().logout();
    assert.equal(isCurrentSession(pending), false);
    localStorage.setItem('jwt_token', 'session-b');
    useUserStore.getState().setUserInfo({ id: 2 } as UserInfo);
    assert.equal(isCurrentSession(pending), false);
    assert.equal(isCurrentSession(captureSession()), true);
  } finally {
    if (token === null) localStorage.removeItem('jwt_token'); else localStorage.setItem('jwt_token', token);
    useUserStore.getState().setUserInfo(old as UserInfo);
  }
});
