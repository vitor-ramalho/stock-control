/** wa.me link with a prefilled message. Returns null when the sales number is not configured. */
export function whatsappUrl(number: string | null | undefined, message: string): string | null {
  const digits = (number ?? '').replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null;
}
