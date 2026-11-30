import { useState, useEffect } from 'react';
import { useParams, Link, Navigate } from 'react-router-dom';
import { Package, Home, ChevronRight, MapPin, CreditCard, Truck, CheckCircle, Clock, Circle, FileText, RotateCcw, X, XCircle, Loader2, AlertTriangle } from 'lucide-react';
import { Helmet } from 'react-helmet-async';
import { useStore } from '../store/useStore';
import * as api from '../services/api';
import toast from 'react-hot-toast';
import { openDocumentWindow, showDocument, closeDocumentWindow, documentErrorMessage } from '../utils/openDocument';
import { BUSINESS } from '../config/business';
import { STORE_NAME } from '../config/constants';
import { retryRazorpayPayment } from '../lib/razorpay';
import { orderStatusLabel, CLOSED_STATUSES, paymentIsPending, onlinePaymentLabel } from '../utils/orderStatus';

const TIMELINE_STEPS = ['placed', 'confirmed', 'courier_assigned', 'shipped', 'out_for_delivery', 'delivered'];
const STEP_LABELS: Record<string, string> = {
  placed: 'Order Placed', confirmed: 'Confirmed', courier_assigned: 'Courier Assigned', shipped: 'Shipped',
  out_for_delivery: 'Out for Delivery', delivered: 'Delivered',
  delivery_failed: 'Delivery needs attention', rto_in_transit: 'Returning to sender', rto_delivered: 'Returned to sender',
};

function normalizedStatus(value?: string): string {
  return (value || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
}

function trackingStepIndex(orderStatus: string, tracking: any): number {
  const statuses = [tracking?.status, tracking?.provider_status, orderStatus].map(normalizedStatus);
  if (statuses.some((value) => value.includes('delivery_failed') || value.includes('rto') || value.includes('cancel'))) return -1;
  if (statuses.some((value) => value.includes('deliver') && !value.includes('out_for') && !value.includes('failed') && !value.includes('rto'))) return 5;
  if (statuses.some((value) => value.includes('out_for_delivery') || value === 'ofd')) return 4;
  if (statuses.some((value) => value.includes('ship') || value.includes('picked') || value.includes('transit'))) return 3;
  if (tracking?.awb || statuses.some((value) => value.includes('booked') || value.includes('assigned') || value.includes('pickup_pending'))) return 2;
  if (statuses.some((value) => value.includes('confirm') || value.includes('processing'))) return 1;
  return 0;
}

function usableTrackingTimestamp(value?: string): boolean {
  if (!value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.getUTCFullYear() > 2000;
}

export default function OrderDetailPage() {
  const { id } = useParams();
  const { isAuth } = useStore();
  const [order, setOrder] = useState<any>(null);
  const [tracking, setTracking] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [returnRequest, setReturnRequest] = useState<any>(null);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnForm, setReturnForm] = useState<{ type: 'return' | 'replacement'; items: { product_id: string; variant_id?: string; qty: number }[]; reason: string }>({ type: 'return', items: [], reason: '' });
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [payingOrder, setPayingOrder] = useState(false);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  useEffect(() => {
    if (isAuth && id) {
      Promise.all([
        api.getOrder(id),
        api.getOrderTracking(id).catch(() => ({ data: null })),
        api.getReturnRequest(id).catch(() => ({ data: null })),
      ])
        .then(([or, tr, ret]) => {
          setOrder(or.data.order || or.data);
          setTracking(tr.data);
          setReturnRequest(ret.data?.return_request || null);
        })
        .catch(() => setLoadError('Order details could not be loaded. Please try again.'))
        .finally(() => setLoading(false));
    }
  }, [isAuth, id]);

  // Keep the local order and Shipmozo snapshot moving while this page is open.
  // The backend only marks stale snapshots due; its leased poller owns provider
  // calls so multiple open browsers cannot stampede Shipmozo.
  useEffect(() => {
    if (!isAuth || !id || (order && CLOSED_STATUSES.includes((order.status || '').toLowerCase()))) return;
    const timer = window.setInterval(() => {
      Promise.all([
        api.getOrder(id),
        api.getOrderTracking(id).catch(() => ({ data: null })),
      ]).then(([orderResponse, trackingResponse]) => {
        setOrder(orderResponse.data.order || orderResponse.data);
        setTracking(trackingResponse.data);
      }).catch(() => {});
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [isAuth, id, order?.status]);

  if (!isAuth) return <Navigate to="/login" />;

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-6 space-y-4">
        <div className="card p-6"><div className="h-6 shimmer rounded w-48 mb-4" /><div className="h-40 shimmer rounded" /></div>
      </div>
    );
  }

  if (loadError) {
    return <div className="max-w-4xl mx-auto px-4 py-20 text-center"><AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-4" /><h2 className="text-xl font-bold">Order details unavailable</h2><p className="mt-2 text-gray-600">{loadError}</p></div>;
  }

  if (!order) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center">
        <Package className="w-16 h-16 text-gray-300 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-gray-900">Order not found</h2>
        <Link to="/orders" className="btn-primary mt-4 inline-block">Back to Orders</Link>
      </div>
    );
  }

  const orderNum = order.order_number || order.OrderNumber || order.id;
  const status = (order.status || 'placed').toLowerCase();
  const currentStepIndex = trackingStepIndex(status, tracking);
  const items = order.items || order.line_items || [];
  const addr = order.shipping_address || {};
  const advanceAmount = order.advance_amount || 0;
  const codAmount = order.cod_amount || 0;
  const paymentPlan = order.payment_plan || 'full';
  const trackingEvents = tracking?.events || [];

  const isPaid = order.payment_status === 'paid';
  const invoiceAvailable = !!order.invoice_number || (isPaid && !(paymentPlan === 'partial' && codAmount > 0 && !order.cod_collected));
  // Only a placed order with a pending payment can still be paid. Refunded or
  // refund-pending orders must never show a payment button.
  const isPendingPayment = paymentIsPending(order);
  const isDelivered = status === 'delivered';
  const isClosed = CLOSED_STATUSES.includes(status);
  const onlineLabel = onlinePaymentLabel(order);
  const toneClass = onlineLabel.tone === 'ok' ? 'text-green-700' : onlineLabel.tone === 'due' ? 'text-amber-700' : 'text-blue-700';

  const handleCompletePayment = async () => {
    setPayingOrder(true);
    try {
      const ok = await retryRazorpayPayment(id!, orderNum, {
        onSuccess: () => {
          setPayingOrder(false);
          toast.success('Payment completed!');
          // Refresh order data
          api.getOrder(id!).then((or) => setOrder(or.data.order || or.data)).catch(() => {});
        },
        onDismiss: () => { setPayingOrder(false); toast('Payment not completed. You can try again.'); },
        onVerifyFail: () => { setPayingOrder(false); },
      });
      if (!ok) {
        toast.error('Payment gateway unavailable.');
        setPayingOrder(false);
      }
    } catch {
      toast.error('Failed to initiate payment.');
      setPayingOrder(false);
    }
  };
  const handleCancelOrder = async () => {
    if (!id || !window.confirm('Cancel this order? Reserved stock will be released and any captured online payment will be sent for refund.')) return;
    setCancellingOrder(true);
    try {
      await api.cancelOrder(id, 'Cancelled by customer');
      const response = await api.getOrder(id);
      setOrder(response.data.order || response.data);
      toast.success('Order cancelled');
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Order could not be cancelled');
    } finally {
      setCancellingOrder(false);
    }
  };
  const deliveredAt = order.delivered_at ? new Date(order.delivered_at) : null;
  const withinReturnWindow = deliveredAt
    ? (Date.now() - deliveredAt.getTime()) < BUSINESS.returnWindowDays * 24 * 60 * 60 * 1000
    : false;
  // Only an open request (requested/approved) blocks a new one. After a rejection
  // the customer may ask again, and after a completed partial return the backend
  // validates the remaining quantity per line.
  const returnOpen = returnRequest && (returnRequest.status === 'requested' || returnRequest.status === 'approved');
  const canReturn = isDelivered && withinReturnWindow && !returnOpen;
  const canCancel = status === 'placed' || status === 'confirmed';

  const handleDownloadInvoice = async () => {
    const win = openDocumentWindow(); // before any await, or the browser blocks the tab
    try {
      const res = await api.getInvoiceHtml(id!);
      showDocument(win, res.data, `invoice-${order.invoice_number || orderNum}.html`);
    } catch (error: any) {
      closeDocumentWindow(win);
      toast.error(documentErrorMessage(error, 'Failed to download invoice'));
    }
  };

  const handleDownloadCreditNote = async (number: string) => {
    const win = openDocumentWindow();
    try {
      const res = await api.getCreditNoteHtml(id!, number);
      showDocument(win, res.data, `credit-note-${number}.html`);
    } catch (error: any) {
      closeDocumentWindow(win);
      toast.error(documentErrorMessage(error, 'Failed to download credit note'));
    }
  };

  const handleReturnSubmit = async () => {
    if (!returnForm.reason.trim()) {
      toast.error('Please provide a reason');
      return;
    }
    if (returnForm.items.length === 0) {
      toast.error('Please select at least one item');
      return;
    }
    setSubmittingReturn(true);
    try {
      const payload = {
        type: returnForm.type,
        items: returnForm.items.map((item) => ({ ...item, reason: returnForm.reason.trim() })),
      };
      const res = await api.createReturnRequest(id!, payload);
      setReturnRequest(res.data?.return_request || res.data);
      setShowReturnModal(false);
      toast.success('Return request submitted successfully');
    } catch (error: any) {
      // The backend explains why (window expired, quantity already returned,
      // open request exists); show that instead of a generic failure.
      toast.error(error.response?.data?.error || 'Failed to submit return request');
    } finally {
      setSubmittingReturn(false);
    }
  };

  const toggleReturnItem = (productId: string, variantId: string | undefined, maxQty: number) => {
    setReturnForm(prev => {
      const existing = prev.items.find(i => i.product_id === productId && (i.variant_id || '') === (variantId || ''));
      if (existing) {
        return { ...prev, items: prev.items.filter(i => !(i.product_id === productId && (i.variant_id || '') === (variantId || ''))) };
      }
      return { ...prev, items: [...prev.items, { product_id: productId, variant_id: variantId, qty: maxQty }] };
    });
  };

  const returnStatusBanner = returnRequest && (
    <div className={`card p-4 border-l-4 ${
      returnRequest.status === 'approved' ? 'border-green-500 bg-green-50' :
      returnRequest.status === 'rejected' ? 'border-red-500 bg-red-50' :
      returnRequest.status === 'completed' ? 'border-blue-500 bg-blue-50' :
      'border-amber-500 bg-amber-50'
    }`}>
      <div className="flex items-center gap-2">
        <RotateCcw className="w-4 h-4" />
        <span className="text-sm font-semibold capitalize">Return {returnRequest.status}</span>
      </div>
      {(returnRequest.comment || returnRequest.items?.[0]?.reason) && <p className="text-xs text-gray-600 mt-1">Your reason: {returnRequest.comment || returnRequest.items?.[0]?.reason}</p>}
      {returnRequest.status === 'rejected' && returnRequest.admin_note && <p className="text-xs text-red-700 mt-1">Store note: {returnRequest.admin_note}</p>}
      {returnRequest.status === 'completed' && returnRequest.type === 'return' && <p className="text-xs text-gray-600 mt-1">Your refund is processed against the returned items; see credit notes above once issued.</p>}
    </div>
  );

  return (
    <div className="max-w-4xl mx-auto px-4 py-6">
      <Helmet><title>Order #{orderNum} - {STORE_NAME}</title></Helmet>

      <nav className="flex items-center gap-2 text-sm text-gray-500 mb-6">
        <Link to="/" className="hover:text-primary-600 flex items-center gap-1"><Home className="w-3.5 h-3.5" /> Home</Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <Link to="/orders" className="hover:text-primary-600">Orders</Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-gray-900 font-medium">#{orderNum}</span>
      </nav>

      <div className="space-y-6">
        {/* Action Buttons */}
        <div className="flex flex-wrap gap-3">
          {invoiceAvailable && (
            <button onClick={handleDownloadInvoice} className="btn-secondary flex items-center gap-2 text-sm">
              <FileText className="w-4 h-4" /> Download Invoice
            </button>
          )}
          {(order.credit_notes || []).map((note: any) => (
            <button key={note.number} onClick={() => handleDownloadCreditNote(note.number)} className="btn-secondary flex items-center gap-2 text-sm">
              <FileText className="w-4 h-4" /> Credit Note {note.number}
            </button>
          ))}
          {isPendingPayment && (
            <button onClick={handleCompletePayment} disabled={payingOrder} className="btn-primary flex items-center gap-2 text-sm">
              {payingOrder ? <><Loader2 className="w-4 h-4 animate-spin" /> Processing...</> : <><CreditCard className="w-4 h-4" /> Complete Payment</>}
            </button>
          )}
          {canCancel && (
            <button onClick={handleCancelOrder} disabled={cancellingOrder} className="btn-secondary flex items-center gap-2 text-sm !text-red-700 !border-red-300 hover:!bg-red-50">
              {cancellingOrder ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
              {cancellingOrder ? 'Cancelling...' : 'Cancel order'}
            </button>
          )}
          {canReturn && (
            <button onClick={() => setShowReturnModal(true)} className="btn-secondary flex items-center gap-2 text-sm">
              <RotateCcw className="w-4 h-4" /> Request Return
            </button>
          )}
        </div>

        {isClosed && (
          <div className={`card p-4 border-l-4 ${status === 'cancelled' || status === 'expired' || status === 'abandoned' ? 'border-red-500 bg-red-50' : 'border-blue-500 bg-blue-50'}`}>
            <p className="text-sm font-semibold text-gray-900">{orderStatusLabel(status)}</p>
            {order.cancel_reason && <p className="mt-1 text-xs text-gray-600">{order.cancel_reason}</p>}
            {order.payment_status === 'refund_pending' && <p className="mt-1 text-xs text-gray-600">Your refund of ₹{((order.refund_requested_amount || advanceAmount || order.total) / 100).toLocaleString('en-IN')} is being processed to the original payment method. It usually appears within 5-7 working days.</p>}
            {order.payment_status === 'refunded' && <p className="mt-1 text-xs text-gray-600">₹{((order.refund_amount || 0) / 100).toLocaleString('en-IN')} has been refunded to the original payment method.</p>}
          </div>
        )}

        {/* Return Status Banner */}
        {returnStatusBanner}
        {['delivery_failed', 'rto_in_transit', 'rto_delivered'].includes(status) && (
          <div className="card p-4 border-l-4 border-amber-500 bg-amber-50">
            <p className="text-sm font-semibold text-amber-900">{STEP_LABELS[status]}</p>
            <p className="mt-1 text-xs text-amber-800">Please check the latest tracking event or contact support with your order number.</p>
          </div>
        )}

        {/* Status Timeline */}
        <div className="card p-6">
          <h2 className="text-lg font-bold text-gray-900 mb-6 flex items-center gap-2">
            <Truck className="w-5 h-5 text-primary-600" /> Order Tracking
          </h2>

          <div className="relative">
            {TIMELINE_STEPS.map((step, i) => {
              const isCompleted = i <= currentStepIndex;
              const isCurrent = i === currentStepIndex;
              return (
                <div key={step} data-testid={`tracking-step-${step}`} className="flex gap-4 pb-6 last:pb-0">
                  <div className="flex flex-col items-center">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                      isCompleted ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-400'
                    } ${isCurrent ? 'ring-4 ring-green-100' : ''}`}>
                      {isCompleted ? <CheckCircle className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
                    </div>
                    {i < TIMELINE_STEPS.length - 1 && (
                      <div className={`w-0.5 flex-1 mt-1 ${i < currentStepIndex ? 'bg-green-500' : 'bg-gray-200'}`} />
                    )}
                  </div>
                  <div className="pt-1">
                    <p className={`text-sm font-semibold ${isCompleted ? 'text-gray-900' : 'text-gray-400'}`}>
                      {STEP_LABELS[step] || step}
                    </p>
                    {isCurrent && tracking?.provider_status && (
                      <p className="text-xs text-gray-500 mt-0.5 capitalize">
                        Shipmozo: {tracking.provider_status}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {tracking?.awb && (
            <div className="mt-4 pt-4 border-t border-gray-100 text-sm text-gray-600">
              <p>AWB: <span className="font-mono font-medium">{tracking.awb}</span></p>
              {tracking.courier && <p>Courier: {tracking.courier}</p>}
              {tracking.provider_status && <p>Current status: <span className="font-medium text-gray-800">{tracking.provider_status}</span></p>}
              {tracking.expected_delivery_date && <p>Expected delivery: {tracking.expected_delivery_date}</p>}
              {tracking.last_updated && usableTrackingTimestamp(tracking.last_updated) && (
                <p className="text-xs text-gray-400 mt-1">Last checked {new Date(tracking.last_updated).toLocaleString('en-IN')}</p>
              )}
              {tracking.tracking_url && (
                <a href={tracking.tracking_url} target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:underline text-sm mt-2 inline-block font-semibold">
                  Track on courier website →
                </a>
              )}
              <p className="text-xs text-gray-400 mt-2">This page refreshes tracking automatically every 30 seconds.</p>
            </div>
          )}

          {trackingEvents.length > 0 && (
            <div className="mt-4 pt-4 border-t border-gray-100">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">Latest tracking activity</h3>
              <div className="space-y-3">
                {[...trackingEvents].reverse().slice(0, 5).map((event: any, index: number) => (
                  <div key={`${event.status}-${event.timestamp || index}`} className="flex gap-3 text-sm">
                    <span className="mt-1.5 h-2 w-2 rounded-full bg-primary-500 shrink-0" />
                    <div>
                      <p className="font-medium text-gray-800">{event.description || event.status}</p>
                      {event.status && event.description && event.status !== event.description && <p className="text-xs text-gray-500">{event.status}</p>}
                      {usableTrackingTimestamp(event.timestamp) && <p className="text-xs text-gray-400">{new Date(event.timestamp).toLocaleString('en-IN')}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tracking?.awb && trackingEvents.length === 0 && (
            <p className="mt-4 pt-4 border-t border-gray-100 text-xs text-gray-500">AWB assigned. Courier scan activity will appear after pickup.</p>
          )}
        </div>

        {/* Items */}
        <div className="card p-6">
          <h3 className="font-bold text-gray-900 flex items-center gap-2 mb-4">
            <Package className="w-5 h-5 text-primary-600" /> Items ({items.length})
          </h3>
          <div className="space-y-3">
            {items.map((item: any, idx: number) => (
              <div key={idx} className="flex items-center gap-3 bg-gray-50 rounded-xl p-3">
                <div className="w-14 h-14 bg-white rounded-lg flex items-center justify-center shrink-0 border">
                  {item.image || item.thumbnail ? (
                    <img src={item.image || item.thumbnail} alt="" className="w-full h-full object-cover rounded-lg" />
                  ) : (
                    <Package className="w-6 h-6 text-gray-300" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 line-clamp-1">{item.name || item.product_name}</p>
                  {item.variant_label && <p className="text-xs text-gray-500">{item.variant_label}</p>}
                  <p className="text-xs text-gray-500">Qty: {item.quantity} × ₹{((item.price || 0) / 100).toLocaleString('en-IN')}</p>
                </div>
                <span className="text-sm font-bold text-gray-900 shrink-0">
                  ₹{(((item.price || 0) * (item.quantity || 1)) / 100).toLocaleString('en-IN')}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Payment Breakdown */}
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="card p-6">
            <h3 className="font-bold text-gray-900 flex items-center gap-2 mb-3">
              <CreditCard className="w-5 h-5 text-primary-600" /> Payment
            </h3>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-gray-500">Total</span><span className="font-semibold">₹{((order.total || 0) / 100).toLocaleString('en-IN')}</span></div>
              {paymentPlan === 'partial' && (
                <>
                  <div className={`flex justify-between ${toneClass}`}><span>{onlineLabel.label}</span><span className="font-semibold">₹{(advanceAmount / 100).toLocaleString('en-IN')}</span></div>
                  {!isClosed && <div className="flex justify-between text-amber-700"><span>{order.cod_collected ? 'COD Collected' : 'COD Due on Delivery'}</span><span className="font-semibold">₹{(codAmount / 100).toLocaleString('en-IN')}</span></div>}
                  {isClosed && status === 'cancelled' && codAmount > 0 && <p className="text-xs text-gray-500 mt-1">No cash on delivery is payable for a cancelled order.</p>}
                </>
              )}
              {paymentPlan === 'full' && (
                <div className={`flex justify-between ${toneClass}`}><span>{onlineLabel.label}</span><span className="font-semibold">₹{((order.total || 0) / 100).toLocaleString('en-IN')}</span></div>
              )}
              {(order.refund_amount || 0) > 0 && (
                <div className="flex justify-between text-blue-700"><span>Refunded</span><span className="font-semibold">₹{(order.refund_amount / 100).toLocaleString('en-IN')}</span></div>
              )}
            </div>
          </div>

          <div className="card p-6">
            <h3 className="font-bold text-gray-900 flex items-center gap-2 mb-3">
              <MapPin className="w-5 h-5 text-primary-600" /> Shipping Address
            </h3>
            <div className="text-sm text-gray-700 space-y-0.5">
              <p className="font-semibold text-gray-900">{addr.name}</p>
              <p>{addr.line1}{addr.line2 ? `, ${addr.line2}` : ''}</p>
              <p>{addr.city}, {addr.state} - {addr.pincode}</p>
              {addr.phone && <p className="text-gray-500">📞 {addr.phone}</p>}
            </div>
          </div>
        </div>
      </div>

      {/* Return Request Modal */}
      {showReturnModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[80vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-900">Request Return / Replacement</h3>
              <button onClick={() => setShowReturnModal(false)} className="p-1 hover:bg-gray-100 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Type</label>
                <div className="flex gap-3">
                  <button
                    className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium border ${returnForm.type === 'return' ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 text-gray-600'}`}
                    onClick={() => setReturnForm(f => ({ ...f, type: 'return' }))}
                  >Return (Refund)</button>
                  <button
                    className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium border ${returnForm.type === 'replacement' ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 text-gray-600'}`}
                    onClick={() => setReturnForm(f => ({ ...f, type: 'replacement' }))}
                  >Replacement</button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Select Items</label>
                <div className="space-y-2">
                  {items.map((item: any) => {
                    const pid = item.product_id || item.id;
                    const variantId = item.variant_id || '';
                    const lineKey = `${pid}:${variantId}`;
                    const selected = returnForm.items.some(i => i.product_id === pid && (i.variant_id || '') === variantId);
                    return (
                      <label key={lineKey} className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer ${selected ? 'border-primary-500 bg-primary-50' : 'border-gray-200'}`}>
                        <input type="checkbox" checked={selected} onChange={() => toggleReturnItem(pid, variantId || undefined, item.quantity)} className="rounded" />
                        <span className="text-sm text-gray-900 flex-1 line-clamp-1">{item.name || item.product_name}</span>
                        <span className="text-xs text-gray-500">Qty: {item.quantity}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Reason *</label>
                <textarea
                  className="input-field min-h-[80px] resize-y"
                  placeholder="Tell us why you'd like to return..."
                  value={returnForm.reason}
                  onChange={(e) => setReturnForm(f => ({ ...f, reason: e.target.value }))}
                />
              </div>

              <button
                onClick={handleReturnSubmit}
                disabled={submittingReturn}
                className="btn-primary w-full"
              >
                {submittingReturn ? 'Submitting...' : 'Submit Return Request'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
