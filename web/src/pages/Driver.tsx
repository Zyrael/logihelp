import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { findPhones, mapsUrl } from '../../../shared/contacts';
import type { SharedTrip, Visit } from '../../../shared/types';
import { api, ApiError, errorText } from '../api';
import { formatDate, visitNames } from '../util';

type SharedStop = SharedTrip['stops'][number];

export default function Driver() {
  const { token = '' } = useParams();
  const url = `/api/shared/${encodeURIComponent(token)}`;
  const [trip, setTrip] = useState<SharedTrip>();
  const [error, setError] = useState('');
  const [dead, setDead] = useState(false);

  function fail(e: unknown) {
    if (e instanceof ApiError && e.status === 404) setDead(true);
    setError(errorText(e));
  }

  const load = () =>
    api.get<SharedTrip>(url).then((fresh) => {
      setTrip(fresh);
      setError('');
    }, fail);

  useEffect(() => {
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [url]);

  async function mark(stopId: number, visit: Visit, comment = '') {
    try {
      setTrip(await api.patch<SharedTrip>(url, { stopId, visit, comment }));
      setError('');
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        await load();
        setError('Рейс уже завершён логистом — отметки менять нельзя.');
      } else fail(e);
      return false;
    }
  }

  if (dead) {
    return (
      <main className="driver">
        <h1>Ссылка не работает</h1>
        <p role="alert">{error}</p>
      </main>
    );
  }
  if (!trip) {
    return (
      <main className="driver">
        {error ? (
          <>
            <p className="error" role="alert">{error}</p>
            <button type="button" className="primary" onClick={load}>Повторить</button>
          </>
        ) : (
          <p className="muted">Загрузка…</p>
        )}
      </main>
    );
  }

  const done = trip.status !== 'issued';
  const marked = trip.stops.filter((s) => s.visit !== 'pending').length;

  return (
    <main className="driver">
      <header>
        <h1>Маршрутный лист № {trip.id}</h1>
        <p>{[formatDate(trip.date), trip.title, trip.driver].filter(Boolean).join(' · ')}</p>
        {trip.comment && <p className="notice">{trip.comment}</p>}
        <p className="muted">Отмечено: {marked} из {trip.stops.length}</p>
      </header>
      {done && <p className="notice warn" role="status">Рейс завершён — отметки только для просмотра.</p>}
      {error && <p className="notice bad" role="alert">{error}</p>}
      <ol className="list" aria-label="Точки рейса">
        {trip.stops.map((stop, i) => (
          <DriverStop key={stop.id} stop={stop} number={i + 1} done={done} onMark={mark} />
        ))}
      </ol>
    </main>
  );
}

interface StopProps {
  stop: SharedStop;
  number: number;
  done: boolean;
  onMark: (stopId: number, visit: Visit, comment?: string) => Promise<boolean>;
}

function DriverStop({ stop, number, done, onMark }: StopProps) {
  const [comment, setComment] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const phones = findPhones(stop.contacts);

  async function mark(visit: Visit, text = '') {
    setBusy(true);
    if (await onMark(stop.id, visit, text)) setComment(null);
    setBusy(false);
  }

  return (
    <li className={`card driver-stop visit-${stop.visit}`} aria-label={stop.name}>
      <h2><span className="number">{number}</span> {stop.name}</h2>
      {stop.address && <p>{stop.address}</p>}
      {stop.contacts && <p className="muted multiline">{stop.contacts}</p>}
      {stop.task && <p><strong>Задание:</strong> {stop.task}</p>}
      {stop.additionalData && <p className="multiline">Примечание: {stop.additionalData}</p>}

      <div className="big-buttons">
        {phones.map((p) => (
          <a key={p.href} className="button" href={p.href}>
            Позвонить{phones.length > 1 && <small>{p.text}</small>}
          </a>
        ))}
        {stop.address && (
          <a className="button" href={mapsUrl(stop.address)} target="_blank" rel="noreferrer">Маршрут</a>
        )}
      </div>

      {stop.visit !== 'pending' && (
        <p className={`mark ${stop.visit}`} role="status">
          {visitNames[stop.visit]}
          {stop.driverComment && `: ${stop.driverComment}`}
        </p>
      )}

      {!done &&
        (comment !== null ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void mark('problem', comment);
            }}
          >
            <label className="field">
              Что случилось?
              <textarea rows={3} maxLength={500} value={comment} autoFocus onChange={(e) => setComment(e.target.value)} />
            </label>
            <div className="big-buttons">
              <button type="submit" className="bad" disabled={busy}>Сохранить проблему</button>
              <button type="button" onClick={() => setComment(null)}>Отмена</button>
            </div>
          </form>
        ) : (
          <div className="big-buttons">
            {stop.visit === 'pending' ? (
              <>
                <button type="button" className="good" disabled={busy} onClick={() => mark('visited')}>Был</button>
                <button type="button" className="bad" disabled={busy} onClick={() => setComment('')}>Проблема</button>
              </>
            ) : (
              <button type="button" disabled={busy} onClick={() => mark('pending')}>Отменить отметку</button>
            )}
          </div>
        ))}
    </li>
  );
}
