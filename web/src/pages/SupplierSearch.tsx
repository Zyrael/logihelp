import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Supplier } from '../../../shared/types';
import { api, errorText } from '../api';
import { useDebounced } from '../util';

const PAGE = 50;

interface Result {
  total: number;
  items: Supplier[];
  query: string;
}

interface Props {
  inputRef: RefObject<HTMLInputElement | null>;
  version: number;
  addedIds: number[];
  locked: boolean;
  onAdd: (supplier: Supplier) => void;
  onOpen: (id: number) => void;
  onCreate: (name: string) => void;
}

const search = async (query: string, sort: string, limit: number, offset = 0): Promise<Result> => {
  const params = new URLSearchParams({ q: query, sort, limit: String(limit), offset: String(offset) });
  return { ...(await api.get<Omit<Result, 'query'>>(`/api/suppliers?${params}`)), query };
};

export default function SupplierSearch({ inputRef, version, addedIds, locked, onAdd, onOpen, onCreate }: Props) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('asc');
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const debounced = useDebounced(query);
  const sequence = useRef(0);
  const shown = useRef(PAGE);

  async function run(load: () => Promise<Result>) {
    const mine = ++sequence.current;
    setBusy(true);
    try {
      const next = await load();
      if (mine !== sequence.current) return;
      setResult(next);
      setError('');
      return next;
    } catch (e) {
      if (mine === sequence.current) setError(errorText(e));
    } finally {
      if (mine === sequence.current) setBusy(false);
    }
  }

  useEffect(() => {
    shown.current = PAGE;
    void run(() => search(debounced, sort, PAGE));
  }, [debounced, sort]);

  // После правки карточки перечитываем столько же строк, сколько было на экране.
  useEffect(() => {
    if (version) void run(() => search(debounced, sort, Math.min(shown.current, 200)));
  }, [version]);

  async function more() {
    const previous = result!;
    await run(async () => {
      const next = await search(previous.query, sort, PAGE, previous.items.length);
      const items = [...previous.items, ...next.items];
      shown.current = items.length;
      return { ...next, items };
    });
  }

  async function addFirst() {
    // Enter мог опередить задержку поиска — тогда ищем по тому, что набрано сейчас.
    // Список не трогаем: им управляет отложенный запрос.
    try {
      const found = result?.query === query ? result : await search(query, sort, 1);
      const first = found.items[0];
      if (!first) return;
      onAdd(first);
      inputRef.current?.select();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <>
      <div className="pane-head">
        <h2>Поставщики {result && <span className="muted">{result.total}</span>}</h2>
        <button type="button" onClick={() => onCreate(query.trim())}>+ Добавить поставщика</button>
      </div>
      <div className="search-bar">
        <input
          ref={inputRef}
          type="search"
          aria-label="Поиск поставщиков"
          placeholder="Название, адрес, телефон…  ( / )"
          maxLength={200}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (query.trim()) void addFirst();
            }
          }}
        />
        <select aria-label="Сортировка" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="asc">А–Я</option>
          <option value="desc">Я–А</option>
        </select>
      </div>
      {error && (
        <p className="error" role="alert">
          {error} <button type="button" onClick={() => run(() => search(query, sort, PAGE))}>Повторить поиск</button>
        </p>
      )}
      {!result && !error && <p className="muted">Загрузка…</p>}
      {result && !result.items.length && (
        <p className="muted">{result.query ? 'Ничего не найдено' : 'База пуста — добавьте первого поставщика'}</p>
      )}
      <ul className="list suppliers" aria-label="Найденные поставщики" aria-busy={busy}>
        {result?.items.map((s) => {
          const added = addedIds.includes(s.id);
          return (
            <li key={s.id} className={added ? 'card supplier added' : 'card supplier'}>
              <button
                type="button"
                className="supplier-main"
                aria-label={`Добавить в рейс: ${s.name}`}
                aria-disabled={added || locked}
                onClick={() => onAdd(s)}
              >
                <strong>{s.name}</strong>
                {s.address && <span className="muted">{s.address}</span>}
                <span className="badges">
                  {added && <span className="badge good">✓ в рейсе</span>}
                  {!s.address && <span className="badge warn">нет адреса</span>}
                  {!s.contacts && <span className="badge warn">нет контактов</span>}
                </span>
              </button>
              <button type="button" className="ghost" aria-label={`Карточка: ${s.name}`} onClick={() => onOpen(s.id)}>
                Карточка
              </button>
            </li>
          );
        })}
      </ul>
      {result && result.items.length < result.total && (
        <button type="button" className="wide" onClick={more} disabled={busy}>Показать ещё</button>
      )}
    </>
  );
}
