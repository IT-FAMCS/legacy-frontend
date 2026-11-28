import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { getDepartments } from '../../api/user';
import { downloadTaskReport } from '../../api/task-reports';
import type { TaskOptions } from '../../api/tasks';
import type { CardContext } from './TaskEditor';
import { TaskDialog } from './TaskDialog';

export function TaskReport({ context, options, onClose }: { context: CardContext; options: TaskOptions; onClose: () => void }) {
  const departments = useQuery({ queryKey: ['departments'], queryFn: ({ signal }) => getDepartments({ signal }) });
  const [department, setDepartment] = useState('');
  const [event, setEvent] = useState('');
  const match = departments.data?.find((d: { id: number; name: string }) => d.name.trim().toLocaleLowerCase('ru') === context.title.trim().toLocaleLowerCase('ru'));
  const selected = department || (match ? String(match.id) : '');
  const download = useMutation({ mutationFn: () => downloadTaskReport(context.id, Number(selected), event ? Number(event) : undefined) });
  return <TaskDialog title="Сгенерировать отчёт" onClose={() => { if (!download.isPending) onClose(); }}>
    <p>Отчёт по таскам карточки «{context.title}». Выберите отдел, чтобы включить всех его сотрудников, и мероприятие. Архивные таски тоже попадут в документ.</p>
    <div className="task-form-columns">
      <label>Отдел<select value={selected} onChange={e => setDepartment(e.target.value)} disabled={download.isPending}><option value="">Выберите отдел</option>{departments.data?.map((d: { id: number; name: string }) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label>Мероприятие<select value={event} onChange={e => setEvent(e.target.value)} disabled={download.isPending}><option value="">Общие таски отдела</option>{options.events.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
    </div>
    {selected && <p className="task-hint">В документе: сотрудники отдела «{departments.data?.find((d: { id: number }) => d.id === Number(selected))?.name}» и их таски из карточки «{context.title}» по {event ? `мероприятию «${options.events.find(e => e.id === Number(event))?.title}»` : 'общим делам отдела'}. Оба названия будут указаны в отчёте.</p>}
    {departments.isPending && <p role="status">Загружаем отделы…</p>}
    {departments.isError && <p role="alert">{departments.error.message} <button className="task-link" onClick={() => void departments.refetch()}>Повторить</button></p>}
    {download.isError && <p role="alert">{download.error.message}</p>}
    {download.isSuccess && <p role="status">Отчёт DOCX скачан.</p>}
    <div className="task-form-footer"><button className="task-button" disabled={download.isPending} onClick={onClose}>Закрыть</button><button className="task-button task-primary" disabled={!selected || departments.isPending || departments.isError || download.isPending} onClick={() => download.mutate()}>{download.isPending ? 'Генерируем…' : 'Скачать DOCX'}</button></div>
  </TaskDialog>;
}
