import hotToast, { ToastOptions } from 'react-hot-toast';
import { friendlyToastText } from '../utils/errorMessage';

function messageKey(message: string): string {
  let hash = 0;
  for (let index = 0; index < message.length; index += 1) {
    hash = ((hash << 5) - hash + message.charCodeAt(index)) | 0;
  }
  return Math.abs(hash).toString(36);
}

const toast = Object.assign(
  (message: string, options?: ToastOptions) => hotToast(message, options),
  {
    success(message: string, options?: ToastOptions) {
      return hotToast.success(message, options);
    },
    error(message: unknown, options?: ToastOptions) {
      const friendly = friendlyToastText(message);
      return hotToast.error(friendly, {
        duration: 5000,
        ...options,
        id: options?.id || `friendly-error-${messageKey(friendly)}`,
      });
    },
    loading(message: string, options?: ToastOptions) {
      return hotToast.loading(message, options);
    },
    dismiss(toastId?: string) {
      return hotToast.dismiss(toastId);
    },
  },
);

export default toast;
