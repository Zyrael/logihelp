export type Role = 'admin' | 'logist';
export type TripStatus = 'draft' | 'issued' | 'done';
export type Visit = 'pending' | 'visited' | 'problem';

export interface SupplierFields {
  name: string;
  url: string | null;
  address: string | null;
  contacts: string | null;
  additionalData: string | null;
}

export interface Supplier extends SupplierFields {
  id: number;
}

export interface SupplierVisit {
  tripId: number;
  date: string;
  driver: string;
  task: string;
  visit: Visit;
  driverComment: string;
}

export interface SupplierDetails extends Supplier {
  visits: SupplierVisit[];
}

export interface Stop extends SupplierFields {
  id: number;
  supplierId: number;
  task: string;
  visit: Visit;
  driverComment: string;
  visitedAt: string | null;
  supplierDeleted: boolean;
}

export interface TripSummary {
  id: number;
  date: string;
  title: string;
  driver: string;
  status: TripStatus;
  isTemplate: boolean;
  stopCount: number;
  visitedCount: number;
  problemCount: number;
}

export interface Trip {
  id: number;
  date: string;
  title: string;
  driver: string;
  comment: string;
  status: TripStatus;
  isTemplate: boolean;
  version: number;
  shareExpiresAt: string | null;
  stops: Stop[];
}

export interface SharedTrip {
  id: number;
  date: string;
  title: string;
  driver: string;
  comment: string;
  status: TripStatus;
  stops: Omit<Stop, 'supplierId' | 'supplierDeleted'>[];
}

export interface Me {
  id: number;
  username: string;
  role: Role;
}
