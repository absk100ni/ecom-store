import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Package, Truck, CheckCircle, Clock, ChevronRight, Home, MapPin, CreditCard, AlertCircle, FileText, RotateCcw, XCircle, Loader2 } from 'lucide-react';
import { Helmet } from 'react-helmet-async';
import * as api from '../services/api';
import toast from 'react-hot-toast';
import { openDocumentWindow, showDocument, closeDocumentWindow, documentErrorMessage } from '../utils/openDocument';
import { orderStatusLabel, onlinePaymentLabel } from '../utils/orderStatus';
import { STORE_NAME } from '../config/constants';
import { getGuestOrders, removeGuestOrder, GuestOrderRef } from '../utils/guestOrders';
import { retryRazorpayPayment } from '../lib/razorpay';

interface TrackedOrder {
  order_id: string;
  order_number: string;
  status: string;
  payment_status: string;
  payment_plan?: string;
  cod_collected?: boolean;
  delivered_at?: string;
  credit_notes?: { number: string; amount: number }[];
  invoice_number?: string;
  items: { product_id: string; variant_id?: string; name: string; variant_label?: string; quantity: number; price: number; image?: string }[];
  total: number;
  advance_amount: number;
  cod_amount: number;
  created_at: string;
  tracking?: { awb?: string; courier_name?: string; tracking_url?: string; status?: string; provider_status?: string; expected_delivery_date?: string; last_updated?: string; events?: { status: string; description?: string; timestamp?: string }[] };
}

const STATUS_STEPS = [
  { key: 'placed', label: 'Order Placed', icon: Package },
  { key: 'confirmed', label: 'Confirmed', icon: CheckCircle },
  { key: 'courier_assigned', label: 'Courier Assigned', icon: Truck },
  { key: 'shipped', label: 'Shipped', icon: Truck },
  { key: 'delivered', label: 'Delivered', icon: MapPin },
];

function normalizedStatus(value?: string): string {
  return (value || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
}

function getStatusIndex(order: TrackedOrder): number {
  const statuses = [order.tracking?.status, order.tracking?.provider_status, order.status].map(normalizedStatus);
  if (statuses.some((value) => value.includes('delivery_failed') || value.includes('rto') || value.includes('cancel'))) return -1;
  if (statuses.some((value) => value.includes('deliver') && !value.includes('failed') && !value.includes('rto'))) return 4;
  if (statuses.some((value) => value.includes('ship') || value.includes('picked') || value.includes('transit') || value.includes('out_for_delivery'))) return 3;
  if (order.tracking?.awb || statuses.some((value) => value.includes('booked') || value.includes('assigned') || value.includes('pickup_pending'))) return 2;
  if (statuses.some((value) => value.includes('confirm') || value.includes('processing'))) return 1;
  return 0;
}

function usableTrackingTimestamp(value?: string): boolean {
  if (!value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.getUTCFullYear() > 2000;
}

export default function TrackOrderPage() {
  const [orderNumber, setOrderNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [recentOrders, setRecentOrders] = useState<GuestOrderRef[]>(getGuestOrders());
  const [activeRef, setActiveRef] = useState<GuestOrderRef | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [showReturn, setShowReturn] = useState(false);
  const [returnReason, setReturnReason] = useState('');

  const trackOrder = async (onum: string, ph: string) => {
    setLoading(true);
    setNotFound(false);
    setOrder(null);
    setActiveRef(null);
    try {
      const res = await api.guestTrackOrder(onum, ph);
      setOrder(res.data);
      setActiveRef(getGuestOrders().find((ref) => ref.order_number === onum && ref.phone === ph) || null);
    } catch (err: any) {
      if (err.response?.status === 404) {
        setNotFound(true);
        // Purged/abandoned orders 404 forever — drop them from local history
        removeGuestOrder(onum);
        setRecentOrders(getGuestOrders());
      } else {
        toast.error(err.response?.data?.error || 'Failed to track order');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const trackedPhone = activeRef?.phone || phone.trim();
    const terminalStatus = normalizedStatus(order?.status);
    if (!order?.order_number || trackedPhone.length !== 10 || terminalStatus.includes('deliver') || terminalStatus.includes('cancel') || terminalStatus.includes('rto') || terminalStatus.includes('refund')) return;
    const timer = window.setInterval(() => {
      api.guestTrackOrder(order.order_number, trackedPhone)
        .then((response) => setOrder(response.data))
        .catch(() => {});
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [order?.order_number, order?.status, activeRef?.phone, phone]);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const onum = orderNumber.trim();
    const ph = phone.trim();
    if (!onum) { toast.error('Please enter your order number'); return; }
    if (ph.length !== 10) { toast.error('Please enter a valid 10-digit phone number'); return; }
    await trackOrder(onum, ph);
  };

  const handleRecentClick = (ref: GuestOrderRef) => {
    setOrderNumber(ref.order_number);
    setPhone(ref.phone);
    trackOrder(ref.order_number, ref.phone);
  };

  const guestCredentials = () => {
    const orderId = activeRef?.order_id || order?.order_id;
    const token = activeRef?.guest_token;
    return orderId && token ? { orderId, token } : null;
  };

  const handleRetryPayment = async () => {
    const credentials = guestCredentials();
    if (!credentials || !order) return;
    setActionLoading(true);
    try {
      const opened = await retryRazorpayPayment(credentials.orderId, order.order_number, {
        onSuccess: () => { setActionLoading(false); trackOrder(order.order_number, phone); },
        onDismiss: () => setActionLoading(false),
        onVerifyFail: () => setActionLoading(false),
      }, credentials.token);
      if (!opened) {
        toast.error('Payment gateway is unavailable');
        setActionLoading(false);
      }
    } catch {
      toast.error('Payment could not be started');
      setActionLoading(false);
    }
  };

  const handleCancel = async () => {
    const credentials = guestCredentials();
    if (!credentials || !order || !window.confirm('Cancel this order?')) return;
    setActionLoading(true);
    try {
      await api.guestCancelOrder(credentials.orderId, credentials.token, 'Cancelled by guest customer');
      toast.success('Order cancelled');
      await trackOrder(order.order_number, phone);
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Order could not be cancelled');
    } finally {
      setActionLoading(false);
    }
  };

  const handleInvoice = async () => {
    const credentials = guestCredentials();
    if (!credentials) return;
    setActionLoading(true);
    const win = openDocumentWindow(); // before any await, or the browser blocks the tab
    try {
      const response = await api.guestGetInvoiceHtml(credentials.orderId, credentials.token);
      showDocument(win, response.data, `invoice-${order?.invoice_number || order?.order_number || credentials.orderId}.html`);
    } catch (error: any) {
      closeDocumentWindow(win);
      toast.error(documentErrorMessage(error, 'Invoice is not available'));
    } finally {
      setActionLoading(false);
    }
  };

  const handleCreditNote = async (number: string) => {
    const credentials = guestCredentials();
    if (!credentials) return;
    setActionLoading(true);
    const win = openDocumentWindow();
    try {
      const response = await api.guestGetCreditNoteHtml(credentials.orderId, number, credentials.token);
      showDocument(win, response.data, `credit-note-${number}.html`);
    } catch (error: any) {
      closeDocumentWindow(win);
      toast.error(documentErrorMessage(error, 'Credit note is not available'));
    } finally {
      setActionLoading(false);
    }
  };

  const handleReturn = async () => {
    const credentials = guestCredentials();
    if (!credentials || !order || !returnReason.trim()) return;
    setActionLoading(true);
    try {
      await api.guestCreateReturn(credentials.orderId, credentials.token, {
        type: 'return',
        items: order.items.map((item) => ({ product_id: item.product_id, variant_id: item.variant_id, qty: item.quantity, reason: returnReason.trim() })),
      });
      toast.success('Return request submitted');
      setShowReturn(false);
      setReturnReason('');
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Return request could not be submitted');
    } finally {
      setActionLoading(false);
    }
  };

  const statusIdx = order ? getStatusIndex(order) : -1;

  return (
    <div className="max-w-3xl mx-auto px-4 py-6">
      <Helmet>
        <title>Track Order - {STORE_NAME}</title>
        <meta name="description" content="Track your order status" />
      </Helmet>

      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-sm text-gray-500 mb-6">
        <Link to="/" className="hover:text-primary-600 flex items-center gap-1">
          <Home className="w-3.5 h-3.5" /> Home
        </Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-gray-900 font-medium">Track Order</span>
      </nav>

      <h1 className="text-2xl font-bold text-gray-900 mb-6 flex items-center gap-2">
        <Search className="w-6 h-6 text-primary-600" /> Track Your Order
      </h1>

      {/* Search Form */}
      <form onSubmit={handleTrack} className="card p-6 mb-6">
        <p className="text-sm text-gray-500 mb-4">Enter your order number and the phone number used during checkout.</p>
        <div className="space-y-4">
          <div>
            <label htmlFor="track-order-number" className="block text-sm font-medium text-gray-700 mb-1">Order Number *</label>
            <input
              id="track-order-number"
              className="input-field"
              placeholder="e.g. ORD-123456789"
              value={orderNumber}
              onChange={(e) => setOrderNumber(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="track-phone" className="block text-sm font-medium text-gray-700 mb-1">Phone Number *</label>
            <input
              id="track-phone"
              className="input-field"
              placeholder="10-digit phone number"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              inputMode="numeric"
              required
            />
          </div>
          <button type="submit" disabled={loading} className="btn-primary w-full flex items-center justify-center gap-2">
            {loading ? (
              <><Clock className="w-4 h-4 animate-spin" /> Searching...</>
            ) : (
              <><Search className="w-4 h-4" /> Track Order</>
            )}
          </button>
        </div>
      </form>

      {/* Recent orders on this device — saved at checkout so guests don't need
          to remember their order number */}
      {recentOrders.length > 0 && !order && (
        <div className="card p-6 mb-6">
          <h2 className="text-sm font-semibold text-gray-700 mb-3">Your recent orders on this device</h2>
          <div className="space-y-2">
            {recentOrders.map((ref) => (
              <button
                key={ref.order_number}
                onClick={() => handleRecentClick(ref)}
                disabled={loading}
                className="w-full flex items-center justify-between p-3 rounded-lg border border-gray-200 hover:border-primary-400 hover:bg-primary-50 transition-colors text-left"
              >
                <div>
                  <span className="font-mono font-semibold text-primary-700">{ref.order_number}</span>
                  <p className="text-xs text-gray-500">
                    {new Date(ref.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    {ref.total > 0 && <> · ₹{Math.round(ref.total / 100)}</>}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-gray-400" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Not Found */}
      {notFound && (
        <div className="card p-6 text-center">
          <AlertCircle className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <h3 className="font-bold text-gray-900 mb-1">Order not found</h3>
          <p className="text-sm text-gray-500">Please check your order number and phone number and try again.</p>
        </div>
      )}

      {/* Order Result */}
      {order && (
        <div className="space-y-4">
          {['delivery_failed', 'rto_in_transit', 'rto_delivered'].includes(order.status) && (
            <div className="card border-l-4 border-amber-500 bg-amber-50 p-4">
              <p className="font-semibold text-amber-900">{orderStatusLabel(order.status)}</p>
              <p className="mt-1 text-sm text-amber-800">This order needs attention. Review the latest courier event or contact support with the order number.</p>
            </div>
          )}
          {['cancelled', 'expired', 'abandoned', 'returned'].includes(order.status) && (
            <div className="card border-l-4 border-red-500 bg-red-50 p-4">
              <p className="font-semibold text-red-900">{orderStatusLabel(order.status)}</p>
              {order.payment_status === 'refund_pending' && <p className="mt-1 text-sm text-red-800">Your refund is being processed to the original payment method (usually 5-7 working days).</p>}
              {order.payment_status === 'refunded' && <p className="mt-1 text-sm text-red-800">Your online payment has been refunded.</p>}
            </div>
          )}
          {/* Status Timeline */}
          <div className="card p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-gray-900">Order #{order.order_number}</h3>
              <span className="text-xs text-gray-400">{new Date(order.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </div>
            <div className="flex items-center justify-between mb-8">
              {STATUS_STEPS.map((s, i) => (
                <div key={s.key} className="flex-1 flex items-center">
                  <div className="flex flex-col items-center text-center flex-1">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center mb-2 transition-all ${
                      i <= statusIdx ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-400'
                    }`}>
                      <s.icon className="w-5 h-5" />
                    </div>
                    <span className={`text-xs font-medium ${i <= statusIdx ? 'text-green-700' : 'text-gray-400'}`}>
                      {s.label}
                    </span>
                  </div>
                  {i < STATUS_STEPS.length - 1 && (
                    <div className={`h-0.5 flex-1 -mt-6 ${i < statusIdx ? 'bg-green-500' : 'bg-gray-200'}`} />
                  )}
                </div>
              ))}
            </div>

            {/* Tracking details */}
            {order.tracking?.awb && (
              <div className="bg-gray-50 rounded-xl p-4 text-sm space-y-1">
                {order.tracking.courier_name && <p className="text-gray-600">Courier: <span className="font-medium">{order.tracking.courier_name}</span></p>}
                <p className="text-gray-600">AWB: <span className="font-mono font-medium">{order.tracking.awb}</span></p>
                {order.tracking.provider_status && <p className="text-gray-600">Current status: <span className="font-medium text-gray-800">{order.tracking.provider_status}</span></p>}
                {order.tracking.expected_delivery_date && <p className="text-gray-600">Expected delivery: {order.tracking.expected_delivery_date}</p>}
                {order.tracking.last_updated && usableTrackingTimestamp(order.tracking.last_updated) && <p className="text-xs text-gray-400">Last checked {new Date(order.tracking.last_updated).toLocaleString('en-IN')}</p>}
                {order.tracking.tracking_url && (
                  <a href={order.tracking.tracking_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 pt-1 font-semibold text-primary-600 hover:underline">
                    Track shipment →
                  </a>
                )}
                <p className="pt-1 text-xs text-gray-400">This page refreshes tracking automatically every 30 seconds.</p>
                {order.tracking.events && order.tracking.events.length > 0 ? (
                  <div className="pt-3 mt-2 border-t border-gray-200 space-y-3">
                    {[...order.tracking.events].reverse().slice(0, 5).map((event, index) => (
                      <div key={`${event.status}-${event.timestamp || index}`} className="flex gap-3">
                        <span className="mt-1.5 h-2 w-2 rounded-full bg-primary-500 shrink-0" />
                        <div>
                          <p className="font-medium text-gray-700">{event.description || event.status}</p>
                          {event.status && event.description && event.status !== event.description && <p className="text-xs text-gray-500">{event.status}</p>}
                          {usableTrackingTimestamp(event.timestamp) && <p className="text-xs text-gray-400">{new Date(event.timestamp!).toLocaleString('en-IN')}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="pt-2 text-xs text-gray-500">AWB assigned. Courier scan activity will appear after pickup.</p>
                )}
              </div>
            )}
          </div>

          {/* Payment Info */}
          <div className="card p-5">
            <h3 className="font-bold text-gray-900 text-sm mb-3 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-primary-600" /> Payment
            </h3>
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div className="bg-gray-50 rounded-xl p-3 text-center">
                <p className="text-xs text-gray-500 mb-1">Total</p>
                <p className="font-bold text-gray-900">₹{(order.total / 100).toLocaleString('en-IN')}</p>
              </div>
              {(() => {
                const online = onlinePaymentLabel(order);
                const box = online.tone === 'ok' ? 'bg-green-50' : online.tone === 'due' ? 'bg-amber-50' : 'bg-blue-50';
                const text = online.tone === 'ok' ? 'text-green-700' : online.tone === 'due' ? 'text-amber-700' : 'text-blue-700';
                return (
                  <div className={`${box} rounded-xl p-3 text-center`}>
                    <p className="text-xs text-gray-500 mb-1">{online.label}</p>
                    <p className={`font-bold ${text}`}>₹{(order.advance_amount / 100).toLocaleString('en-IN')}</p>
                  </div>
                );
              })()}
              {order.cod_amount > 0 && !['cancelled', 'expired', 'abandoned'].includes(order.status) && (
                <div className="bg-amber-50 rounded-xl p-3 text-center">
                  <p className="text-xs text-gray-500 mb-1">{order.cod_collected ? 'COD Collected' : 'COD on Delivery'}</p>
                  <p className="font-bold text-amber-700">₹{(order.cod_amount / 100).toLocaleString('en-IN')}</p>
                </div>
              )}
            </div>
            <p className="text-xs mt-2 font-medium text-gray-600">
              Order status: {orderStatusLabel(order.status)}
            </p>
          </div>

          {guestCredentials() && (
            <div className="card p-5">
              <h3 className="font-bold text-gray-900 text-sm mb-3">Order actions</h3>
              <div className="flex flex-wrap gap-2">
                {order.payment_status === 'pending' && order.status === 'placed' && (
                  <button onClick={handleRetryPayment} disabled={actionLoading} className="btn-primary text-sm flex items-center gap-2"><CreditCard className="w-4 h-4" /> Complete payment</button>
                )}
                {['placed', 'confirmed'].includes(order.status) && (
                  <button onClick={handleCancel} disabled={actionLoading} className="btn-secondary text-sm text-red-700 flex items-center gap-2"><XCircle className="w-4 h-4" /> Cancel order</button>
                )}
                {(order.invoice_number || (order.payment_status === 'paid' && !(order.payment_plan === 'partial' && order.cod_amount > 0 && !order.cod_collected))) && (
                  <button onClick={handleInvoice} disabled={actionLoading} className="btn-secondary text-sm flex items-center gap-2"><FileText className="w-4 h-4" /> Download invoice</button>
                )}
                {(order.credit_notes || []).map((note) => (
                  <button key={note.number} onClick={() => handleCreditNote(note.number)} disabled={actionLoading} className="btn-secondary text-sm flex items-center gap-2"><FileText className="w-4 h-4" /> Credit note {note.number}</button>
                ))}
                {order.status === 'delivered' && (
                  <button onClick={() => setShowReturn(true)} disabled={actionLoading} className="btn-secondary text-sm flex items-center gap-2"><RotateCcw className="w-4 h-4" /> Request return</button>
                )}
              </div>
              {actionLoading && <p className="mt-3 text-xs text-gray-500 flex items-center gap-2"><Loader2 className="w-3 h-3 animate-spin" /> Processing...</p>}
              {showReturn && (
                <div className="mt-4 border-t pt-4">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Reason for returning all listed items</label>
                  <textarea className="input-field min-h-[80px]" value={returnReason} onChange={(event) => setReturnReason(event.target.value)} />
                  <div className="mt-3 flex gap-2">
                    <button onClick={handleReturn} disabled={actionLoading || !returnReason.trim()} className="btn-primary text-sm">Submit return</button>
                    <button onClick={() => setShowReturn(false)} className="btn-secondary text-sm">Cancel</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Items */}
          <div className="card p-5">
            <h3 className="font-bold text-gray-900 text-sm mb-3 flex items-center gap-2">
              <Package className="w-4 h-4 text-primary-600" /> Items
            </h3>
            <div className="space-y-3">
              {order.items?.map((item, i) => (
                <div key={i} className="flex items-center gap-3 bg-gray-50 rounded-xl p-3">
                  <div className="w-12 h-12 bg-white rounded-lg flex items-center justify-center shrink-0 border">
                    {item.image ? (
                      <img src={item.image} alt="" className="w-full h-full object-cover rounded-lg" />
                    ) : (
                      <Package className="w-5 h-5 text-gray-300" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 line-clamp-1">{item.name}</p>
                    {item.variant_label && <p className="text-xs text-gray-500">{item.variant_label}</p>}
                    <p className="text-xs text-gray-500">Qty: {item.quantity} × ₹{(item.price / 100).toLocaleString('en-IN')}</p>
                  </div>
                  <span className="text-sm font-bold text-gray-900 shrink-0">
                    ₹{((item.price * item.quantity) / 100).toLocaleString('en-IN')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
