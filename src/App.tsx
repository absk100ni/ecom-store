import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { HelmetProvider } from 'react-helmet-async';

// Layout Components
import AnnouncementBar from './components/layout/AnnouncementBar';
import Header from './components/layout/Header';
import Footer from './components/layout/Footer';
import MobileBottomNav from './components/layout/MobileBottomNav';
import ErrorBoundary from './components/ui/ErrorBoundary';
import BrandLogo from './components/ui/BrandLogo';

// Pages
import HomePage from './pages/HomePage';
import ProductsPage from './pages/ProductsPage';
import ProductDetailPage from './pages/ProductDetailPage';
import CartPage from './pages/CartPage';
import CheckoutPage from './pages/CheckoutPage';
import OrdersPage from './pages/OrdersPage';
import OrderDetailPage from './pages/OrderDetailPage';
import LoginPage from './pages/LoginPage';
import WishlistPage from './pages/WishlistPage';
import ProfilePage from './pages/ProfilePage';
import PrivacyPolicyPage from './pages/PrivacyPolicyPage';
import TermsPage from './pages/TermsPage';
import RefundPolicyPage from './pages/RefundPolicyPage';
import ShippingPolicyPage from './pages/ShippingPolicyPage';
import ContactPage from './pages/ContactPage';
import TrackOrderPage from './pages/TrackOrderPage';
import * as api from './services/api';
import { useStore } from './store/useStore';

// Analytics
import { initAnalytics, trackPageView } from './lib/analytics';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function AnalyticsPageTracker() {
  const location = useLocation();
  useEffect(() => {
    trackPageView(location.pathname);
  }, [location.pathname]);
  return null;
}

function AppLayout() {
  const location = useLocation();
  const isLoginPage = location.pathname === '/login';
  const [maintenance, setMaintenance] = useState<boolean | null>(null);
  const [shippingPricingBannerEnabled, setShippingPricingBannerEnabled] = useState(false);
  const [flagsUnavailable, setFlagsUnavailable] = useState(false);

  useEffect(() => {
    const refresh = () => api.getFeatureFlags()
      .then((response) => {
        setMaintenance(response.data.flags?.website_maintenance === true);
        // Keep the existing feature-flag key for a backwards-compatible rollout;
        // it now controls truthful shipping-pricing promotion rather than free shipping.
        setShippingPricingBannerEnabled(response.data.flags?.free_shipping_banner_enabled === true);
        setFlagsUnavailable(false);
      })
      .catch(() => {
        setMaintenance(null);
        setShippingPricingBannerEnabled(false);
        setFlagsUnavailable(true);
      });
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    initAnalytics();
  }, []);

  // Hydrate the server cart once per session so the header badge is correct on
  // the first page a signed-in customer opens, not only after visiting the cart.
  const isAuth = useStore((state) => state.isAuth);
  useEffect(() => {
    if (!isAuth) return;
    api.getCart()
      .then((response) => useStore.getState().setCart(response.data.cart?.items || [], response.data.total || 0))
      .catch(() => {});
  }, [isAuth]);

  const trackingRoute = location.pathname === '/track';
  if (!trackingRoute && (maintenance === null || flagsUnavailable)) {
    return <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6"><div className="max-w-lg text-center"><BrandLogo className="w-28 h-28 mx-auto mb-5 shadow-[0_0_35px_rgba(34,211,238,0.35)]" eager /><h1 className="text-2xl font-extrabold">We cannot confirm store availability</h1><p className="mt-4 text-slate-300">Please try again shortly. Existing orders can still be tracked.</p><a href="/track" className="mt-6 inline-block text-amber-300 underline">Track an order</a></div></div>;
  }

  if (!trackingRoute && maintenance === true) {
    return <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6"><div className="max-w-lg text-center"><BrandLogo className="w-28 h-28 mx-auto mb-5 shadow-[0_0_35px_rgba(34,211,238,0.35)]" eager /><h1 className="text-3xl font-extrabold">LucubraElec is temporarily under maintenance</h1><p className="mt-4 text-slate-300">We are making improvements. Please check again shortly.</p></div></div>;
  }

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      {!isLoginPage && shippingPricingBannerEnabled && <AnnouncementBar />}
      <Header />
      <ScrollToTop />
      <AnalyticsPageTracker />
      <main className="flex-1 pb-20 lg:pb-0">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/products" element={<ProductsPage />} />
          <Route path="/products/:id" element={<ProductDetailPage showShippingPricing={shippingPricingBannerEnabled} />} />
          {/* Short shareable product link for reels/comments — backend resolves slug or id */}
          <Route path="/p/:id" element={<ProductDetailPage showShippingPricing={shippingPricingBannerEnabled} />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/orders/:id" element={<OrderDetailPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/wishlist" element={<WishlistPage />} />
          <Route path="/account" element={<ProfilePage />} />
          <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/refund-policy" element={<RefundPolicyPage />} />
          <Route path="/shipping-policy" element={<ShippingPolicyPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/track" element={<TrackOrderPage />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
      {!isLoginPage && <Footer showShippingPricing={shippingPricingBannerEnabled} />}
      <MobileBottomNav />
    </div>
  );
}

export default function App() {
  return (
    <HelmetProvider>
      <ErrorBoundary>
        <BrowserRouter>
          <Toaster
            position="top-center"
            toastOptions={{
              duration: 3000,
              style: {
                borderRadius: '12px',
                fontSize: '14px',
                fontWeight: '500',
                padding: '12px 16px',
                boxShadow: '0 10px 40px rgba(0,0,0,0.12)',
              },
              success: {
                iconTheme: { primary: '#0284c7', secondary: '#fff' },
              },
            }}
          />
          <AppLayout />
        </BrowserRouter>
      </ErrorBoundary>
    </HelmetProvider>
  );
}
