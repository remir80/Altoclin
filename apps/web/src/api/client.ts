class ApiClient {
  private csrfToken: string | null = null;
  private accessToken: string | null = null;

  setTokens(csrf: string | null, access?: string | null) {
    this.csrfToken = csrf;
    if (access !== undefined) this.accessToken = access;
  }

  async request<T>(url: string, options: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers as Record<string, string>),
    };
    if (this.csrfToken) {
      headers['X-CSRF-Token'] = this.csrfToken;
    }
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    const res = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/csv')) {
      if (!res.ok) throw new Error('Erro ao exportar CSV.');
      return (await res.text()) as unknown as T;
    }

    if (res.status === 204) {
      return {} as T;
    }

    const rawText = await res.text().catch(() => '');
    const trimmed = rawText.trim();
    const looksLikeJson = trimmed.startsWith('{') || trimmed.startsWith('[');
    const isJson = contentType.includes('application/json') || looksLikeJson;

    let data: unknown = null;
    if (isJson && trimmed) {
      try {
        data = JSON.parse(trimmed);
      } catch {
        data = null;
      }
    }

    if (!res.ok) {
      const payload =
        data && typeof data === 'object' ? (data as { error?: unknown; code?: string; details?: unknown }) : null;
      const errorMessage =
        payload && typeof payload.error === 'string' && payload.error.trim()
          ? payload.error
          : `Erro ao comunicar com o servidor (${res.status}).`;
      const err = new Error(errorMessage) as Error & {
        code?: string;
        status?: number;
        details?: unknown;
      };
      if (payload) {
        err.code = payload.code;
        err.details = payload.details;
      }
      err.status = res.status;
      throw err;
    }

    if (!isJson || data === null) {
      throw new Error('Resposta inesperada do servidor (JSON válido esperado).');
    }

    return data as T;
  }

  get<T>(url: string) {
    return this.request<T>(url, { method: 'GET' });
  }

  post<T>(url: string, body?: unknown) {
    return this.request<T>(url, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  put<T>(url: string, body?: unknown) {
    return this.request<T>(url, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  patch<T>(url: string, body?: unknown) {
    return this.request<T>(url, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  delete<T>(url: string) {
    return this.request<T>(url, { method: 'DELETE' });
  }

  async fetchBlob(url: string): Promise<Blob> {
    const headers: Record<string, string> = {};
    if (this.csrfToken) {
      headers['X-CSRF-Token'] = this.csrfToken;
    }
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }
    const res = await fetch(url, {
      method: 'GET',
      headers,
      credentials: 'include',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error || `Erro ao carregar áudio privado (${res.status}).`);
    }
    return res.blob();
  }
}

export const api = new ApiClient();
