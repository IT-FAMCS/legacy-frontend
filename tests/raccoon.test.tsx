import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { RaccoonMascot } from '../src/components/RaccoonMascot';
import { useUserStore, type UserInfo } from '../src/stores/user';

test('raccoon chooses its initial phrase randomly on each mount', () => {
  const initialState = useUserStore.getInitialState();
  const previous = { ...initialState };
  const random = Math.random;
  try {
    initialState.isAuthenticated = true;
    initialState.user = { id: 1, raccoon_enabled: true } as UserInfo;
    Math.random = () => 0;
    const first = renderToStaticMarkup(<RaccoonMascot />);
    Math.random = () => 0.99;
    const last = renderToStaticMarkup(<RaccoonMascot />);
    const phrase = (html: string) => html.match(/<p role="status">([^<]+)<\/p>/)?.[1];
    assert.ok(phrase(first));
    assert.ok(phrase(last));
    assert.notEqual(phrase(first), phrase(last));
    Math.random = () => 0;
    assert.equal(phrase(renderToStaticMarkup(<RaccoonMascot />)), phrase(first));
  } finally {
    Math.random = random;
    Object.assign(initialState, previous);
  }
});
