import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { mapsUrl } from '../../../shared/contacts';
import type { Stop, Trip, TripStatus } from '../../../shared/types';
import { api, errorText } from '../api';
import { useToast } from '../toast';
import { copyText, formatDate, statusNames, today, visitNames } from '../util';
import { NewTripButton, useGo } from './NewTrip';

interface Props {
  initial: Trip;
  onStops: (ids: number[]) => void;
  onPrint: () => void;
  onShow: (trip: Trip) => void;
}

// Токен сервер отдаёт один раз — помним его, пока открыта вкладка.
const knownLinks = new Map<number, string>();

export default function TripView({ initial, onStops, onPrint, onShow }: Props) {
  const [trip, setTrip] = useState(initial);
  const [stale, setStale] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const go = useGo();
  // Ответ опроса, отправленного до смены статуса, не должен откатить экран.
  const generation = useRef(0);

  useEffect(() => {
    onStops(trip.stops.map((s) => s.supplierId));
    return () => onStops([]);
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      const before = generation.current;
      try {
        const fresh = await api.get<Trip>(`/api/trips/${initial.id}`);
        if (!active || before !== generation.current) return;
        setStale('');
        if (fresh.status === 'draft') onShow(fresh);
        else setTrip(fresh);
      } catch (e) {
        if (active) setStale(errorText(e));
      }
    }, 10_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [initial.id]);

  async function setStatus(status: TripStatus) {
    setBusy(true);
    generation.current++;
    try {
      const fresh = await api.post<Trip>(`/api/trips/${trip.id}/status`, { status });
      if (status === 'draft') onShow(fresh);
      else setTrip(fresh);
    } catch (e) {
      toast(errorText(e));
    }
    setBusy(false);
  }

  async function repeat() {
    try {
      go(await api.post<Trip>(`/api/trips/${trip.id}/copy`, { date: today() }));
    } catch (e) {
      toast(errorText(e));
    }
  }

  const count = (visit: Stop['visit']) => trip.stops.filter((s) => s.visit === visit).length;

  return (
    <div className="editor">
      <div className="pane-head">
        <h1>Рейс № {trip.id}</h1>
        <span className={`badge ${trip.status === 'done' ? 'good' : 'info'}`}>{statusNames[trip.status]}</span>
      </div>
      <p>
        {[formatDate(trip.date), trip.title, trip.driver || 'водитель не указан'].filter(Boolean).join(' · ')}
      </p>
      {trip.comment && <p>{trip.comment}</p>}
      <p className="muted">
        Был: {count('visited')} · проблем: {count('problem')} · осталось: {count('pending')}
      </p>
      {stale && <p className="notice bad" role="alert">Отметки не обновляются: {stale}</p>}

      <div className="editor-actions">
        <button type="button" className="primary" onClick={onPrint}>Печать</button>
        {trip.status === 'issued' ? (
          <>
            <button type="button" onClick={() => setStatus('done')} disabled={busy}>Завершить</button>
            <button type="button" onClick={() => setStatus('draft')} disabled={busy}>Вернуть в черновик</button>
          </>
        ) : (
          <button type="button" onClick={() => setStatus('issued')} disabled={busy}>Вернуть в работу</button>
        )}
        <button type="button" onClick={repeat}>Повторить</button>
        <NewTripButton />
      </div>

      <ShareBlock trip={trip} onChange={(shareExpiresAt) => setTrip((t) => ({ ...t, shareExpiresAt }))} />

      <ol className="list stops" aria-label="Точки рейса">
        {trip.stops.map((stop, i) => (
          <li key={stop.id} className={`card stop visit-${stop.visit}`} aria-label={stop.name}>
            <div className="stop-head">
              <span className="number">{i + 1}</span>
              <div className="grow">
                <strong>{stop.name}</strong>
                {stop.address && (
                  <div>
                    <a href={mapsUrl(stop.address)} target="_blank" rel="noreferrer">{stop.address}</a>
                  </div>
                )}
                {stop.contacts && <div className="muted multiline">{stop.contacts}</div>}
                {stop.task && <div><strong>Задание:</strong> {stop.task}</div>}
              </div>
              <span className={`badge ${stop.visit === 'visited' ? 'good' : stop.visit === 'problem' ? 'bad' : ''}`}>
                {visitNames[stop.visit]}
              </span>
            </div>
            {stop.driverComment && <p className="driver-comment">Водитель: {stop.driverComment}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function ShareBlock({ trip, onChange }: { trip: Trip; onChange: (expiresAt: string | null) => void }) {
  const toast = useToast();
  const [url, setUrl] = useState(trip.shareExpiresAt ? knownLinks.get(trip.id) : undefined);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setQr('');
    if (url) void QRCode.toDataURL(url, { margin: 1, width: 360 }).then(setQr);
  }, [url]);

  async function create() {
    try {
      const { token, expiresAt } = await api.post<{ token: string; expiresAt: string }>(`/api/trips/${trip.id}/share`);
      const link = `${location.origin}/d/${token}`;
      knownLinks.set(trip.id, link);
      setUrl(link);
      setCopied(false);
      onChange(expiresAt);
    } catch (e) {
      toast(errorText(e));
    }
  }

  async function revoke() {
    try {
      await api.delete(`/api/trips/${trip.id}/share`);
      knownLinks.delete(trip.id);
      setUrl(undefined);
      onChange(null);
      toast('Ссылка отозвана');
    } catch (e) {
      toast(errorText(e));
    }
  }

  async function copy() {
    try {
      await copyText(url!);
      setCopied(true);
    } catch (e) {
      toast(errorText(e));
    }
  }

  const active = trip.shareExpiresAt !== null;

  return (
    <section className="card share" aria-label="Ссылка водителю">
      <div className="actions">
        <button type="button" onClick={create}>{active ? 'Новая ссылка водителю' : 'Ссылка водителю'}</button>
        {active && <button type="button" className="danger" onClick={revoke}>Отозвать ссылку</button>}
      </div>
      {active && (
        <p className="muted">
          Ссылка действует до {new Date(trip.shareExpiresAt!).toLocaleString('ru')}.
          {!url && ' Показать её повторно нельзя: новая ссылка отключит прежнюю.'}
        </p>
      )}
      {active && url && (
        <>
          <div className="row">
            <input className="grow" readOnly value={url} aria-label="Адрес ссылки водителя" onFocus={(e) => e.target.select()} />
            <button type="button" onClick={copy}>{copied ? 'Скопировано' : 'Копировать'}</button>
          </div>
          {qr && <img className="qr" src={qr} alt="QR-код ссылки водителя" width="180" height="180" />}
        </>
      )}
    </section>
  );
}
