export type Role = 'EMPLOYEE' | 'VENDOR' | 'ADMIN';
export interface User { id: number; name: string; role: Role }
export interface Session { token: string; user: User }
export interface Shop { id: number; name: string; description: string }
export interface MenuItem { id: number; name: string; description: string; pricePaise: number; isVeg: boolean; stock: number }
export interface Order {
  id: number;
  status: 'PLACED' | 'PREPARING' | 'READY' | 'PICKED_UP' | 'CANCELLED';
  totalPaise: number;
  pickupCode?: string;
  shopName: string;
  items: { name: string; quantity: number; pricePaise: number }[];
}
