// У рейсов и пользователей нет восстановления на сервере, поэтому удаление
// откладывается: пока висит «Вернуть», запрос ещё не отправлен.
const DELAY = 8000;

const pending = new Map<string, () => Promise<void>>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const isPendingDelete = (key: string) => pending.has(key);

export function onPendingChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Возвращает функцию отмены. */
export function deleteLater(key: string, run: () => Promise<unknown>, onError: (e: unknown) => void) {
  const execute = async () => {
    clearTimeout(timer);
    if (pending.get(key) !== execute) return;
    try {
      await run();
    } catch (error) {
      onError(error);
    }
    pending.delete(key);
    notify();
  };
  const timer = setTimeout(execute, DELAY);
  pending.set(key, execute);
  notify();
  return () => {
    clearTimeout(timer);
    pending.delete(key);
    notify();
  };
}

export const runPendingDeletes = () => Promise.all([...pending.values()].map((run) => run()));

window.addEventListener('pagehide', () => void runPendingDeletes());
