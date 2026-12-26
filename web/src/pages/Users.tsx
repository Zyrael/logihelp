import { useEffect, useReducer, useState, type FormEvent } from 'react';
import type { Me, Role } from '../../../shared/types';
import { api, errorText } from '../api';
import { deleteLater, isPendingDelete, onPendingChange } from '../pendingDelete';
import { useToast } from '../toast';
import { useLoad } from '../util';

const roleNames: Record<Role, string> = { admin: 'администратор', logist: 'логист' };

export default function Users({ me }: { me: Me }) {
  const toast = useToast();
  const { data, error, reload } = useLoad(() => api.get<Me[]>('/api/users'), 'users');
  const [resetting, setResetting] = useState<number | null>(null);
  const [formError, setFormError] = useState('');
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  useEffect(() => onPendingChange(() => {
    rerender();
    void reload();
  }), [reload]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setFormError('');
    try {
      const user = await api.post<Me>('/api/users', Object.fromEntries(new FormData(form)));
      form.reset();
      toast(`Пользователь ${user.username} создан`);
      await reload();
    } catch (e) {
      setFormError(errorText(e));
    }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>, user: Me) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get('password');
    try {
      await api.patch(`/api/users/${user.id}`, { password });
      setResetting(null);
      toast(`Пароль пользователя ${user.username} изменён`);
    } catch (e) {
      toast(errorText(e));
    }
  }

  function remove(user: Me) {
    const cancel = deleteLater(`user:${user.id}`, () => api.delete(`/api/users/${user.id}`), (e) => toast(errorText(e)));
    toast(`Пользователь ${user.username} удалён`, { undo: cancel });
  }

  return (
    <main className="page narrow">
      <h1>Пользователи</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p className="muted">Загрузка…</p>}
      <ul className="list" aria-label="Список пользователей">
        {data?.filter((u) => !isPendingDelete(`user:${u.id}`)).map((user) => (
          <li key={user.id} className="card row">
            <div className="grow">
              <strong>{user.username}</strong> <span className="muted">{roleNames[user.role]}</span>
            </div>
            {user.id === me.id ? (
              <span className="muted">это вы</span>
            ) : resetting === user.id ? (
              <form className="row" onSubmit={(e) => resetPassword(e, user)}>
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  autoFocus
                  aria-label={`Новый пароль для ${user.username}`}
                  placeholder="Новый пароль"
                />
                <button type="submit" className="primary">Сохранить</button>
                <button type="button" onClick={() => setResetting(null)}>Отмена</button>
              </form>
            ) : (
              <>
                <button type="button" onClick={() => setResetting(user.id)}>Сбросить пароль</button>
                <button type="button" className="danger" aria-label={`Удалить пользователя ${user.username}`} onClick={() => remove(user)}>
                  Удалить
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form className="card" onSubmit={create} aria-label="Новый пользователь">
        <h2>Новый пользователь</h2>
        <label className="field">
          Логин
          <input name="username" autoComplete="off" autoCapitalize="none" minLength={2} maxLength={50} required />
        </label>
        <label className="field">
          Пароль (не короче 8 символов)
          <input name="password" type="password" autoComplete="new-password" minLength={8} required />
        </label>
        <label className="field">
          Роль
          <select name="role" defaultValue="logist">
            <option value="logist">Логист</option>
            <option value="admin">Администратор</option>
          </select>
        </label>
        {formError && <p className="error" role="alert">{formError}</p>}
        <button type="submit" className="primary">Создать</button>
      </form>
    </main>
  );
}
