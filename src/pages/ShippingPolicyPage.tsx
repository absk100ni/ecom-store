import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { Home, ChevronRight } from 'lucide-react';
import { BUSINESS } from '../config/business';

export default function ShippingPolicyPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <Helmet>
        <title>Shipping Policy - LucubraElec</title>
        <meta name="description" content="Shipping policy covering delivery timelines, charges, tracking, and COD availability." />
      </Helmet>

      <nav className="flex items-center gap-2 text-sm text-gray-500 mb-6">
        <Link to="/" className="hover:text-primary-600 flex items-center gap-1"><Home className="w-3.5 h-3.5" /> Home</Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-gray-900 font-medium">Shipping Policy</span>
      </nav>

      <article className="prose prose-gray max-w-none">
        <h1>Shipping Policy</h1>
        <p className="text-sm text-gray-500">Last updated: November 2026</p>

        <h2>1. Order Preparation</h2>
        <p>Orders are prepared after the required online payment is confirmed. Dispatch timing depends on stock verification, packaging, and courier acceptance. The order page will show the confirmed status as it becomes available.</p>

        <h2>2. Delivery Estimates</h2>
        <p>Delivery availability and estimates come from the courier service for the destination pincode and parcel details. Any estimate shown during checkout or tracking is not a guaranteed delivery date and may change after courier assignment.</p>

        <h2>3. Shipping Charges</h2>
        <ul>
          <li>Orders with a merchandise value up to and including ₹999 have a flat shipping charge of <strong>₹89</strong>.</li>
          <li>Orders with a merchandise value above ₹999 have a shipping charge equal to <strong>10% of the merchandise value</strong>.</li>
          <li>The merchandise value is calculated after coupon discounts. The exact shipping charge is shown before payment.</li>
        </ul>

        <h2>4. Cash on Delivery (COD) & Partial Payment</h2>
        <p>For partial-payment orders, the online payment is always at least the full shipping charge. A product may require a higher advance, which will be shown before confirmation. The remaining balance is collected on delivery. Customers may instead choose full prepaid payment for the entire order total.</p>

        <h2>5. Tracking Your Order</h2>
        <p>Once shipped, you can track your order from <strong>My Orders → Order Details</strong>. The AWB number and courier partner link will be available once the shipment is dispatched.</p>

        <h2>6. Undelivered Packages</h2>
        <p>Delivery attempts and return-to-origin handling depend on the assigned courier. Contact support using the order number if tracking shows an unsuccessful delivery.</p>

        <h2>7. Contact</h2>
        <p>For shipping queries: <a href={`mailto:${BUSINESS.supportEmail}`}>{BUSINESS.supportEmail}</a> | {BUSINESS.supportPhone}</p>
      </article>
    </div>
  );
}
