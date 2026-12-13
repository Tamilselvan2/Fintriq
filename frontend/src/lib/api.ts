import axios from 'axios';

// Keep token in memory
let accessToken: string | null = null;

export const setAccessToken = (token: string | null) => {
  accessToken = token;
};

export const getAccessToken = () => accessToken;

const normalizeApiUrl = (url: string) => url.replace(/\/+$/, '').replace(/\/api$/i, '');
const apiHost = normalizeApiUrl(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000');
const DB_UNAVAILABLE_MESSAGE =
  'Database is temporarily unavailable. It may be waking up—please try again in a few moments.';

const isDatabaseOrServiceUnavailable = (error: any): boolean => {
  const status = error?.response?.status;
  const message = String(error?.response?.data?.message || '');
  return (
    status === 503 ||
    error?.response?.data?.code === 'SERVICE_UNAVAILABLE' ||
    /Invalid prisma\.|Error querying the database|ENOTFOUND|tenant\/user .* not found|Can't reach database server|ECONNREFUSED/i.test(
      message
    )
  );
};

const sanitizeServiceUnavailableError = (error: any, message: string) => {
  if (error?.response?.data && typeof error.response.data === 'object') {
    error.response.data.message = message;
  } else if (error && !error.response) {
    error.message = message;
  }
};

const api = axios.create({
  baseURL: `${apiHost}/api`,
  withCredentials: true, // Send cookies for refresh token
});

// Request interceptor: attach token
api.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

let isRefreshing = false;
let failedQueue: { resolve: (val?: unknown) => void; reject: (err?: unknown) => void }[] = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Response interceptor: handle 401, 429, and service/DB unavailability
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // --- 503 / Database unavailable / Network unreachable ---
    if (isDatabaseOrServiceUnavailable(error)) {
      sanitizeServiceUnavailableError(error, DB_UNAVAILABLE_MESSAGE);
      return Promise.reject(error);
    }

    if (!error.response && !axios.isCancel(error)) {
      sanitizeServiceUnavailableError(
        error,
        'Unable to reach the server. Please check your connection or try again in a moment.'
      );
      return Promise.reject(error);
    }

    // --- 429 Rate Limit: show countdown toast ---
    if (error.response?.status === 429) {
      const retryAfter = Number(error.response.headers['retry-after']) || 60;
      let remaining = retryAfter;

      // Use a unique toast ID so we update it instead of stacking toasts
      const toastId = 'rate-limit';
      const { toast } = await import('sonner');
      toast.error(`Too many requests. Please wait ${remaining}s before retrying.`, {
        id: toastId,
        duration: retryAfter * 1000,
      });

      const interval = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          clearInterval(interval);
          toast.dismiss(toastId);
        } else {
          toast.error(`Too many requests. Please wait ${remaining}s before retrying.`, {
            id: toastId,
            duration: remaining * 1000,
          });
        }
      }, 1000);

      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const { data } = await axios.post(
          `${apiHost}/api/auth/refresh`,
          {},
          {
            withCredentials: true,
            headers: {
              'X-CSRF-Token': '1',
            },
          }
        );

        const newAccessToken = data.data.accessToken;
        setAccessToken(newAccessToken);
        
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        processQueue(null, newAccessToken);
        
        return api(originalRequest);
      } catch (refreshError: any) {
        if (isDatabaseOrServiceUnavailable(refreshError) || !refreshError?.response) {
          sanitizeServiceUnavailableError(refreshError, DB_UNAVAILABLE_MESSAGE);
          processQueue(refreshError, null);
          return Promise.reject(refreshError);
        }

        processQueue(refreshError, null);
        setAccessToken(null);
        // Dispatch custom event to trigger hard logout
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('auth:unauthorized'));
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }
    return Promise.reject(error);
  }
);

export default api;
