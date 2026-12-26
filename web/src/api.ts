export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

let unauthorized = () => {};
export const onUnauthorized = (handler: () => void) => {
  unauthorized = handler;
};

async function request<T>(method: string, url: string, body?: unknown, keepalive = false) {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      keepalive,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Нет связи с сервером');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // Неверный пароль на входе — тоже 401, но это не конец сессии.
    if (response.status === 401 && !(method === 'POST' && url === '/api/session')) unauthorized();
    throw new ApiError(response.status, data?.message ?? 'Ошибка сервера');
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body),
  put: <T>(url: string, body: unknown) => request<T>('PUT', url, body),
  patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
  delete: <T>(url: string) => request<T>('DELETE', url, undefined, true),
};

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Что-то пошло не так';
