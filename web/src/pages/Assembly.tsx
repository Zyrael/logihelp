import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { Supplier, Trip, TripSummary } from '../../../shared/types';
import { api, errorText } from '../api';
import { adopt, openTrip, stopFromSupplier, type Draft, type DraftStop } from '../drafts';
import { isPendingDelete } from '../pendingDelete';
import { useToast } from '../toast';
import { isPrintShortcut, today, useKeyDown } from '../util';
import DraftEditor from './DraftEditor';
import SupplierPanel, { type PanelTarget } from './SupplierPanel';
import SupplierSearch from './SupplierSearch';
import TripView from './TripView';

const MAX_STOPS = 100;

interface Opened {
  trip: Trip | null;
  draft: Draft | null;
}

export default function Assembly() {
  const id = Number(useParams().id) || null;
  const navigate = useNavigate();
  const toast = useToast();
  const [opened, setOpened] = useState<Opened>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<'suppliers' | 'trip'>(id ? 'trip' : 'suppliers');
  const [panel, setPanel] = useState<PanelTarget | null>(null);
  const [listVersion, setListVersion] = useState(0);
  const [addedIds, setAddedIds] = useState<number[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const creating = useRef<Promise<Draft> | null>(null);

  // Что сейчас на экране; устаревший ответ не должен подменить другой рейс.
  const current = opened && (opened.trip?.id ?? null) === id ? opened : undefined;
  const currentRef = useRef(current);
  currentRef.current = current;

  useEffect(() => {
    let stale = false;
    setError('');
    if (currentRef.current?.trip && id) return;
    void (async () => {
      try {
        if (id) {
          const result = await openTrip(id);
          if (!stale) setOpened(result);
          return;
        }
        const trips = await api.get<TripSummary[]>('/api/trips');
        const latest = trips
          .filter((t) => t.status === 'draft' && !t.isTemplate && !isPendingDelete(`trip:${t.id}`))
          .sort((a, b) => b.id - a.id)[0];
        if (stale) return;
        if (latest) navigate(`/trips/${latest.id}`, { replace: true });
        else setOpened({ trip: null, draft: null });
      } catch (e) {
        if (!stale) setError(errorText(e));
      }
    })();
    return () => {
      stale = true;
    };
  }, [id, attempt, navigate]);

  // Уходя с черновика, не ждём таймера автосохранения.
  const draft = current?.draft ?? null;
  useEffect(() => () => void draft?.flush().catch(() => {}), [draft]);

  function show(trip: Trip) {
    creating.current = null;
    setOpened({ trip, draft: adopt(trip) });
  }

  async function newDraft(stops: DraftStop[]) {
    const trip = await api.post<Trip>('/api/trips', {
      date: today(),
      stops: stops.map(({ supplierId, task }) => ({ supplierId, task })),
    });
    const created = adopt(trip)!;
    setOpened({ trip, draft: created });
    navigate(`/trips/${trip.id}`);
    return created;
  }

  async function add(supplier: Supplier) {
    if (!current) return;
    try {
      let target = current.draft;
      if (!target) {
        if (current.trip) return toast('Выданный рейс не меняется — создайте новый или верните в черновик');
        // Пока первый черновик создаётся, второй клик не должен создать ещё один.
        if (!creating.current) {
          creating.current = newDraft([stopFromSupplier(supplier)]);
          await creating.current;
          creating.current = null;
          return toast(`Создан новый рейс, добавлен «${supplier.name}»`);
        }
        target = await creating.current;
      }
      const { stops } = target.getState().data;
      if (stops.some((s) => s.supplierId === supplier.id)) return toast(`«${supplier.name}» уже в рейсе`);
      if (stops.length >= MAX_STOPS) return toast(`Не больше ${MAX_STOPS} точек в рейсе`);
      target.edit((d) => ({ ...d, stops: [...d.stops, stopFromSupplier(supplier)] }));
    } catch (e) {
      creating.current = null;
      toast(errorText(e));
    }
  }

  async function print() {
    const trip = current?.draft?.getState().trip ?? current?.trip;
    if (!trip) return toast('Сначала соберите рейс');
    if (trip.isTemplate) return toast('Шаблон нельзя напечатать — создайте из него рейс');
    try {
      await current?.draft?.flush();
      navigate(`/trips/${trip.id}/print`);
    } catch (e) {
      toast(`Не удалось сохранить рейс: ${errorText(e)}`);
    }
  }

  function supplierChanged(change: { id: number; patch: Partial<DraftStop> }) {
    setListVersion((v) => v + 1);
    current?.draft?.patchSupplier(change.id, change.patch);
  }

  useKeyDown((e) => {
    if (isPrintShortcut(e)) {
      e.preventDefault();
      if (!panel) void print();
      return;
    }
    const typing = (e.target as HTMLElement).closest('input, textarea, select, dialog');
    if (!typing && !e.ctrlKey && !e.metaKey && (e.key === '/' || e.code === 'Slash')) {
      e.preventDefault();
      setTab('suppliers');
      requestAnimationFrame(() => searchRef.current?.focus());
    }
  });

  return (
    <main className="assembly">
      <div className="tabs" role="tablist" aria-label="Колонки">
        <button type="button" role="tab" aria-selected={tab === 'suppliers'} onClick={() => setTab('suppliers')}>
          Поставщики
        </button>
        <button type="button" role="tab" aria-selected={tab === 'trip'} onClick={() => setTab('trip')}>
          Рейс{addedIds.length > 0 && <span className="badge">{addedIds.length}</span>}
        </button>
      </div>

      <section className={`pane search-pane ${tab === 'suppliers' ? '' : 'inactive'}`} aria-label="Поставщики">
        <SupplierSearch
          inputRef={searchRef}
          version={listVersion}
          addedIds={addedIds}
          locked={!!current?.trip && !current.draft}
          onAdd={add}
          onOpen={(supplierId) => setPanel({ mode: 'view', id: supplierId })}
          onCreate={(name) => setPanel({ mode: 'create', name })}
        />
      </section>

      <section className={`pane trip-pane ${tab === 'trip' ? '' : 'inactive'}`} aria-label="Рейс">
        {error ? (
          <p className="error" role="alert">
            {error} <button type="button" onClick={() => setAttempt((a) => a + 1)}>Повторить загрузку</button>
          </p>
        ) : !current ? (
          <p className="muted">Загрузка…</p>
        ) : current.draft ? (
          <DraftEditor
            key={current.trip!.id}
            draft={current.draft}
            onStops={setAddedIds}
            onOpen={(supplierId) => setPanel({ mode: 'view', id: supplierId })}
            onPrint={print}
            onShow={show}
          />
        ) : current.trip ? (
          <TripView key={current.trip.id} initial={current.trip} onStops={setAddedIds} onPrint={print} onShow={show} />
        ) : (
          <div className="empty">
            <h1>Новый рейс</h1>
            <p className="muted">Выберите поставщика в списке — черновик создастся сам.</p>
            <button type="button" onClick={() => void newDraft([]).catch((e) => toast(errorText(e)))}>
              Создать пустой рейс
            </button>
          </div>
        )}
      </section>

      {panel && (
        <SupplierPanel
          target={panel}
          onTarget={setPanel}
          onClose={() => setPanel(null)}
          onChanged={supplierChanged}
          onRefresh={() => setListVersion((v) => v + 1)}
          onAdd={current?.draft || (current && !current.trip) ? add : undefined}
          addedIds={addedIds}
        />
      )}
    </main>
  );
}
