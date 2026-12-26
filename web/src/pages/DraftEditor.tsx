import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Trip } from '../../../shared/types';
import { api, errorText } from '../api';
import { type Draft, type DraftData, type DraftStop } from '../drafts';
import { useToast } from '../toast';
import { today } from '../util';
import { NewTripButton, useGo } from './NewTrip';

interface Props {
  draft: Draft;
  onStops: (ids: number[]) => void;
  onOpen: (supplierId: number) => void;
  onPrint: () => void;
  onShow: (trip: Trip) => void;
}

const move = <T,>(list: T[], from: number, to: number) => {
  const copy = [...list];
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
};

export default function DraftEditor({ draft, onStops, onOpen, onPrint, onShow }: Props) {
  const { trip, data, dirty, saving, error, conflict } = useSyncExternalStore(draft.subscribe, draft.getState);
  const toast = useToast();
  const go = useGo();
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  // Перетаскивание включается только за ручку, иначе в полях нельзя выделить текст.
  const [armed, setArmed] = useState<number | null>(null);

  const ids = data.stops.map((s) => s.supplierId).join(',');
  useEffect(() => {
    onStops(data.stops.map((s) => s.supplierId));
    return () => onStops([]);
  }, [ids]);

  // Черновик стал выданным в другом окне — показываем его как выданный.
  useEffect(() => {
    if (trip.status === 'draft') return;
    toast('Рейс уже выдан в другом окне — последние правки не сохранены');
    onShow(trip);
  }, [trip]);

  const set = (patch: Partial<DraftData>) => draft.edit((d) => ({ ...d, ...patch }));
  const setStops = (change: (stops: DraftStop[]) => DraftStop[]) =>
    draft.edit((d) => ({ ...d, stops: change(d.stops) }));

  function reorder(from: number, to: number) {
    if (to < 0 || to >= data.stops.length || from === to) return;
    setStops((stops) => move(stops, from, to));
  }

  function step(index: number, delta: number, button: HTMLButtonElement) {
    reorder(index, index + delta);
    // Фокус остаётся на кнопке переехавшей точки.
    requestAnimationFrame(() => {
      if (!button.disabled) button.focus();
    });
  }

  function remove(stop: DraftStop, index: number) {
    setStops((stops) => stops.filter((s) => s.supplierId !== stop.supplierId));
    toast(`«${stop.name}» убран из рейса`, {
      undo: () =>
        setStops((stops) =>
          stops.some((s) => s.supplierId === stop.supplierId) ? stops : stops.toSpliced(index, 0, stop),
        ),
    });
  }

  function clear() {
    const removed = data.stops;
    setStops(() => []);
    toast('Рейс очищен', {
      undo: () =>
        setStops((added) => [
          ...removed,
          ...added.filter((a) => !removed.some((r) => r.supplierId === a.supplierId)),
        ]),
    });
  }

  async function fromTemplate() {
    try {
      await draft.flush();
      go(await api.post<Trip>(`/api/trips/${trip.id}/copy`, { date: today() }));
    } catch (e) {
      toast(errorText(e));
    }
  }

  return (
    <div className="editor">
      <div className="pane-head">
        <h1>
          {trip.isTemplate ? 'Шаблон' : 'Рейс'} № {trip.id}
        </h1>
        <span className={error ? 'save-state error' : 'save-state muted'} role="status">
          {error ? 'Не сохранено' : saving ? 'Сохраняется…' : dirty ? 'Есть изменения…' : 'Сохранено'}
        </span>
      </div>

      {error && (
        <p className="notice bad" role="alert">
          {error} <button type="button" onClick={() => void draft.flush().catch(() => {})}>Сохранить снова</button>
        </p>
      )}
      {conflict && (
        <div className="notice bad" role="alert">
          <p>Рейс изменили в другом окне — загружена свежая версия. Ваши последние правки не сохранены.</p>
          <div className="actions">
            <button type="button" onClick={draft.restoreConflict}>Вернуть мои изменения</button>
            <button type="button" className="ghost" onClick={draft.dismissConflict}>Оставить как есть</button>
          </div>
        </div>
      )}

      <div className="trip-fields">
        <label className="field">
          Дата
          <input type="date" value={data.date} onChange={(e) => set({ date: e.target.value })} />
        </label>
        <label className="field">
          Название
          <input value={data.title} maxLength={100} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label className="field">
          Водитель
          <input value={data.driver} maxLength={100} onChange={(e) => set({ driver: e.target.value })} />
        </label>
        <label className="field full">
          Комментарий к рейсу
          <textarea rows={2} value={data.comment} maxLength={1000} onChange={(e) => set({ comment: e.target.value })} />
        </label>
      </div>

      {!data.stops.length && <p className="empty muted">Точек пока нет — добавьте поставщиков из списка.</p>}
      <ol className="list stops" aria-label="Точки рейса">
        {data.stops.map((stop, i) => (
          <li
            key={stop.supplierId}
            className={`card stop ${dragged === i ? 'dragged' : ''} ${over === i && dragged !== i ? 'over' : ''}`}
            aria-label={stop.name}
            draggable={armed === stop.supplierId}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', stop.name);
              setDragged(i);
            }}
            onDragOver={(e) => {
              if (dragged === null) return;
              e.preventDefault();
              setOver(i);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged !== null) reorder(dragged, i);
              setOver(null);
            }}
            onDragEnd={() => {
              setDragged(null);
              setOver(null);
              setArmed(null);
            }}
          >
            <div className="stop-head">
              <span
                className="handle"
                title="Перетащить"
                aria-hidden="true"
                onPointerDown={() => setArmed(stop.supplierId)}
                onPointerUp={() => setArmed(null)}
              >
                ⠿
              </span>
              <span className="number">{i + 1}</span>
              <div className="grow">
                <button type="button" className="link" onClick={() => onOpen(stop.supplierId)} disabled={stop.supplierDeleted}>
                  {stop.name}
                </button>
                <div className="muted">{stop.address ?? 'нет адреса'}</div>
                {stop.supplierDeleted && <span className="badge bad">поставщик удалён из базы</span>}
              </div>
              <div className="stop-buttons">
                <button type="button" aria-label={`Выше: ${stop.name}`} disabled={i === 0} onClick={(e) => step(i, -1, e.currentTarget)}>
                  ↑
                </button>
                <button type="button" aria-label={`Ниже: ${stop.name}`} disabled={i === data.stops.length - 1} onClick={(e) => step(i, 1, e.currentTarget)}>
                  ↓
                </button>
                <button type="button" className="danger" aria-label={`Убрать: ${stop.name}`} onClick={() => remove(stop, i)}>
                  ×
                </button>
              </div>
            </div>
            <input
              aria-label={`Задание: ${stop.name}`}
              placeholder="Задание: что забрать или отвезти"
              value={stop.task}
              maxLength={500}
              onChange={(e) =>
                setStops((stops) =>
                  stops.map((s) => (s.supplierId === stop.supplierId ? { ...s, task: e.target.value } : s)),
                )
              }
            />
          </li>
        ))}
      </ol>

      <div className="editor-actions">
        {trip.isTemplate ? (
          <button type="button" className="primary" onClick={fromTemplate}>Новый рейс из шаблона</button>
        ) : (
          <button type="button" className="primary" onClick={onPrint} disabled={!data.stops.length}>
            Предпросмотр и печать
          </button>
        )}
        <button type="button" onClick={clear} disabled={!data.stops.length}>Очистить</button>
        <NewTripButton />
      </div>
    </div>
  );
}
