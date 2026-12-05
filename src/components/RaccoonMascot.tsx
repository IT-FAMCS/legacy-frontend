import { captureSession, isCurrentSession } from '../utils/current-session';
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useUserStore } from '../stores/user';
import { setProfilePreferences } from '../api/user';
import './raccoon-mascot.css';

const RACCOON_PHRASES = [
  'Привет! Хорошо выглядишь сегодня! Даже подозрительно хорошо.',
  'Дарова! Видел, тебя не было на парах. Пойду скажу деканату ;) Шучу, я же енот.',
  'Дедлайн сам себя не перенесёт. Хотя попробовать уговорить его можно.',
  'Открыл «Наследие»? Считай, половину работы уже сделал. Осталась вторая половина.',
  'Я тут проверил твои планы… Ладно, не проверял. Но взгляд у меня серьёзный.',
  'У тебя всё получится! А если нет — скажем, что это была репетиция.',
  'Ещё одна выполненная таска — и можно гордо идти за печенькой.',
  'Кофе выпит, вкладки открыты. Когда начнём изображать продуктивность?',
  'Не откладывай на завтра то, что можно торжественно перенести на послезавтра.',
  'Я не отвлекаю. Я провожу внеплановую проверку твоего настроения!',
];

export function RaccoonSettings() {
  const user = useUserStore(s => s.user);
  const setUser = useUserStore(s => s.setUserInfo);
  const client = useQueryClient();
  const save = useMutation({ mutationFn: setProfilePreferences, onMutate: captureSession, onSuccess: (data, _enabled, session) => { if (!isCurrentSession(session)) return; setUser(data); void client.invalidateQueries({ queryKey: ['user'] }); } });
  return <section className="raccoon-settings"><h3>Енот «Наследия»</h3>
    <label><input type="checkbox" checked={user?.raccoon_enabled !== false} disabled={save.isPending || !user?.id} onChange={e => save.mutate(e.target.checked)} /> Показывать говорящего енота</label>
    <p>Енот оживает и иногда шутит. Нажмите на него, чтобы увидеть другую реплику.</p>
    {save.isPending && <p role="status">Сохраняем…</p>}{save.isError && <p role="alert">{save.error.message}</p>}
  </section>;
}

function TalkingRaccoon() {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * RACCOON_PHRASES.length));
  const [shown, setShown] = useState(true);
  const next = () => { setIndex(prev => (prev + 1 + Math.floor(Math.random() * (RACCOON_PHRASES.length - 1))) % RACCOON_PHRASES.length); setShown(true); };
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(false), 10000);
    return () => window.clearTimeout(timer);
  }, [index]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) { setIndex(prev => (prev + 1 + Math.floor(Math.random() * (RACCOON_PHRASES.length - 1))) % RACCOON_PHRASES.length); setShown(true); }
    }, 45000);
    return () => window.clearInterval(timer);
  }, []);
  return <aside className={`raccoon-mascot${shown ? ' raccoon-talking' : ''}`} aria-label="Енот Наследия">
    {shown && <div className="raccoon-bubble"><p role="status">{RACCOON_PHRASES[index]}</p><button type="button" className="raccoon-close" onClick={() => setShown(false)} aria-label="Скрыть реплику енота">×</button></div>}
    <button type="button" className="raccoon-character" onClick={next} aria-label="Ещё одна шутка от енота" title="Нажмите для новой шутки. Отключить енота можно в профиле." />
  </aside>;
}

export function RaccoonMascot() {
  const user = useUserStore(s => s.user);
  const authenticated = useUserStore(s => s.isAuthenticated);
  return authenticated && user?.id && user.raccoon_enabled !== false ? <TalkingRaccoon key={user.id} /> : null;
}
