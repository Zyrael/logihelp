import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes } from 'react-router';
import type { Me } from '../../shared/types';
import { api, ApiError, errorText, onUnauthorized } from './api';
import { clearDrafts, flushAll } from './drafts';
import Account from './pages/Account';
import Assembly from './pages/Assembly';
import Print from './pages/Print';
import Trips from './pages/Trips';
import Users from './pages/Users';
import { runPendingDeletes } from './pendingDelete';
import { useToast } from './toast';

export default function App() {
  // undefined — ещё проверяем сессию, null — не вошли.
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState('');

  const check = useCallback(() => {
    setError('');
    api.get<Me>('/api/session').then(setMe, (e) => {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else setError(errorText(e));
    });
  }, []);

  useEffect(() => {
    onUnauthorized(() => setMe(null));
    check();
  }, [check]);

  if (error) {
    return (
      <main className="center">
        <p className="error" role="alert">{error}</p>
        <button type="button" onClick={check}>Повторить</button>
      </main>
    );
  }
  if (me === undefined) return <p className="center muted">Загрузка…</p>;
  if (!me) return <Login onLogin={setMe} />;

  return (
    <Routes>
      <Route element={<Layout me={me} onLogout={() => setMe(null)} />}>
        {/* Общий родитель: при смене адреса поиск и панель не пересоздаются. */}
        <Route element={<Assembly />}>
          <Route path="/" element={null} />
          <Route path="/trips/:id" element={null} />
        </Route>
        <Route path="/trips/:id/print" element={<Print />} />
        <Route path="/trips" element={<Trips />} />
        <Route path="/users" element={me.role === 'admin' ? <Users me={me} /> : <Navigate to="/" replace />} />
        <Route path="/account" element={<Account me={me} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function Layout({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const toast = useToast();

  async function logout() {
    try {
      await Promise.all([flushAll(), runPendingDeletes()]);
      await api.delete('/api/session');
      clearDrafts();
      onLogout();
    } catch (error) {
      toast(`Не удалось выйти: ${errorText(error)}`);
    }
  }

  return (
    <>
      <header className="topbar no-print">
        <span className="brand">
          <img src="/icon.svg" alt="" width="28" height="28" />
          <span>LogiHelp</span>
        </span>
        <nav aria-label="Разделы">
          <NavLink to="/" end>Сборка рейса</NavLink>
          <NavLink to="/trips" end>Рейсы</NavLink>
          {me.role === 'admin' && <NavLink to="/users">Пользователи</NavLink>}
        </nav>
        <div className="topbar-end">
          <NavLink to="/account" aria-label={`Учётная запись: ${me.username}`}>{me.username}</NavLink>
          <button type="button" className="ghost" onClick={logout}>Выйти</button>
        </div>
      </header>
      <Outlet />
    </>
  );
}

function Login({ onLogin }: { onLogin: (me: Me) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      onLogin(await api.post<Me>('/api/session', Object.fromEntries(form)));
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <main className="center">
      <form className="card login" onSubmit={submit}>
        <img src="/icon.svg" alt="" width="56" height="56" />
        <h1>LogiHelp</h1>
        <label className="field">
          Логин
          <input name="username" autoComplete="username" autoCapitalize="none" required autoFocus />
        </label>
        <label className="field">
          Пароль
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>Войти</button>
      </form>
    </main>
  );
}
