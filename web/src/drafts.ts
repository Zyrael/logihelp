// Черновики живут вне компонентов: сохранение не обрывается при переходе между экранами.
import type { Stop, Supplier, SupplierFields, Trip } from '../../shared/types';
import { api, ApiError, errorText } from './api';

export interface DraftStop extends SupplierFields {
  supplierId: number;
  task: string;
  supplierDeleted: boolean;
}

export interface DraftData {
  date: string;
  title: string;
  driver: string;
  comment: string;
  stops: DraftStop[];
}

export interface DraftState {
  trip: Trip;
  data: DraftData;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  /** Несохранённые правки, вытесненные чужой версией рейса. */
  conflict: DraftData | null;
}

export const stopFromSupplier = (s: Supplier): DraftStop => ({
  supplierId: s.id,
  name: s.name,
  url: s.url,
  address: s.address,
  contacts: s.contacts,
  additionalData: s.additionalData,
  task: '',
  supplierDeleted: false,
});

const stopFromTrip = ({ id: _id, visit: _v, driverComment: _c, visitedAt: _a, ...stop }: Stop) => stop;

const dataFromTrip = ({ date, title, driver, comment, stops }: Trip): DraftData => ({
  date,
  title,
  driver,
  comment,
  stops: stops.map(stopFromTrip),
});

export class Draft {
  private state: DraftState;
  private version: number;
  private revision = 0;
  private savedRevision = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private running: Promise<void> | null = null;
  private listeners = new Set<() => void>();

  constructor(trip: Trip) {
    this.version = trip.version;
    this.state = { trip, data: dataFromTrip(trip), dirty: false, saving: false, error: null, conflict: null };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getState = () => this.state;

  isDirty = () => this.revision > this.savedRevision;

  private update(patch: Partial<DraftState>) {
    this.state = { ...this.state, ...patch, dirty: this.isDirty() };
    this.listeners.forEach((l) => l());
  }

  private schedule(delay: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush().catch(() => {}), delay);
  }

  edit = (change: (data: DraftData) => DraftData) => {
    this.revision++;
    this.update({ data: change(this.state.data) });
    this.schedule(700);
  };

  /** Карточку поставщика изменили — обновляем подписи, не считая это правкой рейса. */
  patchSupplier(id: number, patch: Partial<DraftStop>) {
    const { data } = this.state;
    this.update({
      data: { ...data, stops: data.stops.map((s) => (s.supplierId === id ? { ...s, ...patch } : s)) },
    });
  }

  dismissConflict = () => this.update({ conflict: null });

  restoreConflict = () => {
    const mine = this.state.conflict;
    if (!mine) return;
    this.update({ conflict: null });
    this.edit(() => mine);
  };

  /** Сохраняет всё накопленное; запросы идут строго по одному. */
  flush = (): Promise<void> => {
    clearTimeout(this.timer);
    this.running ??= this.save().finally(() => {
      this.running = null;
    });
    return this.running;
  };

  private async save() {
    while (this.isDirty()) {
      const revision = this.revision;
      const { date, title, driver, comment, stops } = this.state.data;
      this.update({ saving: true, error: null });
      try {
        if (!date) throw new ApiError(400, 'Укажите дату рейса');
        const trip = await api.patch<Trip>(`/api/trips/${this.state.trip.id}`, {
          version: this.version,
          date,
          title,
          driver,
          comment,
          stops: stops.map(({ supplierId, task }) => ({ supplierId, task })),
        });
        this.version = trip.version;
        this.savedRevision = revision;
        // Текст берём только локальный: пока шёл запрос, пользователь мог печатать дальше.
        this.update({ trip, saving: false });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) await this.reload();
        else {
          // Рейс удалили в другом окне — сохранять больше некуда.
          if (error instanceof ApiError && error.status === 404) this.savedRevision = this.revision;
          this.update({ saving: false, error: errorText(error) });
          if (error instanceof ApiError && (error.status === 0 || error.status >= 500)) this.schedule(5000);
        }
        throw error;
      }
    }
  }

  private async reload() {
    try {
      const trip = await api.get<Trip>(`/api/trips/${this.state.trip.id}`);
      const mine = this.state.data;
      this.version = trip.version;
      this.savedRevision = this.revision;
      this.update({
        trip,
        data: dataFromTrip(trip),
        saving: false,
        error: null,
        conflict: trip.status === 'draft' ? mine : null,
      });
    } catch (error) {
      this.update({ saving: false, error: errorText(error) });
      this.schedule(5000);
    }
  }

  dispose() {
    clearTimeout(this.timer);
    this.savedRevision = this.revision;
  }
}

const drafts = new Map<number, Draft>();

/** Свежая версия рейса; несохранённый черновик не перезаписывается. */
export async function openTrip(id: number): Promise<{ trip: Trip; draft: Draft | null }> {
  const existing = drafts.get(id);
  if (existing?.isDirty()) {
    await existing.flush().catch(() => {});
    if (existing.isDirty()) return { trip: existing.getState().trip, draft: existing };
  }
  const trip = await api.get<Trip>(`/api/trips/${id}`);
  return { trip, draft: adopt(trip) };
}

export function adopt(trip: Trip): Draft | null {
  drafts.get(trip.id)?.dispose();
  drafts.delete(trip.id);
  if (trip.status !== 'draft') return null;
  const draft = new Draft(trip);
  drafts.set(trip.id, draft);
  return draft;
}

export function dropDraft(id: number) {
  drafts.get(id)?.dispose();
  drafts.delete(id);
}

export const flushDraft = async (id: number) => drafts.get(id)?.flush();

export const flushAll = () => Promise.all([...drafts.values()].map((d) => d.flush()));

export function clearDrafts() {
  drafts.forEach((d) => d.dispose());
  drafts.clear();
}

window.addEventListener('beforeunload', (event) => {
  if ([...drafts.values()].some((d) => d.isDirty())) event.preventDefault();
});
