/** Ready when Montserrat can be printed, in every weight and with the rupee sign. A failure only means a plainer font. */
export const loadInvoiceFont = () =>
  Promise.all([500, 600, 700].map((weight) => document.fonts.load(`${weight} 11px "Montserrat Variable"`, 'A1₹'))).catch(() => [])
