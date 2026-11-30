import axios from 'axios';
import { normalizeApiError } from '../utils/errorMessage';

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';
const api = axios.create({ baseURL: API_BASE, timeout: 15000, headers: { 'Content-Type': 'application/json' } });

api.interceptors.request.use((c) => {
  const token = localStorage.getItem('token');
  if (token) c.headers.Authorization = `Bearer ${token}`;
  return c;
});

// Auto-logout on 401: a stale/expired token otherwise leaves the app thinking
// it's logged in while every authed request silently fails.
api.interceptors.response.use(
  (r) => r,
  (error) => {
    if (error.response?.status === 401 && localStorage.getItem('token')) {
      error.hadAuthToken = true;
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname)}`;
      }
    }
    return Promise.reject(normalizeApiError(error));
  }
);

// Runtime
export const getFeatureFlags = () => api.get('/feature-flags');
export const getCheckoutStatus = () => api.get('/checkout/status');

// Auth
export const sendOTP = (phone: string) => api.post('/auth/send-otp', { phone });
export const verifyOTP = (phone: string, code: string) => api.post('/auth/verify-otp', { phone, code });
export const googleLogin = (id_token: string) => api.post('/auth/google', { id_token });

// Products
export const getProducts = (params?: any) => api.get('/products', { params });
export const getProduct = (id: string) => api.get(`/products/${id}`);
export const getCategories = () => api.get('/categories');
export const getSearchSuggestions = (q: string) => api.get('/search/suggest', { params: { q } });
export const getCategoryTree = () => api.get('/categories/tree');

// Cart
export const getCart = () => api.get('/cart');
export const addToCart = (productId: string, quantity: number, variantId?: string) =>
  api.post('/cart/add', { product_id: productId, quantity, variant_id: variantId });
export const updateCartQty = (productId: string, quantity: number, variantId?: string) =>
  api.put(`/cart/item/${productId}`, { quantity, variant_id: variantId || '' });
export const removeFromCart = (productId: string, variantId?: string) =>
  api.delete(`/cart/item/${productId}`, { params: variantId ? { variant_id: variantId } : undefined });
export const clearCart = () => api.delete('/cart');
export const applyCoupon = (code: string, subtotal: number) => api.post('/coupons/validate', { code, subtotal });

// Orders
export const createOrder = (data: any, idempotencyKey: string) => api.post('/orders', data, { headers: { 'Idempotency-Key': idempotencyKey } });
export const abandonOrder = (id: string) => api.post(`/orders/${id}/abandon`);
export const getOrders = () => api.get('/orders');
export const getOrder = (id: string) => api.get(`/orders/${id}`);
export const getOrderTracking = (id: string) => api.get(`/orders/${id}/tracking`);
export const cancelOrder = (id: string, reason: string) => api.post(`/orders/${id}/cancel`, { reason });

// Payments
export const createPayment = (orderId: string) => api.post('/payment/create', { order_id: orderId });
export const verifyPayment = (data: any) => api.post('/payment/verify', data);

// Shipping
export const checkServiceability = (pincode: string, params?: { product_id?: string; variant_id?: string; quantity?: number }) => api.get(`/shipping/serviceability/${pincode}`, { params });
export const trackShipment = (orderId: string) => api.get(`/shipping/track/${orderId}`);

// User
export const getProfile = () => api.get('/user');
export const updateProfile = (data: any) => api.put('/user', data);
export const linkPhone = (phone: string) => api.post('/users/me/link-phone', { phone });
export const verifyPhone = (phone: string, otp: string) => api.post('/users/me/verify-phone', { phone, otp });

// Addresses
export const getAddresses = () => api.get('/user/addresses');
export const addAddress = (data: any) => api.post('/user/addresses', data);
export const updateAddress = (id: string, data: any) => api.put(`/user/addresses/${id}`, data);
export const deleteAddress = (id: string) => api.delete(`/user/addresses/${id}`);
export const setDefaultAddress = (id: string) => api.put(`/user/addresses/${id}/default`);

// Wishlist
export const getWishlist = () => api.get('/wishlist');
export const addToWishlist = (productId: string) => api.post('/wishlist', { product_id: productId });
export const removeFromWishlist = (productId: string) => api.delete(`/wishlist/${productId}`);
export const checkWishlist = (productId: string) => api.get(`/wishlist/check/${productId}`);

// Reviews
export const getProductReviews = (productId: string, params?: any) => api.get(`/reviews/product/${productId}`, { params });
export const getMyReviews = () => api.get('/reviews/my-reviews');
export const createReview = (productId: string, data: any) => api.post('/reviews', { product_id: productId, ...data });
export const updateReview = (id: string, data: any) => api.put(`/reviews/${id}`, data);
export const deleteReview = (id: string) => api.delete(`/reviews/${id}`);

// Returns
export const createReturnRequest = (orderId: string, data: any) => api.post(`/orders/${orderId}/return`, data);
export const getReturnRequest = (orderId: string) => api.get(`/orders/${orderId}/return`);
export const getInvoiceHtml = (orderId: string) => api.get(`/orders/${orderId}/invoice`, { responseType: 'text' });
export const getCreditNoteHtml = (orderId: string, number: string) => api.get(`/orders/${orderId}/credit-notes/${encodeURIComponent(number)}`, { responseType: 'text' });

// Contact
export const submitContact = (data: any) => api.post('/contact', data);

// Guest checkout
export const guestCreateOrder = (data: any, idempotencyKey: string) => api.post('/guest/orders', data, { headers: { 'Idempotency-Key': idempotencyKey } });
export const guestCreatePayment = (orderId: string, guestToken: string) => api.post('/guest/payment/create', { order_id: orderId, guest_token: guestToken });
export const guestVerifyPayment = (data: any) => api.post('/guest/payment/verify', data);
export const guestAbandonOrder = (orderId: string, guestToken: string) => api.post(`/guest/orders/${orderId}/abandon`, { guest_token: guestToken });
export const guestCancelOrder = (orderId: string, guestToken: string, reason: string) => api.post(`/guest/orders/${orderId}/cancel`, { guest_token: guestToken, reason });
export const guestCreateReturn = (orderId: string, guestToken: string, data: any) => api.post(`/guest/orders/${orderId}/return`, { ...data, guest_token: guestToken });
export const guestGetInvoiceHtml = (orderId: string, guestToken: string) => api.get(`/guest/orders/${orderId}/invoice`, { headers: { 'X-Guest-Token': guestToken }, responseType: 'text' });
export const guestGetCreditNoteHtml = (orderId: string, number: string, guestToken: string) => api.get(`/guest/orders/${orderId}/credit-notes/${encodeURIComponent(number)}`, { headers: { 'X-Guest-Token': guestToken }, responseType: 'text' });
export const guestTrackOrder = (orderNumber: string, phone: string) => api.get('/guest/orders/track', { params: { order_number: orderNumber, phone } });

export default api;
