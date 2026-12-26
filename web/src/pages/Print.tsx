import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { mapsUrl } from '../../../shared/contacts';
import type { Stop, Trip } from '../../../shared/types';
import { api, errorText } from '../api';
import { dropDraft, flushDraft } from '../drafts';
import { useToast } from '../toast';
import { copyText, formatDate, isPrintShortcut, today, useKeyDown, useLoad } from '../util';

const views = { full: 'Полный', compact: 'Компактный', text: 'Текст' };
type View = keyof typeof views;

/** QR-коды карт для всех адресов; null, пока не готовы. */
function useQrCodes(trip: Trip | undefined) {
  const addresses = [...new Set(trip?.stops.flatMap((s) => (s.address ? [s.address] : [])))];
  const key = JSON.stringify(addresses);
  const [codes, setCodes] = useState<{ key: string; map: Map<string, string> }>();

  useEffect(() => {
    let stale = false;
    void Promise.all(
      addresses.map(async (address) => {
        // Очень длинный адрес может не поместиться в код — тогда печатаем без него.
        const url = await QRCode.toDataURL(mapsUrl(address), { margin: 0, width: 240 }).catch(() => '');
        return [address, url] as const;
      }),
    ).then((entries) => !stale && setCodes({ key, map: new Map(entries) }));
    return () => {
      stale = true;
    };
  }, [key]);

  return codes?.key === key ? codes.map : null;
}

export default function Print() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const toast = useToast();
  const [view, setView] = useState<View>('full');
  const [issued, setIssued] = useState<Trip>();
  const [printRequested, setPrintRequested] = useState(false);
  const [busy, setBusy] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const loaded = useLoad(async () => {
    await flushDraft(id);
    return api.get<Trip>(`/api/trips/${id}`);
  }, id);
  const trip = issued?.id === id ? issued : loaded.data;
  const qr = useQrCodes(trip);

  useEffect(() => {
    if (!trip) return;
    const previous = document.title;
    // Название документа попадает в имя PDF-файла.
    document.title = `Маршрутный лист ${trip.id} от ${formatDate(trip.date)}`;
    return () => {
      document.title = previous;
    };
  }, [trip]);

  // Печатаем только после того, как выданные данные отрисованы и картинки декодированы.
  useEffect(() => {
    if (!printRequested || !qr) return;
    let stale = false;
    void (async () => {
      await document.fonts.ready;
      await Promise.all([...(sheet.current?.querySelectorAll('img') ?? [])].map((i) => i.decode().catch(() => {})));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      if (stale) return;
      setPrintRequested(false);
      setBusy(false);
      window.print();
    })();
    return () => {
      stale = true;
    };
  }, [printRequested, qr]);

  const printable = !!trip && !trip.isTemplate && trip.stops.length > 0;

  async function print() {
    if (!printable || busy) return;
    setBusy(true);
    if (trip.status === 'draft') {
      try {
        await flushDraft(id);
        const fresh = await api.post<Trip>(`/api/trips/${id}/status`, { status: 'issued' });
        dropDraft(id);
        setIssued(fresh);
      } catch (e) {
        setBusy(false);
        return toast(errorText(e));
      }
    }
    setPrintRequested(true);
  }

  useKeyDown((e) => {
    if (!isPrintShortcut(e)) return;
    e.preventDefault();
    void print();
  });

  async function fromTemplate() {
    try {
      const copy = await api.post<Trip>(`/api/trips/${id}/copy`, { date: today() });
      navigate(`/trips/${copy.id}`);
    } catch (e) {
      toast(errorText(e));
    }
  }

  if (loaded.error) {
    return (
      <main className="page">
        <p className="error" role="alert">{loaded.error}</p>
        <button type="button" onClick={loaded.reload}>Повторить загрузку</button>
      </main>
    );
  }
  if (!trip) return <p className="center muted">Загрузка…</p>;

  return (
    <main className="print-page">
      <div className="print-toolbar no-print">
        <Link to={`/trips/${trip.id}`}>← К рейсу</Link>
        <div className="segmented" role="group" aria-label="Вид листа">
          {(Object.keys(views) as View[]).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
              {views[v]}
            </button>
          ))}
        </div>
        {trip.isTemplate ? (
          <button type="button" className="primary" onClick={fromTemplate}>Новый рейс из шаблона</button>
        ) : (
          <button type="button" className="primary" onClick={print} disabled={!printable || busy || !qr}>
            {trip.status === 'draft' ? 'Выдать и напечатать' : 'Напечатать'}
          </button>
        )}
      </div>
      {trip.isTemplate && <p className="notice warn no-print">Шаблон нельзя напечатать — создайте из него рейс.</p>}
      {!trip.stops.length && <p className="notice warn no-print">В рейсе нет точек.</p>}
      {!trip.isTemplate && trip.status === 'draft' && (
        <p className="muted no-print hint">При печати рейс будет выдан, а данные поставщиков зафиксированы.</p>
      )}

      <div ref={sheet} className={`sheet sheet-${view} ${trip.isTemplate ? 'no-print' : ''}`}>
        {view === 'full' && <FullSheet trip={trip} qr={qr} />}
        {view === 'compact' && <CompactSheet trip={trip} />}
        {view === 'text' && <TextSheet trip={trip} />}
      </div>
    </main>
  );
}

function SheetHeader({ trip }: { trip: Trip }) {
  return (
    <header className="sheet-header">
      <h1>
        Маршрутный лист № {trip.id}
        {trip.status === 'draft' && ' (черновик)'}
      </h1>
      <div>
        <span>Дата: <b>{formatDate(trip.date)}</b></span>
        {trip.driver && <span>Водитель: <b>{trip.driver}</b></span>}
        <span>Точек: <b>{trip.stops.length}</b></span>
        {trip.title && <span>{trip.title}</span>}
      </div>
    </header>
  );
}

function Signature() {
  return (
    <footer className="signature">
      <h2>Отметки водителя</h2>
      <div className="line" />
      <div className="line" />
      <div className="line" />
      <p>Подпись водителя <span className="sign" /></p>
    </footer>
  );
}

function FullSheet({ trip, qr }: { trip: Trip; qr: Map<string, string> | null }) {
  return (
    <>
      <table>
        <thead>
          <tr>
            <td><SheetHeader trip={trip} /></td>
          </tr>
        </thead>
        <tbody>
          {trip.comment && (
            <tr>
              <td className="trip-comment">{trip.comment}</td>
            </tr>
          )}
          {trip.stops.map((stop, i) => (
            <tr key={stop.id} className="sheet-stop">
              <td>
                <div className="stop-block">
                  <span className="checkbox" aria-hidden="true" />
                  <div className="stop-info">
                    <h2><span className="big-number">{i + 1}</span> {stop.name}</h2>
                    {stop.address && <p>{stop.address}</p>}
                    {stop.contacts && <p className="multiline">{stop.contacts}</p>}
                    {stop.task && <p><b>Задание: {stop.task}</b></p>}
                    {stop.additionalData && <p className="multiline">Примечание: {stop.additionalData}</p>}
                  </div>
                  {stop.address && qr?.get(stop.address) && (
                    <a href={mapsUrl(stop.address)} target="_blank" rel="noreferrer">
                      <img src={qr.get(stop.address)} alt={`QR-код карты: ${stop.name}`} />
                    </a>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Signature />
    </>
  );
}

function CompactSheet({ trip }: { trip: Trip }) {
  return (
    <>
      <table className="compact">
        <thead>
          <tr>
            <td colSpan={5}><SheetHeader trip={trip} /></td>
          </tr>
          <tr>
            <th aria-label="Отметка" />
            <th>№</th>
            <th>Поставщик, адрес</th>
            <th>Контакты</th>
            <th>Задание и примечание</th>
          </tr>
        </thead>
        <tbody>
          {trip.stops.map((stop, i) => (
            <tr key={stop.id} className="sheet-stop">
              <td><span className="checkbox" aria-hidden="true" /></td>
              <td>{i + 1}</td>
              <td><b>{stop.name}</b>{stop.address && <div>{stop.address}</div>}</td>
              <td className="multiline">{stop.contacts}</td>
              <td>
                {stop.task && <b>{stop.task}</b>}
                {stop.additionalData && <div className="multiline">{stop.additionalData}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {trip.comment && <p className="trip-comment">{trip.comment}</p>}
      <Signature />
    </>
  );
}

const stopText = (stop: Stop, i: number) =>
  [
    `${i + 1}. ${stop.name}`,
    stop.address,
    stop.contacts,
    stop.task && `Задание: ${stop.task}`,
    stop.additionalData && `Примечание: ${stop.additionalData}`,
    stop.address && mapsUrl(stop.address),
  ]
    .filter(Boolean)
    .join('\n');

function TextSheet({ trip }: { trip: Trip }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const text = [
    [
      `Маршрутный лист № ${trip.id} на ${formatDate(trip.date)}`,
      trip.title,
      trip.driver && `Водитель: ${trip.driver}`,
      `Точек: ${trip.stops.length}`,
      trip.comment,
    ]
      .filter(Boolean)
      .join('\n'),
    ...trip.stops.map(stopText),
  ].join('\n\n');

  async function copy() {
    try {
      await copyText(text);
      setCopied(true);
    } catch (e) {
      toast(errorText(e));
    }
  }

  return (
    <>
      <button type="button" className="no-print" onClick={copy}>{copied ? 'Скопировано' : 'Копировать текст'}</button>
      <pre aria-label="Маршрутный лист текстом">{text}</pre>
    </>
  );
}
