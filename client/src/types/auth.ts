export type Role =
  | 'SUPER_ADMIN'
  | 'HOSPITAL_ADMIN'
  | 'DOCTOR'
  | 'RECEPTIONIST'
  | 'NURSE'
  | 'LAB_TECH'
  | 'PHARMACIST'
  | 'ACCOUNTANT'
  | 'INVENTORY_MANAGER'
  | 'PATIENT';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  hospitalId: string | null;
  doctorId: string | null;
  patientId: string | null;
  patientUhid?: string | null;
}

export interface AuthHospital {
  id: string;
  name: string;
  code: string;
  status?: 'ACTIVE' | 'SUSPENDED';
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta?: PaginationMeta;
}

export interface ApiErrorPayload {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
