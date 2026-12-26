import { useState, type FormEvent } from 'react';
import type { Me } from '../../../shared/types';
import { api, errorText } from '../api';

export default function Account({ me }: { me: Me }) {
  const [message, setMessage] = useState<{ error: boolean; text: string }>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const { current, next, repeat } = Object.fromEntries(new FormData(form)) as Record<string, string>;
    if (next !== repeat) return setMessage({ error: true, text: 'Новые пароли не совпадают' });
    try {
      await api.put('/api/session/password', { current, next });
      form.reset();
      setMessage({ error: false, text: 'Пароль изменён. Другие сеансы завершены.' });
    } catch (e) {
      setMessage({ error: true, text: errorText(e) });
    }
  }

  return (
    <main className="page narrow">
      <h1>Учётная запись</h1>
      <p className="muted">
        {me.username} · {me.role === 'admin' ? 'администратор' : 'логист'}
      </p>
      <form className="card" onSubmit={submit}>
        <h2>Сменить пароль</h2>
        <label className="field">
          Текущий пароль
          <input name="current" type="password" autoComplete="current-password" required />
        </label>
        <label className="field">
          Новый пароль
          <input name="next" type="password" autoComplete="new-password" minLength={8} required />
        </label>
        <label className="field">
          Новый пароль ещё раз
          <input name="repeat" type="password" autoComplete="new-password" minLength={8} required />
        </label>
        {message && (
          <p className={message.error ? 'error' : 'success'} role={message.error ? 'alert' : 'status'}>
            {message.text}
          </p>
        )}
        <button type="submit" className="primary">Сменить пароль</button>
      </form>
    </main>
  );
}
