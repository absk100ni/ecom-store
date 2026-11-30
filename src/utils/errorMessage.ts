function responsePayload(error: any): any {
  const data = error?.response?.data;
  if (typeof data !== 'string') return data;
  try { return JSON.parse(data); } catch { return undefined; }
}

function retryAfterSeconds(error: any, payload: any): number {
  const bodyValue = Number(payload?.retry_after_seconds || 0);
  if (bodyValue > 0) return bodyValue;
  const headerValue = Number(error?.response?.headers?.['retry-after'] || 0);
  return headerValue > 0 ? headerValue : 600;
}

function waitMessage(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `You're doing that a little too quickly. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`;
}

const technicalMessage = /(rate limit|internal server|gateway|provider|reconcil|database|mongo|redis|exception|stack trace|webhook|durable|idempoten|status code|unknown error|not configured|api error|network error|\bfailed\b)/i;

export function friendlyToastText(message: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const text = typeof message === 'string' ? message.trim() : '';
  if (!text) return fallback;
  if (/rate limit|too many requests/i.test(text)) return waitMessage(600);
  if (/payment verification|captured.*reconcil/i.test(text)) {
    return 'We could not confirm your payment status. Check My Orders before trying again.';
  }
  if (/cashfree checkout|stripe|razorpay|payment gateway|gateway unavailable/i.test(text)) {
    return 'Payments are temporarily unavailable. Please try again shortly.';
  }
  if (/timeout|timed out|taking longer/i.test(text)) {
    return 'This is taking longer than expected. Please try again.';
  }
  if (technicalMessage.test(text)) return fallback;
  return text;
}

export function friendlyApiErrorMessage(error: any, fallback = 'Something went wrong. Please try again.'): string {
  const payload = responsePayload(error);
  const status = Number(error?.response?.status || 0);
  const code = String(payload?.code || '');
  const safeFallback = friendlyToastText(fallback);

  if (status === 429) return waitMessage(retryAfterSeconds(error, payload));
  if (!error?.response && (error?.code === 'ECONNABORTED' || /timeout/i.test(error?.message || ''))) {
    return 'This is taking longer than expected. Please try again.';
  }
  if (!error?.response) return 'We could not connect. Check your internet connection and try again.';
  if (status >= 500) return friendlyToastText(payload?.error || payload?.message, safeFallback);
  if (status === 401 && (error?.hadAuthToken || localStorage.getItem('token'))) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'You do not have permission to do that.';
  if (code.startsWith('EPAY') && /reconcil|verification|captured/i.test(payload?.error || '')) {
    return 'We could not confirm your payment status. Check My Orders before trying again.';
  }
  if (code.startsWith('ESHIP') && technicalMessage.test(payload?.error || '')) {
    return 'We could not update shipping right now. Please try again later.';
  }

  return friendlyToastText(payload?.error || payload?.message, safeFallback);
}

export function normalizeApiError(error: any): any {
  const message = friendlyApiErrorMessage(error);
  error.userMessage = message;
  error.message = message;
  if (error.response && error.response.data && typeof error.response.data === 'object') {
    error.response.data = { ...error.response.data, error: message };
  }
  return error;
}
