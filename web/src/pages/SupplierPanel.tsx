import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { findPhones, hostOf, isHttpUrl, mapsUrl } from '../../../shared/contacts';
import { parseSupplier } from '../../../shared/paste';
import type { Supplier, SupplierDetails, SupplierFields } from '../../../shared/types';
import { api, errorText } from '../api';
import { type DraftStop } from '../drafts';
import { useToast } from '../toast';
import { formatDate, useDebounced, useLoad, visitNames } from '../util';

export type PanelTarget = { mode: 'view' | 'edit'; id: number } | { mode: 'create'; name: string };

interface Props {
  target: PanelTarget;
  addedIds: number[];
  onTarget: (target: PanelTarget) => void;
  onClose: () => void;
  onChanged: (change: { id: number; patch: Partial<DraftStop> }) => void;
  onRefresh: () => void;
  onAdd?: (supplier: Supplier) => void;
}

export default function SupplierPanel(props: Props) {
  const { target, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);

  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);

  const heading =
    target.mode === 'create' ? 'Новый поставщик' : target.mode === 'edit' ? 'Изменить поставщика' : 'Поставщик';

  return (
    <dialog
      ref={dialog}
      className="panel"
      aria-label={heading}
      // Набранное не должно пропадать от случайного Escape.
      onCancel={(e) => {
        e.preventDefault();
        if (!dirty.current) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !dirty.current) onClose();
      }}
    >
      <div className="panel-body">
        <div className="pane-head">
          <h2>{heading}</h2>
          <button type="button" className="ghost" aria-label="Закрыть панель" onClick={onClose}>×</button>
        </div>
        {target.mode === 'create' ? (
          <SupplierForm {...props} dirtyRef={dirty} initial={{ name: target.name }} />
        ) : (
          <Existing key={target.id} {...props} id={target.id} dirtyRef={dirty} />
        )}
      </div>
    </dialog>
  );
}

function Existing(props: Props & { id: number; dirtyRef: { current: boolean } }) {
  const { id, target, onTarget, onClose, onChanged, onRefresh, onAdd, addedIds } = props;
  const toast = useToast();
  const { data, error, reload } = useLoad(() => api.get<SupplierDetails>(`/api/suppliers/${id}`), id);
  // После сохранения перечитываем карточку, не сбрасывая показанное: иначе форма пересоздастся под руками.
  useEffect(() => {
    if (target.mode === 'view') void reload();
  }, [target.mode, reload]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!data) return <p className="muted">Загрузка…</p>;
  if (target.mode === 'edit') return <SupplierForm {...props} initial={data} id={data.id} />;

  async function remove() {
    try {
      await api.delete(`/api/suppliers/${id}`);
    } catch (e) {
      return toast(errorText(e));
    }
    onChanged({ id, patch: { supplierDeleted: true } });
    onClose();
    toast(`«${data!.name}» удалён`, {
      undo: () =>
        void api.post(`/api/suppliers/${id}/restore`).then(
          () => {
            onRefresh();
            onChanged({ id, patch: { supplierDeleted: false } });
          },
          (e) => toast(errorText(e)),
        ),
    });
  }

  const added = addedIds.includes(id);

  return (
    <>
      <h3>{data.name}</h3>
      <dl>
        {data.url && (
          <>
            <dt>Сайт</dt>
            <dd>
              <a href={isHttpUrl(data.url) ? data.url : undefined} target="_blank" rel="noreferrer">
                {hostOf(data.url) || data.url}
              </a>
            </dd>
          </>
        )}
        <dt>Адрес</dt>
        <dd>
          {data.address ? (
            <>
              {data.address}{' '}
              <a href={mapsUrl(data.address)} target="_blank" rel="noreferrer">Проверить на карте</a>
            </>
          ) : (
            <span className="muted">не указан</span>
          )}
        </dd>
        <dt>Контакты</dt>
        <dd className="multiline">
          {data.contacts ?? <span className="muted">не указаны</span>}
          {findPhones(data.contacts).map((p) => (
            <a key={p.href} className="phone" href={p.href}>{p.text}</a>
          ))}
        </dd>
        {data.additionalData && (
          <>
            <dt>Примечание</dt>
            <dd className="multiline">{data.additionalData}</dd>
          </>
        )}
      </dl>
      <div className="actions">
        {onAdd && (
          <button type="button" className="primary" disabled={added} onClick={() => onAdd(data)}>
            {added ? 'Уже в рейсе' : 'Добавить в рейс'}
          </button>
        )}
        <button type="button" onClick={() => onTarget({ mode: 'edit', id })}>Изменить</button>
        <button type="button" className="danger" onClick={remove}>Удалить</button>
      </div>
      <h3>История визитов</h3>
      {!data.visits.length && <p className="muted">В выданных рейсах ещё не было</p>}
      <ul className="list">
        {data.visits.map((v) => (
          <li key={v.tripId} className="card">
            <Link to={`/trips/${v.tripId}`} onClick={onClose}>{formatDate(v.date)} · рейс № {v.tripId}</Link>
            <div className="muted">{[v.driver, visitNames[v.visit]].filter(Boolean).join(' · ')}</div>
            {v.task && <div>Задание: {v.task}</div>}
            {v.driverComment && <div>Водитель: {v.driverComment}</div>}
          </li>
        ))}
      </ul>
    </>
  );
}

const fields = ['name', 'url', 'address', 'contacts', 'additionalData'] as const;
type Values = Record<(typeof fields)[number], string>;

const toValues = (s: Partial<SupplierFields>) =>
  Object.fromEntries(fields.map((f) => [f, s[f] ?? ''])) as Values;

const withScheme = (url: string) => {
  const value = url.trim();
  return value && !/^https?:\/\//i.test(value) ? `https://${value}` : value;
};

function SupplierForm({
  id,
  initial,
  dirtyRef,
  onTarget,
  onClose,
  onChanged,
}: Props & { id?: number; initial: Partial<SupplierFields>; dirtyRef: { current: boolean } }) {
  const toast = useToast();
  const [values, setValues] = useState(() => toValues(initial));
  const [paste, setPaste] = useState('');
  const [duplicates, setDuplicates] = useState<Supplier[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  dirtyRef.current = paste !== '' || fields.some((f) => values[f] !== (initial[f] ?? ''));
  useEffect(() => () => void (dirtyRef.current = false), []);

  const probe = useDebounced(
    new URLSearchParams({
      name: values.name.slice(0, 200),
      url: withScheme(values.url).slice(0, 500),
      contacts: values.contacts.slice(0, 1000),
      ...(id ? { exclude: String(id) } : {}),
    }).toString(),
    400,
  );
  useEffect(() => {
    let stale = false;
    api.get<Supplier[]>(`/api/suppliers/duplicates?${probe}`).then(
      (found) => !stale && setDuplicates(found),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [probe]);

  function parse() {
    const parsed = toValues(parseSupplier(paste));
    // Пустые поля разбора не стирают уже введённое.
    setValues((v) => Object.fromEntries(fields.map((f) => [f, parsed[f] || v[f]])) as Values);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const body = { ...values, url: withScheme(values.url) };
    try {
      const saved = id
        ? await api.patch<Supplier>(`/api/suppliers/${id}`, body)
        : await api.post<Supplier>('/api/suppliers', body);
      const { id: savedId, ...patch } = saved;
      onChanged({ id: savedId, patch });
      toast(id ? 'Изменения сохранены' : `«${saved.name}» добавлен в базу`);
      dirtyRef.current = false;
      onTarget({ mode: 'view', id: savedId });
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  const input = (field: keyof Values) => ({
    value: values[field],
    onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [field]: e.target.value })),
  });

  return (
    <form onSubmit={submit} noValidate>
      <details open={!id}>
        <summary>Умная вставка</summary>
        <label className="field">
          Вставьте текст из письма, мессенджера или сайта
          <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} />
        </label>
        <button type="button" onClick={parse} disabled={!paste.trim()}>Разложить по полям</button>
      </details>
      <label className="field">
        Название *
        <input {...input('name')} maxLength={200} required autoFocus />
      </label>
      <label className="field">
        Сайт
        <input {...input('url')} inputMode="url" maxLength={500} />
      </label>
      <label className="field">
        Адрес
        <input {...input('address')} maxLength={500} />
      </label>
      {values.address.trim() && (
        <a href={mapsUrl(values.address.trim())} target="_blank" rel="noreferrer">Проверить на карте</a>
      )}
      <label className="field">
        Контакты
        <textarea {...input('contacts')} rows={2} maxLength={1000} />
      </label>
      <label className="field">
        Примечание
        <textarea {...input('additionalData')} rows={3} maxLength={2000} />
      </label>
      {duplicates.length > 0 && (
        <div className="notice warn" role="status">
          Похоже, такой поставщик уже есть:
          <ul>
            {duplicates.map((d) => (
              <li key={d.id}>
                <button type="button" className="link" onClick={() => onTarget({ mode: 'view', id: d.id })}>
                  {d.name}
                </button>
                {d.address && <span className="muted"> — {d.address}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy || !values.name.trim()}>Сохранить</button>
        <button type="button" onClick={() => (id ? onTarget({ mode: 'view', id }) : onClose())}>Отмена</button>
      </div>
    </form>
  );
}
