/* eslint-disable @typescript-eslint/no-explicit-any */
import merge from 'deepmerge';

export const RAINBOW_FETCH_ERROR = 'rainbowFetchError';

export interface RainbowFetchRequestOpts extends RequestInit {
  params?: ConstructorParameters<typeof URLSearchParams>[0]; // type of first argument of URLSearchParams constructor.
  timeout?: number;
}

/**
 * The timeout covers the wait for response headers. The caller can also cancel while reading the body.
 */
export async function rainbowFetch<TData>(
  url: RequestInfo,
  opts: RainbowFetchRequestOpts,
) {
  if (!url) throw new Error('rainbowFetch: Missing url argument');

  const { body, params, headers, signal, timeout = 10_000, ...options } = opts;
  signal?.throwIfAborted();

  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  const requestUrl = `${url}${createParams(params)}`;
  const request: RequestInit = {
    ...options,
    body: body && typeof body === 'object' ? JSON.stringify(body) : body,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...headers,
    },
    signal: controller.signal,
  };

  signal?.addEventListener('abort', cancel);

  try {
    const timer = setTimeout(() => controller.abort(), timeout);
    const response = await fetch(requestUrl, request).finally(() =>
      clearTimeout(timer),
    );

    const data: TData = await getBody(response);
    if (!response.ok) {
      throw generateError({
        requestBody: body,
        response,
        responseBody: typeof data === 'string' ? { error: data } : data,
      });
    }

    return { data, headers: response.headers, status: response.status };
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

function getBody(response: Response) {
  const contentType = response.headers.get('Content-Type');
  if (contentType?.startsWith('application/json')) {
    return response.json();
  } else {
    return response.text();
  }
}

function createParams(params: RainbowFetchRequestOpts['params']) {
  return params && Object.keys(params).length
    ? `?${new URLSearchParams(params)}`
    : '';
}

interface RainbowFetchError extends Error {
  response?: Response;
  responseBody?: any;
  requestBody?: RequestInit['body'];
}

function generateError({
  requestBody,
  response,
  responseBody,
}: {
  requestBody: RequestInit['body'];
  response: Response;
  responseBody: any;
}) {
  const message =
    responseBody?.error ||
    response?.statusText ||
    'There was an error with the request.';

  const error: RainbowFetchError = new Error(message);

  error.response = response;
  error.responseBody = responseBody;
  error.requestBody = requestBody;

  return error;
}

interface RainbowFetchClientOpts extends RainbowFetchRequestOpts {
  baseUrl?: string;
}

export class RainbowFetchClient {
  baseUrl: string;
  opts: RainbowFetchRequestOpts;

  constructor(opts: RainbowFetchClientOpts = {}) {
    const { baseUrl = '', ...otherOpts } = opts;
    this.baseUrl = baseUrl;
    this.opts = otherOpts;
  }

  private requestOptions({
    signal = this.opts.signal,
    ...options
  }: RainbowFetchRequestOpts = {}): RainbowFetchRequestOpts {
    return { ...merge(this.opts, options), signal };
  }

  /**
   * Perform a GET request with the RainbowFetchClient.
   */
  get<TData>(url?: RequestInfo, opts?: RainbowFetchRequestOpts) {
    return rainbowFetch<TData>(`${this.baseUrl}${url}`, {
      ...this.requestOptions(opts),
      method: 'get',
    });
  }

  /**
   * Perform a DELETE request with the RainbowFetchClient.
   */
  delete(url?: RequestInfo, opts?: RainbowFetchRequestOpts) {
    return rainbowFetch(`${this.baseUrl}${url}`, {
      ...this.requestOptions(opts),
      method: 'delete',
    });
  }

  /**
   * Perform a HEAD request with the RainbowFetchClient.
   */
  head(url?: RequestInfo, opts?: RainbowFetchRequestOpts) {
    return rainbowFetch(`${this.baseUrl}${url}`, {
      ...this.requestOptions(opts),
      method: 'head',
    });
  }

  /**
   * Perform a OPTIONS request with the RainbowFetchClient.
   */
  options(url?: RequestInfo, opts?: RainbowFetchRequestOpts) {
    return rainbowFetch(`${this.baseUrl}${url}`, {
      ...this.requestOptions(opts),
      method: 'options',
    });
  }

  /**
   * Perform a POST request with the RainbowFetchClient.
   */
  post<TData>(url?: RequestInfo, body?: any, opts?: RainbowFetchRequestOpts) {
    return rainbowFetch<TData>(`${this.baseUrl}${url}`, {
      ...this.requestOptions(opts),
      body,
      method: 'post',
    });
  }

  /**
   * Perform a PUT request with the RainbowFetchClient.
   */
  put<TData>(url?: RequestInfo, body?: any, opts?: RainbowFetchRequestOpts) {
    return rainbowFetch<TData>(`${this.baseUrl}${url}`, {
      ...this.requestOptions(opts),
      body,
      method: 'put',
    });
  }

  /**
   * Perform a PATCH request with the RainbowFetchClient.
   */
  patch<TData>(url?: RequestInfo, body?: any, opts?: RainbowFetchRequestOpts) {
    return rainbowFetch<TData>(`${this.baseUrl}${url}`, {
      ...this.requestOptions(opts),
      body,
      method: 'patch',
    });
  }
}
