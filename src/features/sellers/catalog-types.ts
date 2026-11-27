export type SellerBusiness = {
  id: string;
  name: string;
  defaultCurrencyCode: string;
  role: "OWNER" | "ADMIN" | "STAFF";
};

export type CatalogProduct = {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  category: string | null;
  brand: string | null;
  baseUnit: string;
  currentPrice: {
    unitPrice: string;
    currencyCode: string;
    packageUnit: string;
    packageQuantity: string;
  } | null;
  availability: "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK" | "DISCONTINUED" | "UNKNOWN";
  images: { id: string }[];
};
