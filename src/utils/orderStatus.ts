// Customer-facing labels for order and payment state. Keep in sync with the
// backend state machine (internal/order/state_machine.go) and payment statuses.

export const ORDER_STATUS_LABELS: Record<string, string> = {
  placed: 'Order Placed',
  pending_payment: 'Payment Pending',
  confirmed: 'Confirmed',
  processing: 'Being Packed',
  shipped: 'Shipped',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  delivery_failed: 'Delivery Attempt Failed',
  rto_in_transit: 'Returning to Seller',
  rto_delivered: 'Returned to Seller',
  cancelled: 'Cancelled',
  expired: 'Expired (payment not completed)',
  abandoned: 'Not Completed',
  returned: 'Returned',
};

export function orderStatusLabel(status: string | undefined): string {
  const key = (status || '').toLowerCase();
  return ORDER_STATUS_LABELS[key] || key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) || 'Unknown';
}

/** Statuses that end the order without delivery. */
export const CLOSED_STATUSES = ['cancelled', 'expired', 'abandoned', 'returned', 'rto_delivered'];

/** The customer still owes the online part only in this exact state. */
export function paymentIsPending(order: { status?: string; payment_status?: string }): boolean {
  return (order.payment_status || '').toLowerCase() === 'pending' && (order.status || '').toLowerCase() === 'placed';
}

/** Short label for the online payment cell. */
export function onlinePaymentLabel(order: { status?: string; payment_status?: string }): { label: string; tone: 'ok' | 'due' | 'info' } {
  const payment = (order.payment_status || '').toLowerCase();
  switch (payment) {
    case 'paid':
      return { label: 'Paid Online', tone: 'ok' };
    case 'refund_pending':
      return { label: 'Refund in Progress', tone: 'info' };
    case 'refunded':
      return { label: 'Refunded', tone: 'info' };
    case 'pending':
      return paymentIsPending(order) ? { label: 'Online Payment Due', tone: 'due' } : { label: 'Not Paid', tone: 'info' };
    default:
      return { label: payment.replace(/_/g, ' ') || 'Unknown', tone: 'info' };
  }
}
