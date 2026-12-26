import { useCallback, useEffect, useRef, useState } from 'react';
import type { TripStatus, Visit } from '../../shared/types';
import { errorText } from './api';

/** Сегодняшняя дата по часам пользователя, не по UTC. */
export function today() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const formatDate = (date: string) => date.split('-').reverse().join('.');

export const statusNames: Record<TripStatus, string> = {
  draft: 'Черновик',
  issued: 'Выдан',
  done: 'Завершён',
};

export const visitNames: Record<Visit, string> = {
  pending: 'Ещё не отмечено',
  visited: 'Был',
  problem: 'Проблема',
};

export function useDebounced<T>(value: T, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Загрузка данных с состояниями «грузится» и «ошибка»; ответы устаревших запросов отбрасываются. */
export function useLoad<T>(load: () => Promise<T>, key: unknown) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const loader = useRef(load);
  loader.current = load;
  const sequence = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++sequence.current;
    try {
      const data = await loader.current();
      if (mine === sequence.current) setState({ data });
    } catch (error) {
      if (mine === sequence.current) setState((s) => ({ ...s, error: errorText(error) }));
    }
  }, []);

  useEffect(() => {
    setState({});
    void reload();
    return () => {
      sequence.current++;
    };
  }, [key, reload]);

  return { data: state.data, error: state.error, reload };
}

export function useKeyDown(handler: (event: KeyboardEvent) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const listener = (event: KeyboardEvent) => ref.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}

/** Ctrl+P / Cmd+P в любой раскладке клавиатуры. */
export const isPrintShortcut = (e: KeyboardEvent) =>
  (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyP';

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // По http без localhost clipboard API недоступен.
    const area = document.createElement('textarea');
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('Не удалось скопировать — выделите текст вручную');
  }
}
