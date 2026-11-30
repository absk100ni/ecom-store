import { useState, useEffect, useRef } from 'react';
import { useNavigate, Navigate, Link } from 'react-router-dom';
import { MapPin, CreditCard, Shield, Truck, ChevronRight, Home, Package, CheckCircle, ArrowLeft, Loader2, Tag, AlertTriangle } from 'lucide-react';
import { Helmet } from 'react-helmet-async';
import { useStore } from '../store/useStore';
import * as api from '../services/api';
import toast from 'react-hot-toast';
import StripePaymentForm from '../components/checkout/StripePaymentForm';
import { trackBeginCheckout, trackPurchase } from '../lib/analytics';
import { STORE_NAME, getShippingCost, FREE_SHIPPING_THRESHOLD, MAX_SAVED_ADDRESSES } from '../config/constants';
import { retryRazorpayPayment } from '../lib/razorpay';
import { saveGuestOrder } from '../utils/guestOrders';

declare global {
  interface Window { Cashfree: any; turnstile?: { render: (element: HTMLElement, options: any) => string; reset: (id?: string) => void }; }
}

let cashfreeScriptPromise: Promise<void> | null = null;
function ensureCashfreeLoaded(): Promise<void> {
  if (window.Cashfree) return Promise.resolve();
  if (cashfreeScriptPromise) return cashfreeScriptPromise;
  cashfreeScriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.onload = () => window.Cashfree ? resolve() : reject(new Error('Cashfree checkout did not initialize'));
    script.onerror = () => reject(new Error('Cashfree checkout could not be loaded'));
    document.head.appendChild(script);
  }).catch((error) => {
    cashfreeScriptPromise = null;
    throw error;
  });
  return cashfreeScriptPromise!;
}

type Step = 'address' | 'review' | 'payment' | 'success' | 'payment-pending';

export default function CheckoutPage() {
  const { isAuth, user, cart, cartTotal, setCart, guestCart, guestCartTotal, clearGuestCart, replaceGuestCart, pendingCoupon, setPendingCoupon } = useStore();
  const navigate = useNavigate();
  const isGuest = !isAuth;
  const activeCart = isGuest ? guestCart : cart;
  const activeTotal = isGuest ? guestCartTotal : cartTotal;

  const [step, setStep] = useState<Step>('address');
  const [loading, setLoading] = useState(false);
  const [checkingDelivery, setCheckingDelivery] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [guestToken, setGuestToken] = useState('');
  const [addr, setAddr] = useState({
    name: '', email: '', line1: '', line2: '', city: '', state: '', pincode: '', phone: ''
  });
  const [paymentPlan, setPaymentPlan] = useState<'partial' | 'full'>('partial');
  const [couponCode, setCouponCode] = useState('');
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [successData, setSuccessData] = useState<any>(null);
  // Items are snapshotted when the order is placed so the purchase event has
  // data even though the cart is emptied before the success screen renders.
  const [purchasedItems, setPurchasedItems] = useState<any[]>([]);
  const [savedAddresses, setSavedAddresses] = useState<any[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [savingAddress, setSavingAddress] = useState(false);
  // Signed-in customers arriving by URL/refresh have an empty in-memory cart
  // until the server cart loads; do not bounce them to /cart before that.
  const [serverCartLoaded, setServerCartLoaded] = useState(!isAuth);
  const [stripePayData, setStripePayData] = useState<any>(null);
  const [retryingPayment, setRetryingPayment] = useState(false);
  const [checkoutAvailable, setCheckoutAvailable] = useState<boolean | null>(null);
  const [guestCheckoutEnabled, setGuestCheckoutEnabled] = useState<boolean | null>(null);
  const [turnstileToken, setTurnstileToken] = useState(import.meta.env.DEV ? 'local-test-bypass' : '');
  const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';

  // P0-2: double-click guard
  const isSubmittingRef = useRef(false);
  const newIdempotencyKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  const idempotencyKeyRef = useRef(newIdempotencyKey());
  const resetIdempotencyKey = () => { idempotencyKeyRef.current = newIdempotencyKey(); };

  // Fail closed when runtime checkout and guest availability cannot be confirmed.
  useEffect(() => {
    Promise.all([api.getCheckoutStatus(), api.getFeatureFlags()])
      .then(([checkoutResponse, flagsResponse]) => {
        setCheckoutAvailable(checkoutResponse.data.enabled === true);
        setGuestCheckoutEnabled(flagsResponse.data.flags?.guest_checkout_enabled === true);
      })
      .catch(() => {
        setCheckoutAvailable(false);
        setGuestCheckoutEnabled(false);
      });
  }, []);

  // Signed-in customers: prefill from saved addresses (default first) or the
  // profile so they do not retype what the store already knows.
  useEffect(() => {
    if (!isAuth) return;
    if (user) {
      setAddr((current) => ({ ...current, name: current.name || user.name || '', email: current.email || user.email || '', phone: current.phone || user.phone || '' }));
    }
    api.getAddresses()
      .then((response) => {
        const list = response.data.addresses || [];
        setSavedAddresses(list);
        const preferred = list.find((item: any) => item.is_default) || list[0];
        if (preferred) {
          setSelectedAddressId(preferred.id);
          setAddr((current) => ({ name: preferred.name || current.name, email: preferred.email || current.email || user?.email || '', line1: preferred.line1 || '', line2: preferred.line2 || '', city: preferred.city || '', state: preferred.state || '', pincode: preferred.pincode || '', phone: preferred.phone || current.phone }));
        }
      })
      .catch(() => {});
  }, [isAuth, user]);

  // Coupon applied on the cart page is re-validated here once per (code, total).
  const validatedCouponRef = useRef('');
  useEffect(() => {
    const key = `${pendingCoupon}:${activeTotal}`;
    if (!pendingCoupon || couponCode || activeTotal <= 0 || validatedCouponRef.current === key) return;
    validatedCouponRef.current = key;
    validateCheckoutCoupon(pendingCoupon);
  }, [pendingCoupon, activeTotal]);

  useEffect(() => {
    if (!isGuest || step !== 'review' || !turnstileSiteKey || import.meta.env.DEV) return;
    const render = () => {
      const element = document.getElementById('guest-turnstile');
      if (element && window.turnstile && !element.hasChildNodes()) window.turnstile.render(element, { sitekey: turnstileSiteKey, callback: setTurnstileToken, 'expired-callback': () => setTurnstileToken('') });
    };
    if (window.turnstile) { render(); return; }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; script.async = true; script.defer = true; script.onload = render;
    document.head.appendChild(script);
    return () => { script.remove(); };
  }, [isGuest, step, turnstileSiteKey]);

  useEffect(() => {
    if (isAuth) {
      api.getCart()
        .then((r) => {
          const cartItems = r.data.cart?.items || [];
          const cartTot = r.data.total || 0;
          setCart(cartItems, cartTot);
          if (cartItems.length > 0) {
            trackBeginCheckout(
              cartTot,
              cartItems.reduce((s: number, i: any) => s + (i.quantity || 1), 0),
              cartItems.map((i: any) => ({ id: i.product_id || i.id, name: i.name || i.product_name || '', pricePaise: i.price || 0, qty: i.quantity || 1 }))
            );
          }
        })
        .catch(() => {})
        .finally(() => setServerCartLoaded(true));
    } else {
      const stored = useStore.getState().guestCart;
      if (stored.length > 0) {
        Promise.all(stored.map(async (item) => {
          try {
            const response = await api.getProduct(item.product_id);
            const product = response.data;
            const variant = item.variant_id ? (product.variants || []).find((option: any) => option.id === item.variant_id) : null;
            if ((product.variants || []).length > 0 && !variant) return { ...item, stock: 0, available: false };
            return { ...item, name: product.name, price: variant?.price > 0 ? variant.price : product.price, variant_label: variant ? `${variant.name}: ${variant.value}` : undefined, image: product.thumbnail, stock: variant ? Math.min(product.stock, variant.stock) : product.stock, advance_percent: product.advance_percent, available: product.is_active !== false };
          } catch {
            return { ...item, stock: 0, available: false };
          }
        })).then(replaceGuestCart);
      }
    }
  }, [isAuth]);

  // P0-4: centralized shipping threshold
  const shippingCost = getShippingCost(activeTotal);
  const total = activeTotal + shippingCost - couponDiscount;
  const advancePercent = activeCart.length ? Math.max(...activeCart.map((i: any) => i.advance_percent ?? 20)) : 20;
  const advanceAmount = paymentPlan === 'partial'
    ? Math.min(Math.ceil((total * advancePercent) / 100 / 100) * 100, total)
    : total;
  const codAmount = total - advanceAmount;

  const validateCheckoutCoupon = async (code: string) => {
    try {
      const res = await api.applyCoupon(code, activeTotal);
      setCouponCode(code);
      setCouponDiscount(res.data.discount || 0);
      setPendingCoupon(code);
      toast.success(`Coupon ${code} applied! You save ₹${((res.data.discount || 0) / 100).toLocaleString('en-IN')}`);
    } catch (err: any) {
      setCouponCode('');
      setCouponDiscount(0);
      setPendingCoupon('');
      toast.error(err.response?.data?.error || 'Invalid coupon code');
    }
  };

  const validateShippingAddress = () => {
    if (!addr.name || !addr.line1 || !addr.city || !addr.state || !addr.pincode || !addr.phone) return 'Please fill all required fields';
    if (addr.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr.email)) return 'Please enter a valid email address';
    if (addr.phone.length !== 10) return 'Please enter a valid 10-digit phone number';
    if (addr.pincode.length !== 6 || addr.pincode.startsWith('0')) return 'Please enter a valid 6-digit pincode';
    return '';
  };

  const selectSavedAddress = (saved: any, focusForm = false) => {
    setSelectedAddressId(saved.id);
    setAddr({ name: saved.name || '', email: saved.email || addr.email || user?.email || '', line1: saved.line1 || '', line2: saved.line2 || '', city: saved.city || '', state: saved.state || '', pincode: saved.pincode || '', phone: saved.phone || '' });
    if (focusForm) window.setTimeout(() => document.getElementById('checkout-name')?.focus(), 0);
  };

  const startNewAddress = () => {
    if (savedAddresses.length >= MAX_SAVED_ADDRESSES) {
      toast.error(`You can save at most ${MAX_SAVED_ADDRESSES} addresses`);
      return;
    }
    setSelectedAddressId('');
    setAddr({ name: user?.name || '', email: user?.email || addr.email || '', line1: '', line2: '', city: '', state: '', pincode: '', phone: user?.phone || '' });
    window.setTimeout(() => document.getElementById('checkout-name')?.focus(), 0);
  };

  const saveCurrentAddress = async () => {
    if (isGuest) return;
    const error = validateShippingAddress();
    if (error) { toast.error(error); return; }
    if (!selectedAddressId && savedAddresses.length >= MAX_SAVED_ADDRESSES) {
      toast.error(`You can save at most ${MAX_SAVED_ADDRESSES} addresses`);
      return;
    }
    setSavingAddress(true);
    try {
      if (selectedAddressId) {
        await api.updateAddress(selectedAddressId, addr);
        setSavedAddresses((current) => current.map((saved) => saved.id === selectedAddressId ? { ...saved, ...addr } : saved));
        toast.success('Saved address updated');
      } else {
        const response = await api.addAddress(addr);
        const saved = response.data.address || response.data;
        setSavedAddresses((current) => [...current, saved]);
        setSelectedAddressId(saved.id);
        toast.success('Address saved');
      }
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Address could not be saved');
    } finally {
      setSavingAddress(false);
    }
  };

  const makeDefaultAddress = async (id: string) => {
    try {
      await api.setDefaultAddress(id);
      setSavedAddresses((current) => current.map((saved) => ({ ...saved, is_default: saved.id === id })));
      toast.success('Default address updated');
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Default address could not be updated');
    }
  };

  const handleAddressSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checkoutAvailable !== true) {
      toast.error('Checkout is temporarily unavailable. Please try again later.');
      return;
    }
    const addressError = validateShippingAddress();
    if (addressError) { toast.error(addressError); return; }

    setCheckingDelivery(true);
    try {
      const response = await api.checkServiceability(addr.pincode);
      if (!response.data.serviceable) {
        toast.error('Delivery is not available for this pincode.');
        return;
      }
      setStep('review');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Delivery availability could not be confirmed. Please try again.');
    } finally {
      setCheckingDelivery(false);
    }
  };

  // ========== CASHFREE PAYMENT ==========
  const openCashfree = async (payData: any, oid: string, onum: string, guestAccessToken?: string) => {
    setStep('payment');
    try {
      await ensureCashfreeLoaded();
      const cashfree = await window.Cashfree({
        mode: payData.cashfree_env === 'production' ? 'production' : 'sandbox',
      });
      const result = await cashfree.checkout({
        paymentSessionId: payData.payment_session_id,
        redirectTarget: '_modal',
      });

      if (result.error) {
        toast.error('Payment failed: ' + (result.error.message || 'Unknown error'));
        setStep('review');
        return;
      }
      if (result.paymentDetails) {
        try {
          if (isGuest) {
            await api.guestVerifyPayment({ gateway: 'cashfree', order_id: oid, guest_token: guestAccessToken });
          } else {
            await api.verifyPayment({ gateway: 'cashfree', order_id: oid });
          }
          toast.success('🎉 Payment successful! Order confirmed.');
          handlePaymentSuccess();
        } catch (error: any) {
          toast.error(error.response?.data?.error || 'Payment verification failed.');
          setStep('review');
        }
      } else {
        try {
          const r = isGuest
            ? await api.guestAbandonOrder(oid, guestAccessToken || '')
            : await api.abandonOrder(oid);
          if (r.data?.paid) { handlePaymentSuccess(); return; }
          if (r.data?.abandoned) resetIdempotencyKey();
        } catch { /* sweeper fallback */ }
        toast('Payment not completed — your cart is unchanged.', { icon: 'ℹ️' });
        setStep('review');
      }
    } catch (err: any) {
      toast.error('Cashfree checkout error: ' + (err.message || 'Unknown'));
      setStep('review');
    }
  };

  // ========== Shared dismiss handler ==========
  const handlePaymentDismiss = async (oid: string, guestAccessToken?: string) => {
    try {
      const r = isGuest
        ? await api.guestAbandonOrder(oid, guestAccessToken || '')
        : await api.abandonOrder(oid);
      if (r.data?.paid) { handlePaymentSuccess(); return; }
      if (r.data?.abandoned) resetIdempotencyKey();
    } catch { /* order voids via expiry sweeper as fallback */ }
    toast('Payment not completed — your cart is unchanged.', { icon: 'ℹ️' });
    setStep('review');
  };

  const handlePaymentSuccess = () => {
    setPurchasedItems(activeCart);
    setPendingCoupon('');
    isGuest ? clearGuestCart() : setCart([], 0);
    setStep('success');
  };

  // ========== PLACE ORDER & PAY ==========
  const handlePlaceAndPay = async () => {
    if (checkoutAvailable !== true) {
      toast.error('Checkout is temporarily unavailable. Please try again later.');
      return;
    }
    if (isGuest && !turnstileToken) {
      toast.error('Complete the security check before placing your order.');
      return;
    }
    if (isSubmittingRef.current) return;
    if (activeCart.length === 0) {
      toast.error('Your cart is empty');
      navigate('/cart');
      return;
    }
    if (activeCart.some((item: any) => item.available === false || (item.stock !== undefined && item.quantity > item.stock))) {
      toast.error('Your cart contains unavailable items. Review your cart before checkout.');
      navigate('/cart');
      return;
    }
    isSubmittingRef.current = true;
    setLoading(true);
    // Set once the order exists. If payment setup then fails, the order is
    // released (stock + coupon) so the customer can retry immediately instead of
    // holding a pending order for the TTL window.
    let placed: { oid: string; gt?: string } | null = null;
    try {
      let oid: string, onum: string, order: any;

      if (isGuest) {
        // Guest order flow
        const orderRes = await api.guestCreateOrder({
          items: guestCart.map((i) => ({ product_id: i.product_id, variant_id: i.variant_id, quantity: i.quantity })),
          shipping_address: addr,
          payment_plan: paymentPlan,
          turnstile_token: turnstileToken,
          ...(couponCode ? { coupon_code: couponCode } : {}),
        }, idempotencyKeyRef.current);
        order = orderRes.data.order || orderRes.data;
        oid = order.id || order.ID;
        onum = order.order_number || order.OrderNumber;
        const gt = orderRes.data.guest_token || '';
        setGuestToken(gt);
        setOrderId(oid);
        setOrderNumber(onum);
        setSuccessData(order);
        placed = { oid, gt };
        // Persist locally so the guest can re-find this order on /track even
        // after closing the webview (order number is otherwise unrecoverable).
        saveGuestOrder({
          order_id: oid,
          order_number: onum,
          phone: addr.phone,
          guest_token: gt,
          total: order.total || order.Total || 0,
          created_at: new Date().toISOString(),
        });

        // Guest payment
        const payRes = await api.guestCreatePayment(oid, gt);
        const payData = payRes.data;
        if (payData.gateway === 'stripe' && payData.client_secret) {
          setStripePayData(payData);
          setStep('payment');
        } else if (payData.gateway === 'razorpay' && payData.razorpay_key_id) {
          setStep('payment');
          retryRazorpayPayment(oid, onum, {
            onSuccess: handlePaymentSuccess,
            onDismiss: () => handlePaymentDismiss(oid, gt),
            onVerifyFail: () => { setStep('review'); },
          }, gt).catch((error: any) => {
            toast.error(error?.message || 'Payment window could not be opened. Please try again.');
            handlePaymentDismiss(oid, gt);
          });
        } else if (payData.gateway === 'cashfree' && payData.payment_session_id) {
          openCashfree(payData, oid, onum, gt);
        } else if (payData.gateway === 'mock' && import.meta.env.DEV) {
          await api.guestVerifyPayment({ gateway: 'mock', order_id: oid, guest_token: gt });
          toast.success('Development order placed with mock payment');
          handlePaymentSuccess();
        } else {
          throw new Error('Payment gateway is unavailable');
        }
      } else {
        // Authed order flow (unchanged)
        const orderRes = await api.createOrder({ shipping_address: addr, payment_plan: paymentPlan, ...(couponCode ? { coupon_code: couponCode } : {}) }, idempotencyKeyRef.current);
        order = orderRes.data;
        oid = order.id || order.ID;
        onum = order.order_number || order.OrderNumber;
        setOrderId(oid);
        setOrderNumber(onum);
        setSuccessData(order);
        placed = { oid };

        const payRes = await api.createPayment(oid);
        const payData = payRes.data;
        const gateway = payData.gateway;

        if (gateway === 'stripe' && payData.client_secret) {
          setStripePayData(payData);
          setStep('payment');
        } else if (gateway === 'razorpay' && payData.razorpay_key_id) {
          setStep('payment');
          retryRazorpayPayment(oid, onum, {
            onSuccess: handlePaymentSuccess,
            onDismiss: () => handlePaymentDismiss(oid),
            onVerifyFail: () => { setStep('review'); },
          }).catch((error: any) => {
            toast.error(error?.message || 'Payment window could not be opened. Please try again.');
            handlePaymentDismiss(oid);
          });
        } else if (gateway === 'cashfree' && payData.payment_session_id) {
          openCashfree(payData, oid, onum);
        } else if (gateway === 'mock' && import.meta.env.DEV) {
          await api.verifyPayment({ gateway: 'mock', order_id: oid });
          toast.success('Development order placed with mock payment');
          handlePaymentSuccess();
        } else {
          throw new Error('Payment gateway is unavailable');
        }
      }
    } catch (err: any) {
      if (isGuest && !import.meta.env.DEV) {
        setTurnstileToken('');
        window.turnstile?.reset();
      }
      const message = err.response?.data?.error || err.message || 'Failed to place order';
      toast.error(message);
      if (placed) {
        // Order exists but payment never started: void it like a dismissed modal.
        // If a payment actually landed concurrently, this shows the success screen.
        await handlePaymentDismiss(placed.oid, placed.gt);
      } else if (err.response?.status === 409 && message.toLowerCase().includes('price')) {
        navigate('/cart');
      } else if (err.response?.status === 409 && message.toLowerCase().includes('coupon')) {
        setCouponCode('');
        setCouponDiscount(0);
        setStep('review');
      } else {
        setStep('review');
      }
    } finally {
      setLoading(false);
      isSubmittingRef.current = false;
    }
  };

  // P1-1: retry payment from payment-pending screen
  const handleRetryPayment = async () => {
    if (checkoutAvailable !== true) {
      toast.error('Checkout is temporarily unavailable. Please try again later.');
      return;
    }
    if (!orderId) return;
    setRetryingPayment(true);
    try {
      const ok = await retryRazorpayPayment(orderId, orderNumber, {
        onSuccess: () => { setStep('success'); setRetryingPayment(false); },
        onDismiss: () => { setRetryingPayment(false); toast('Payment not completed. You can try again or pay from Orders.'); },
        onVerifyFail: () => { setRetryingPayment(false); },
      }, isGuest ? guestToken : undefined);
      if (!ok) {
        toast.error('Payment gateway unavailable. Please try from Orders page.');
        setRetryingPayment(false);
      }
    } catch {
      toast.error('Failed to create payment. Please try from Orders page.');
      setRetryingPayment(false);
    }
  };

  // Fire purchase event exactly once per order.
  useEffect(() => {
    if (step === 'success' && orderId && purchasedItems.length > 0) {
      trackPurchase(
        orderId,
        successData?.total || total,
        purchasedItems.map((i: any) => ({ id: i.product_id || i.id, name: i.name || i.product_name || '', pricePaise: i.price || 0, qty: i.quantity || 1 }))
      );
    }
  }, [step, orderId, purchasedItems.length]);

  if (isGuest && guestCheckoutEnabled === true && !turnstileSiteKey && !import.meta.env.DEV) {
    return <div className="max-w-xl mx-auto px-4 py-16 text-center"><AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" /><h2 className="mt-4 text-xl font-bold">Guest checkout is temporarily unavailable</h2><p className="mt-2 text-gray-600">Please sign in with Google to continue securely.</p><Link to="/login?redirect=/checkout" className="btn-primary mt-6 inline-block">Sign in</Link></div>;
  }
  if (isGuest && guestCheckoutEnabled === null) {
    return <div className="min-h-[50vh] flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;
  }
  if (isGuest && guestCheckoutEnabled === false) {
    return <Navigate to="/login?redirect=/checkout" replace />;
  }

  if (isAuth && !serverCartLoaded && activeCart.length === 0) {
    return <div className="min-h-[50vh] flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;
  }
  // Redirect to cart if empty (direct URL access) -- works for both guest and authed
  if (activeCart.length === 0 && !orderId && step !== 'success' && step !== 'payment-pending' && step !== 'payment') {
    return <Navigate to="/cart" />;
  }

  const stepNum = step === 'address' ? 1 : step === 'review' ? 2 : step === 'payment' ? 3 : 4;

  return (
    <div className="max-w-7xl mx-auto px-4 py-6">
      <Helmet><title>Checkout - {STORE_NAME}</title><meta name="description" content="Complete your purchase" /></Helmet>
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-sm text-gray-500 mb-6">
        <Link to="/" className="hover:text-primary-600 flex items-center gap-1">
          <Home className="w-3.5 h-3.5" /> Home
        </Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <Link to="/cart" className="hover:text-primary-600">Cart</Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-gray-900 font-medium">Checkout</span>
      </nav>

      {checkoutAvailable !== true && step !== 'success' && (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="status">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">Checkout is temporarily unavailable</p>
            <p className="mt-1 text-amber-800">You can continue browsing and keep items in your cart. Please try checkout again later.</p>
          </div>
        </div>
      )}

      {/* Progress Steps */}
      {step !== 'success' && step !== 'payment-pending' && (
        <div className="flex items-center justify-center gap-4 mb-8">
          {[
            { step: 1, label: 'Shipping' },
            { step: 2, label: 'Review' },
            { step: 3, label: 'Payment' },
          ].map((s, i) => (
            <div key={s.step} className="flex items-center gap-2">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all
                ${s.step < stepNum ? 'bg-green-500 text-white' : s.step === stepNum ? 'bg-primary-600 text-white ring-4 ring-primary-100' : 'bg-gray-200 text-gray-500'}`}>
                {s.step < stepNum ? '✓' : s.step}
              </div>
              <span className={`text-sm font-medium ${s.step === stepNum ? 'text-primary-600' : s.step < stepNum ? 'text-green-600' : 'text-gray-400'}`}>
                {s.label}
              </span>
              {i < 2 && <div className={`w-12 h-0.5 ${s.step < stepNum ? 'bg-green-500' : 'bg-gray-200'}`} />}
            </div>
          ))}
        </div>
      )}

      {/* SUCCESS */}
      {step === 'success' && (
        <div className="max-w-lg mx-auto text-center py-16">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle className="w-10 h-10 text-green-600" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Order Placed Successfully!</h2>
          <p className="text-gray-500 mb-2">Your order <span className="font-semibold text-primary-600">#{orderNumber}</span> has been placed.</p>
          {paymentPlan === 'partial' && successData && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-left mx-auto max-w-xs mb-4 mt-4">
              <p className="font-medium text-amber-800 mb-1">Payment Breakdown</p>
              <p className="text-amber-700">Paid now: ₹{((successData.advance_amount || advanceAmount) / 100).toLocaleString('en-IN')}</p>
              <p className="text-amber-700">Due on delivery: ₹{((successData.cod_amount || codAmount) / 100).toLocaleString('en-IN')}</p>
            </div>
          )}
          <p className="text-sm text-gray-400 mb-4">You'll receive an SMS update on {addr.phone}</p>
          {isGuest && (
            <div className="bg-primary-50 border border-primary-200 rounded-xl p-4 text-sm text-left mx-auto max-w-sm mb-6">
              <p className="font-semibold text-primary-800 mb-1">📋 Save this to track your order</p>
              <p className="text-primary-700">Order number: <span className="font-mono font-bold">{orderNumber}</span></p>
              <p className="text-primary-700">Phone: <span className="font-mono font-bold">{addr.phone}</span></p>
              <Link to="/track" className="inline-block mt-2 text-primary-600 font-semibold underline hover:text-primary-800">
                Track your order →
              </Link>
            </div>
          )}
          <div className="flex gap-3 justify-center">
            {isAuth ? (
              <button onClick={() => navigate('/orders')} className="btn-primary">View My Orders</button>
            ) : (
              <button onClick={() => navigate('/track')} className="btn-primary">Track Order</button>
            )}
            <button onClick={() => navigate('/')} className="btn-secondary">Continue Shopping</button>
          </div>
        </div>
      )}

      {/* P1-1: PAYMENT PENDING */}
      {step === 'payment-pending' && (
        <div className="max-w-lg mx-auto text-center py-16">
          <div className="w-20 h-20 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <AlertTriangle className="w-10 h-10 text-amber-600" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Payment Pending</h2>
          <p className="text-gray-500 mb-2">
            Your order <span className="font-semibold text-primary-600">#{orderNumber}</span> has been created, but payment was not completed.
          </p>
          <p className="text-sm text-gray-400 mb-8">Complete the payment now or pay later from your Orders page.</p>
          <div className="flex gap-3 justify-center">
            <button onClick={handleRetryPayment} disabled={retryingPayment || checkoutAvailable !== true} className="btn-primary flex items-center gap-2">
              {retryingPayment ? <><Loader2 className="w-4 h-4 animate-spin" /> Processing...</> : <><CreditCard className="w-4 h-4" /> Complete Payment</>}
            </button>
            {isAuth ? (
              <button onClick={() => navigate('/orders')} className="btn-secondary">View Orders</button>
            ) : (
              <button onClick={() => navigate('/track')} className="btn-secondary">Track Order</button>
            )}
          </div>
        </div>
      )}

      {/* ADDRESS / REVIEW / PAYMENT */}
      {(step === 'address' || step === 'review' || step === 'payment') && (
        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            {/* Guest notice */}
            {isGuest && step === 'address' && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-sm text-blue-700 mb-4 flex items-center gap-2">
                <Shield className="w-4 h-4 shrink-0" />
                <span>Checking out as guest. <Link to="/login" className="font-semibold underline">Login</Link> to save your order history.</span>
              </div>
            )}

            {/* ADDRESS */}
            {step === 'address' && (
              <form onSubmit={handleAddressSubmit} className="card p-6">
                <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2 mb-6">
                  <MapPin className="w-5 h-5 text-primary-600" /> Shipping Address
                </h2>
                {!isGuest && (
                  <div className="mb-5 rounded-xl border border-gray-200 bg-gray-50 p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-gray-900">Saved addresses</p>
                        <p className="text-xs text-gray-500">Select one for this order or edit it below · {savedAddresses.length}/{MAX_SAVED_ADDRESSES} saved</p>
                      </div>
                      {savedAddresses.length < MAX_SAVED_ADDRESSES && (
                        <button type="button" onClick={startNewAddress} className="shrink-0 text-sm font-semibold text-primary-600 hover:underline">+ Add new</button>
                      )}
                    </div>
                    {savedAddresses.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-gray-300 bg-white p-3 text-sm text-gray-500">No saved address yet. Enter one below and select “Save new address”.</p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {savedAddresses.map((saved: any) => (
                          <div key={saved.id} className={`rounded-xl border bg-white p-3 ${selectedAddressId === saved.id ? 'border-primary-500 ring-1 ring-primary-200' : 'border-gray-200'}`}>
                            <button type="button" aria-label={`Deliver to ${saved.name}`} onClick={() => selectSavedAddress(saved)} className="w-full text-left">
                              <div className="flex items-start gap-2">
                                <span className={`mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 ${selectedAddressId === saved.id ? 'border-primary-600 bg-primary-600 ring-2 ring-primary-100' : 'border-gray-300'}`} />
                                <span className="min-w-0">
                                  <span className="block text-sm font-semibold text-gray-900">{saved.name}{saved.is_default && <span className="ml-2 text-[10px] uppercase text-primary-700">default</span>}</span>
                                  <span className="mt-0.5 block text-xs text-gray-600">{saved.line1}{saved.line2 ? `, ${saved.line2}` : ''}, {saved.city}, {saved.state} - {saved.pincode}</span>
                                  <span className="mt-1 block text-xs text-gray-500">{saved.phone}</span>
                                </span>
                              </div>
                            </button>
                            <div className="mt-3 flex gap-3 border-t border-gray-100 pt-2 text-xs font-semibold">
                              <button type="button" aria-label={`Edit ${saved.name} address`} onClick={() => selectSavedAddress(saved, true)} className="text-primary-600 hover:underline">Edit</button>
                              {!saved.is_default && <button type="button" aria-label={`Make ${saved.name} default`} onClick={() => makeDefaultAddress(saved.id)} className="text-gray-600 hover:text-primary-600 hover:underline">Make default</button>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div className="space-y-4">
                  <div>
                    <label htmlFor="checkout-name" className="block text-sm font-medium text-gray-700 mb-1">Full Name *</label>
                    <input id="checkout-name" autoComplete="name" className="input-field" placeholder="John Doe" value={addr.name}
                      onChange={(e) => setAddr({ ...addr, name: e.target.value })} required />
                  </div>
                  <div>
                    <label htmlFor="checkout-email" className="block text-sm font-medium text-gray-700 mb-1">Email address <span className="font-normal text-gray-400">(optional)</span></label>
                    <input id="checkout-email" type="email" autoComplete="email" className="input-field" placeholder="you@example.com" value={addr.email}
                      onChange={(e) => setAddr({ ...addr, email: e.target.value.trim() })} />
                    <p className="mt-1 text-xs text-gray-400">Used for order confirmation and delivery updates.</p>
                  </div>
                  <div>
                    <label htmlFor="checkout-address-line1" className="block text-sm font-medium text-gray-700 mb-1">Address Line 1 *</label>
                    <input id="checkout-address-line1" autoComplete="address-line1" className="input-field" placeholder="House/Flat No., Street Name" value={addr.line1}
                      onChange={(e) => setAddr({ ...addr, line1: e.target.value })} required />
                  </div>
                  <div>
                    <label htmlFor="checkout-address-line2" className="block text-sm font-medium text-gray-700 mb-1">Address Line 2</label>
                    <input id="checkout-address-line2" autoComplete="address-line2" className="input-field" placeholder="Landmark, Area (Optional)" value={addr.line2}
                      onChange={(e) => setAddr({ ...addr, line2: e.target.value })} />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="checkout-city" className="block text-sm font-medium text-gray-700 mb-1">City *</label>
                      <input id="checkout-city" autoComplete="address-level2" className="input-field" placeholder="City" value={addr.city}
                        onChange={(e) => setAddr({ ...addr, city: e.target.value })} required />
                    </div>
                    <div>
                      <label htmlFor="checkout-state" className="block text-sm font-medium text-gray-700 mb-1">State *</label>
                      <input id="checkout-state" autoComplete="address-level1" className="input-field" placeholder="State" value={addr.state}
                        onChange={(e) => setAddr({ ...addr, state: e.target.value })} required />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="checkout-pincode" className="block text-sm font-medium text-gray-700 mb-1">Pincode *</label>
                      <input id="checkout-pincode" autoComplete="postal-code" className="input-field" placeholder="6-digit pincode" value={addr.pincode}
                        onChange={(e) => setAddr({ ...addr, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                        inputMode="numeric" required />
                    </div>
                    <div>
                      <label htmlFor="checkout-phone" className="block text-sm font-medium text-gray-700 mb-1">Phone *</label>
                      <input id="checkout-phone" autoComplete="tel" className="input-field" placeholder="10-digit phone number" value={addr.phone}
                        onChange={(e) => setAddr({ ...addr, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                        inputMode="numeric" required />
                    </div>
                  </div>
                </div>
                {!isGuest && (
                  <div className="sticky bottom-20 z-30 mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-blue-100 bg-blue-50 p-3 shadow-sm sm:static sm:shadow-none">
                    <button type="button" onClick={saveCurrentAddress} disabled={savingAddress || (!selectedAddressId && savedAddresses.length >= MAX_SAVED_ADDRESSES)} className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-primary-700 shadow-sm ring-1 ring-primary-200 hover:bg-primary-50 disabled:cursor-not-allowed disabled:opacity-50">
                      {savingAddress ? 'Saving…' : selectedAddressId ? 'Save changes to this address' : 'Save new address'}
                    </button>
                    {selectedAddressId && !savedAddresses.find((saved) => saved.id === selectedAddressId)?.is_default && (
                      <button type="button" onClick={() => makeDefaultAddress(selectedAddressId)} className="text-sm font-semibold text-gray-600 hover:text-primary-700 hover:underline">Make default</button>
                    )}
                    <span className="text-xs text-blue-800">The selected address is used for this order. Saving is optional.</span>
                  </div>
                )}
                <button type="submit" disabled={checkingDelivery || checkoutAvailable !== true} className="btn-primary w-full mt-6 flex items-center justify-center gap-2">
                  {checkingDelivery ? <><Loader2 className="w-4 h-4 animate-spin" /> Checking delivery...</> : <>Continue to Review <ChevronRight className="w-4 h-4" /></>}
                </button>
              </form>
            )}

            {/* REVIEW */}
            {(step === 'review' || step === 'payment') && (
              <div className="space-y-4">
                <div className="card p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-bold text-gray-900 flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-green-600" /> Shipping Address
                    </h3>
                    {step === 'review' && (
                      <button onClick={() => setStep('address')} className="text-sm text-primary-600 hover:underline flex items-center gap-1">
                        <ArrowLeft className="w-3.5 h-3.5" /> Edit
                      </button>
                    )}
                  </div>
                  <div className="bg-gray-50 rounded-xl p-4 text-sm text-gray-700 space-y-1">
                    <p className="font-semibold text-gray-900">{addr.name}</p>
                    <p>{addr.line1}{addr.line2 ? `, ${addr.line2}` : ''}</p>
                    <p>{addr.city}, {addr.state} - {addr.pincode}</p>
                    {addr.email && <p className="text-gray-500">✉ {addr.email}</p>}
                    <p className="text-gray-500">📞 {addr.phone}</p>
                  </div>
                </div>

                <div className="card p-5">
                  <h3 className="font-bold text-gray-900 flex items-center gap-2 mb-3">
                    <Package className="w-4 h-4 text-primary-600" /> Order Items ({activeCart.length})
                  </h3>
                  <div className="space-y-3">
                    {activeCart.map((item) => (
                      <div key={`${item.product_id}:${item.variant_id || 'base'}`} className="flex items-center gap-3 bg-gray-50 rounded-xl p-3">
                        <div className="w-14 h-14 bg-white rounded-lg flex items-center justify-center shrink-0 border">
                          {item.image ? (
                            <img src={item.image} alt="" className="w-full h-full object-cover rounded-lg" />
                          ) : (
                            <Package className="w-6 h-6 text-gray-300" />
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

                {step === 'review' && (
                  <>
                    {/* Coupon */}
                    <div className="card p-5">
                      <h3 className="font-bold text-gray-900 text-sm mb-3">Have a coupon?</h3>
                      {couponCode ? (
                        <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-xl p-3">
                          <Tag className="w-4 h-4 text-green-600 shrink-0" />
                          <span className="text-sm font-semibold text-green-700 flex-1">{couponCode} {couponDiscount > 0 && <span className="text-xs font-normal">(-₹{(couponDiscount/100).toLocaleString('en-IN')})</span>}</span>
                          <button onClick={() => { setCouponCode(''); setCouponDiscount(0); }} className="text-green-600 hover:text-green-800 text-xs font-medium">Remove</button>
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <input className="input-field flex-1 text-sm" placeholder="Enter coupon code" id="checkout-coupon"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const v = (e.target as HTMLInputElement).value.trim().toUpperCase();
                                if (v) validateCheckoutCoupon(v);
                              }
                            }} />
                          <button onClick={() => {
                            const el = document.getElementById('checkout-coupon') as HTMLInputElement;
                            const v = el?.value.trim().toUpperCase();
                            if (v) { validateCheckoutCoupon(v); el.value = ''; }
                          }} className="btn-primary px-4 text-sm">Apply</button>
                        </div>
                      )}
                    </div>

                    {/* Payment Plan */}
                    <div className="card p-5">
                      <h3 className="font-bold text-gray-900 text-sm mb-3">Payment Method</h3>
                      <div className="space-y-2">
                        <label className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${paymentPlan === 'partial' ? 'border-primary-300 bg-primary-50 ring-1 ring-primary-100' : 'border-gray-200 hover:border-gray-300'}`}>
                          <input type="radio" name="plan" checked={paymentPlan === 'partial'} onChange={() => setPaymentPlan('partial')} className="accent-primary-600" />
                          <div className="flex-1">
                            <p className="text-sm font-medium text-gray-900">Pay ₹{(advanceAmount / 100).toLocaleString('en-IN')} now + ₹{(codAmount / 100).toLocaleString('en-IN')} on delivery</p>
                            <p className="text-xs text-gray-500">Pay {advancePercent}% advance, rest via Cash on Delivery</p>
                          </div>
                        </label>
                        <label className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${paymentPlan === 'full' ? 'border-primary-300 bg-primary-50 ring-1 ring-primary-100' : 'border-gray-200 hover:border-gray-300'}`}>
                          <input type="radio" name="plan" checked={paymentPlan === 'full'} onChange={() => setPaymentPlan('full')} className="accent-primary-600" />
                          <div className="flex-1">
                            <p className="text-sm font-medium text-gray-900">Pay in full online — ₹{(total / 100).toLocaleString('en-IN')}</p>
                            <p className="text-xs text-gray-500">Complete payment now via UPI / Card / Netbanking</p>
                          </div>
                        </label>
                      </div>
                    </div>

                    {isGuest && <div className="card p-4"><p className="text-sm font-semibold text-gray-800 mb-2">Security check</p>{turnstileSiteKey && !import.meta.env.DEV ? <div id="guest-turnstile" /> : <p className="text-xs text-gray-500">Local test verification enabled.</p>}</div>}
                    <button onClick={handlePlaceAndPay} disabled={loading || isSubmittingRef.current || checkoutAvailable !== true || (isGuest && !turnstileToken)}
                      className="btn-primary w-full flex items-center justify-center gap-2 py-4 text-base">
                      {loading ? (
                        <><Loader2 className="w-5 h-5 animate-spin" /> Creating order & opening payment...</>
                      ) : (
                        <><CreditCard className="w-5 h-5" /> Pay ₹{((paymentPlan === 'partial' ? advanceAmount : total) / 100).toLocaleString('en-IN')}{paymentPlan === 'partial' ? ' (Advance)' : ''}</>
                      )}
                    </button>
                  </>
                )}

                {step === 'payment' && (
                  stripePayData ? (
                    <StripePaymentForm
                      clientSecret={stripePayData.client_secret}
                      publishableKey={stripePayData.publishable_key}
                      amount={stripePayData.amount}
                      onSuccess={async (paymentIntentId: string) => {
                        try {
                          const verification = {
                            order_id: orderId,
                            gateway: 'stripe',
                            payment_intent_id: paymentIntentId,
                          };
                          if (isGuest) {
                            await api.guestVerifyPayment({ ...verification, guest_token: guestToken });
                          } else {
                            await api.verifyPayment(verification);
                          }
                          toast.success('🎉 Payment successful! Order confirmed.');
                          setStripePayData(null);
                          handlePaymentSuccess();
                        } catch (error: any) {
                          toast.error(error.response?.data?.error || 'Payment verification failed. Please contact support.');
                          setStripePayData(null);
                          setStep('review');
                        }
                      }}
                      onCancel={() => {
                        setStripePayData(null);
                        handlePaymentDismiss(orderId, isGuest ? guestToken : undefined);
                      }}
                    />
                  ) : (
                    <div className="card p-8 text-center">
                      <Loader2 className="w-8 h-8 animate-spin text-primary-600 mx-auto mb-3" />
                      <p className="text-gray-600 font-medium">Payment window is open...</p>
                      <p className="text-sm text-gray-400 mt-1">Complete the payment in the popup</p>
                    </div>
                  )
                )}
              </div>
            )}
          </div>

          {/* Order Summary Sidebar */}
          <div className="lg:col-span-1">
            <div className="card p-5 sticky top-20 space-y-4">
              <h3 className="font-bold text-lg text-gray-900">Order Summary</h3>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {activeCart.map((item) => (
                  <div key={`${item.product_id}:${item.variant_id || 'base'}`} className="flex items-center justify-between text-sm">
                    <span className="text-gray-600 line-clamp-1 flex-1">{item.name} × {item.quantity}</span>
                    <span className="font-medium ml-2">₹{((item.price * item.quantity) / 100).toLocaleString('en-IN')}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-gray-100 pt-4 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Subtotal</span>
                  <span className="font-medium">₹{(activeTotal / 100).toLocaleString('en-IN')}</span>
                </div>
                {couponDiscount > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-green-600">Discount ({couponCode})</span>
                    <span className="text-green-600 font-medium">-₹{(couponDiscount / 100).toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Shipping</span>
                  <span className={`font-medium ${shippingCost === 0 ? 'text-green-600' : ''}`}>
                    {shippingCost === 0 ? 'FREE' : `₹${(shippingCost / 100).toLocaleString('en-IN')}`}
                  </span>
                </div>
              </div>
              <div className="border-t border-gray-200 pt-3">
                <div className="flex justify-between text-lg font-bold">
                  <span>Total</span>
                  <span className="text-primary-600">₹{(total / 100).toLocaleString('en-IN')}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2">
                {[
                  { icon: Shield, label: 'Gateway Checkout' },
                  { icon: Truck, label: 'Delivery Checked' },
                  { icon: CreditCard, label: 'Amount Confirmed' },
                  { icon: CheckCircle, label: 'Order Tracking' },
                ].map((b) => (
                  <div key={b.label} className="flex items-center gap-1.5 text-xs text-gray-500 bg-gray-50 rounded-lg p-2">
                    <b.icon className="w-3.5 h-3.5 text-primary-600" />
                    <span>{b.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
