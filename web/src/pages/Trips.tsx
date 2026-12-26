import { useEffect, useReducer } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Trip, TripSummary } from '../../../shared/types';
import { api, errorText } from '../api';
import { dropDraft, flushAll } from '../drafts';
import { deleteLater, isPendingDelete, onPendingChange } from '../pendingDelete';
import { useToast } from '../toast';
import { formatDate, today, useLoad } from '../util';

const groups: { title: string; empty: string; test: (t: TripSummary) => boolean }[] = [
  { title: 'Черновики', empty: 'Черновиков нет', test: (t) => !t.isTemplate && t.status === 'draft' },
  { title: 'Выданные', empty: 'Сейчас никто не в рейсе', test: (t) => !t.isTemplate && t.status === 'issued' },
  { title: 'Завершённые', empty: 'Пока пусто', test: (t) => !t.isTemplate && t.status === 'done' },
  { title: 'Шаблоны', empty: 'Шаблонов нет — сделайте из любого рейса', test: (t) => t.isTemplate },
];

export default function Trips() {
  const toast = useToast();
  const navigate = useNavigate();
  const { data, error, reload } = useLoad(async () => {
    await flushAll().catch(() => {});
    return api.get<TripSummary[]>('/api/trips');
  }, 'trips');
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  useEffect(() => onPendingChange(() => {
    rerender();
    void reload();
  }), [reload]);

  async function create(url: string, body: unknown, done?: string) {
    try {
      await flushAll();
      const trip = await api.post<Trip>(url, body);
      if (done) {
        toast(done);
        await reload();
      } else navigate(`/trips/${trip.id}`);
    } catch (e) {
      toast(errorText(e));
    }
  }

  function remove(trip: TripSummary) {
    dropDraft(trip.id);
    const cancel = deleteLater(`trip:${trip.id}`, () => api.delete(`/api/trips/${trip.id}`), (e) => toast(errorText(e)));
    toast(`${trip.isTemplate ? 'Шаблон' : 'Рейс'} № ${trip.id} удалён`, { undo: cancel });
  }

  const trips = data?.filter((t) => !isPendingDelete(`trip:${t.id}`));

  return (
    <main className="page">
      <div className="page-head">
        <h1>Рейсы</h1>
        <button type="button" className="primary" onClick={() => create('/api/trips', { date: today() })}>
          Новый рейс
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error} <button type="button" onClick={reload}>Повторить загрузку</button>
        </p>
      )}
      {!trips && !error && <p className="muted">Загрузка…</p>}
      {trips &&
        groups.map((group) => {
          const items = trips.filter(group.test);
          return (
            <section key={group.title} aria-label={group.title}>
              <h2>{group.title} <span className="muted">{items.length}</span></h2>
              {!items.length && <p className="muted">{group.empty}</p>}
              <ul className="list">
                {items.map((t) => (
                  <li key={t.id} className="card row trip-row">
                    <div className="grow">
                      <Link to={`/trips/${t.id}`}>
                        {t.isTemplate ? 'Шаблон' : 'Рейс'} № {t.id}
                        {t.title && ` — ${t.title}`}
                      </Link>
                      <div className="muted">
                        {[formatDate(t.date), t.driver || 'водитель не указан', `точек: ${t.stopCount}`].join(' · ')}
                      </div>
                    </div>
                    {!t.isTemplate && t.status !== 'draft' && (
                      <div className="counts">
                        <span className="badge good">был: {t.visitedCount}</span>
                        <span className={t.problemCount ? 'badge bad' : 'badge'}>проблем: {t.problemCount}</span>
                      </div>
                    )}
                    <div className="actions">
                      <button
                        type="button"
                        aria-label={`${t.isTemplate ? 'Новый рейс из шаблона' : 'Повторить рейс'} № ${t.id}`}
                        onClick={() => create(`/api/trips/${t.id}/copy`, { date: today() })}
                      >
                        {t.isTemplate ? 'Новый рейс из шаблона' : 'Повторить'}
                      </button>
                      {!t.isTemplate && (
                        <button
                          type="button"
                          aria-label={`Сделать шаблоном рейс № ${t.id}`}
                          onClick={() => create(`/api/trips/${t.id}/copy`, { date: today(), isTemplate: true }, 'Шаблон создан')}
                        >
                          Сделать шаблоном
                        </button>
                      )}
                      {(t.isTemplate || t.status === 'draft') && (
                        <button type="button" className="danger" aria-label={`Удалить рейс № ${t.id}`} onClick={() => remove(t)}>
                          Удалить
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
    </main>
  );
}
