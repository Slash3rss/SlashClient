// Prices as the admin types them ("19,99", "1 000 zł", "€5"), read into grosze or cents.

/** The amount in grosze (cents): an empty field is 0 (not sold), NaN is a text that is not a price. */
export function toMinor(text) {
  const price = text.trim().replace(/^€\s*|\s*(zł|€)$/gi, '');
  if (!price) return text.trim() ? NaN : 0;
  // spaces (also the non-breaking ones a copied price has) only between thousands: "1 5" may be a slip for "1,5"
  if (!/^(\d+|\d{1,3}(\s\d{3})+)([.,]\d{1,2})?$/.test(price)) return NaN;
  return Math.round(Number(price.replace(/\s/g, '').replace(',', '.')) * 100);
}
