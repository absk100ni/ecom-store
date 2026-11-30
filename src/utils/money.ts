export function formatPaise(amountPaise: number): string {
  const amount = Number.isFinite(amountPaise) ? amountPaise : 0;
  const hasPaise = Math.abs(Math.round(amount)) % 100 !== 0;
  return (amount / 100).toLocaleString('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  });
}
