export type BarPosProduct = {
  id: string;
  name: string;
  code?: string | null;
  category: string;
  priceCents: number;
  taxRate: number;
  icon: string;
  description: string;
  stock: string;
};

export type BarPosOrderItem = {
  id: string;
  productId?: string | null;
  name: string;
  note: string;
  quantity: number;
  priceCents: number;
  lineGrossCents: number;
  taxRate: number;
  icon: string;
};

export type BarPosTable = {
  id: string;
  name: string;
  area: "Salon" | "Teras" | "VIP Lounge" | "Bar";
  status: "Boş" | "Dolu" | "Rezerve" | "Hesap Bekliyor";
  capacity: number;
  x: number;
  y: number;
  totalCents: number;
};

export type BarPosRoom = {
  id: string;
  label: string;
  guest: string;
  status: string;
  checkIn: string;
  checkOut: string;
};

export type BarPosSummary = {
  todaySalesCents: number;
  openChecks: number;
  averageCheckCents: number;
  totalChecks: number;
};

export type BarPosShellLanguage = "de" | "en" | "tr";

export type BarPosData = {
  hotelName: string;
  staffName: string;
  currency: string;
  timezone: string;
  language: BarPosShellLanguage;
  products: BarPosProduct[];
  orderItems: BarPosOrderItem[];
  tables: BarPosTable[];
  rooms: BarPosRoom[];
  summary: BarPosSummary;
  firstOpenCheckId?: string | null;
  firstOutletId?: string | null;
};
