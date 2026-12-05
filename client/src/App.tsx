import { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { Role } from './types/auth';
import { AppLayout } from './components/AppLayout';
import { LoadingState } from './components/ui';
import LoginPage from './pages/LoginPage';
import SuperAdminDashboard from './pages/SuperAdminDashboard';
import SuperAdminHospitalsPage from './pages/SuperAdminHospitalsPage';
import SuperAdminAuditPage from './pages/SuperAdminAuditPage';
import DashboardPage from './pages/DashboardPage';
import PatientsPage from './pages/PatientsPage';
import PatientDetailPage from './pages/PatientDetailPage';
import DoctorsPage from './pages/DoctorsPage';
import AppointmentsPage from './pages/AppointmentsPage';
import HospitalAdminPage from './pages/HospitalAdminPage';
import OpdPage from './pages/OpdPage';
import IpdPage from './pages/IpdPage';
import LabPage from './pages/LabPage';
import PharmacyPage from './pages/PharmacyPage';
import InventoryPage from './pages/InventoryPage';
import BillingPage from './pages/BillingPage';
import ReportsPage from './pages/ReportsPage';
import LandingPage from './pages/LandingPage';
import PatientPortalPage from './pages/PatientPortalPage';

function ProtectedRoute({
  children,
  allowedRoles
}: {
  children: ReactNode;
  allowedRoles?: Role[];
}) {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <LoadingState label="Restoring secure session..." />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const fallback = user.role === 'SUPER_ADMIN' ? '/app/super-admin' : '/app/dashboard';
    return <Navigate to={fallback} replace />;
  }
  return <AppLayout>{children}</AppLayout>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/app/super-admin"
        element={
          <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
            <SuperAdminDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/super-admin/hospitals"
        element={
          <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
            <SuperAdminHospitalsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/super-admin/audit"
        element={
          <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
            <SuperAdminAuditPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/portal"
        element={
          <ProtectedRoute allowedRoles={['PATIENT']}>
            <PatientPortalPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/dashboard"
        element={
          <ProtectedRoute
            allowedRoles={[
              'HOSPITAL_ADMIN',
              'DOCTOR',
              'RECEPTIONIST',
              'NURSE',
              'LAB_TECH',
              'PHARMACIST',
              'ACCOUNTANT',
              'INVENTORY_MANAGER',
              'PATIENT'
            ]}
          >
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/patients"
        element={
          <ProtectedRoute
            allowedRoles={['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'LAB_TECH', 'PHARMACIST', 'ACCOUNTANT']}
          >
            <PatientsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/patients/:id"
        element={
          <ProtectedRoute
            allowedRoles={['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'LAB_TECH', 'PHARMACIST', 'ACCOUNTANT', 'PATIENT']}
          >
            <PatientDetailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/appointments"
        element={
          <ProtectedRoute allowedRoles={['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'PATIENT']}>
            <AppointmentsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/opd"
        element={
          <ProtectedRoute allowedRoles={['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'PATIENT']}>
            <OpdPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/ipd"
        element={
          <ProtectedRoute allowedRoles={['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'ACCOUNTANT', 'PATIENT']}>
            <IpdPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/lab"
        element={
          <ProtectedRoute allowedRoles={['HOSPITAL_ADMIN', 'DOCTOR', 'LAB_TECH', 'NURSE', 'PATIENT']}>
            <LabPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/pharmacy"
        element={
          <ProtectedRoute allowedRoles={['HOSPITAL_ADMIN', 'PHARMACIST', 'DOCTOR']}>
            <PharmacyPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/inventory"
        element={
          <ProtectedRoute allowedRoles={['HOSPITAL_ADMIN', 'INVENTORY_MANAGER']}>
            <InventoryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/billing"
        element={
          <ProtectedRoute allowedRoles={['HOSPITAL_ADMIN', 'ACCOUNTANT', 'RECEPTIONIST', 'PATIENT']}>
            <BillingPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/reports"
        element={
          <ProtectedRoute
            allowedRoles={['HOSPITAL_ADMIN', 'ACCOUNTANT', 'DOCTOR', 'LAB_TECH', 'PHARMACIST', 'INVENTORY_MANAGER']}
          >
            <ReportsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/doctors"
        element={
          <ProtectedRoute allowedRoles={['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'PATIENT']}>
            <DoctorsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/app/admin/hospital"
        element={
          <ProtectedRoute allowedRoles={['HOSPITAL_ADMIN']}>
            <HospitalAdminPage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
