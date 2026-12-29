export type Role = 'EMPLOYEE' | 'VENDOR' | 'ADMIN';
export interface User { id: number; name: string; role: Role }
export interface Session { token: string; user: User }
export interface Shop {
  id: number; name: string; description: string; address: string;
  rating: number; avgPrice: number; imageUrl?: string | null;
}
export interface MenuItem {
  id: number; name: string; description: string; pricePaise: number; isVeg: boolean; stock: number;
  imageUrl: string | null; rating: number; reviewCount: number; customisable: boolean;
  isAvailable: boolean;
}
export interface ApiOrder {
  id: number;
  status: 'AWAITING_PAYMENT' | 'PLACED' | 'PREPARING' | 'READY' | 'PICKED_UP' | 'CANCELLED';
  paymentMethod: 'ONLINE' | 'AT_PICKUP' | 'LEGACY';
  paymentStatus: 'UNPAID' | 'PAID';
  totalPaise: number;
  pickupCode?: string;
  createdAt: string;
  shopId: number;
  shopName: string;
  canCancel: boolean;
  cancelSeconds: number;
  queuePosition: number;
  items: { name: string; quantity: number; pricePaise: number }[];
}
