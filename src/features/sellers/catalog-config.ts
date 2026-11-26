export const sellerMarkets = {
  CO: { name: "Colombia", currency: "COP" },
  MX: { name: "México", currency: "MXN" },
  PE: { name: "Perú", currency: "PEN" },
  CL: { name: "Chile", currency: "CLP" },
  AR: { name: "Argentina", currency: "ARS" },
  EC: { name: "Ecuador", currency: "USD" },
  US: { name: "Estados Unidos", currency: "USD" },
  ES: { name: "España", currency: "EUR" },
  BO: { name: "Bolivia", currency: "BOB" },
  BR: { name: "Brasil", currency: "BRL" },
  CR: { name: "Costa Rica", currency: "CRC" },
  DO: { name: "República Dominicana", currency: "DOP" },
  GT: { name: "Guatemala", currency: "GTQ" },
  PA: { name: "Panamá", currency: "USD" },
  PY: { name: "Paraguay", currency: "PYG" },
  UY: { name: "Uruguay", currency: "UYU" },
  VE: { name: "Venezuela", currency: "VES" },
} as const;

export const catalogUnits = {
  unit: { label: "Unidad", measurementType: "COUNT" },
  kg: { label: "Kilogramo (kg)", measurementType: "MASS" },
  g: { label: "Gramo (g)", measurementType: "MASS" },
  lb: { label: "Libra (lb)", measurementType: "MASS" },
  l: { label: "Litro (L)", measurementType: "VOLUME" },
  ml: { label: "Mililitro (mL)", measurementType: "VOLUME" },
} as const;

export const catalogImageLimits = {
  count: 3,
  bytes: 2 * 1024 * 1024,
  mimeTypes: ["image/jpeg", "image/png", "image/webp"],
} as const;
