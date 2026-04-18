/**
 * App — Point d'entrée principal PABX Étoile Bleue
 */

import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, HashRouter, Route, Routes, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { AgoraProvider } from "@/contexts/AgoraContext";
import { GlobalIncomingCallsTerminal } from "@/components/dashboard/GlobalIncomingCallsTerminal";
import { SipProvider } from "@/contexts/SipContext";

import { SetupWizard } from "@/components/setup/SetupWizard";
import { useState } from "react";
import Index from "./pages/Index.tsx";
import Login from "./pages/Login.tsx";
import ResetPassword from "./pages/ResetPassword.tsx";
import ForcePasswordChange from "./pages/ForcePasswordChange.tsx";
import NotFound from "./pages/NotFound.tsx";
import PrivacyPolicy from "./pages/PrivacyPolicy.tsx";
import TermsOfService from "./pages/TermsOfService.tsx";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

/** Error boundary to recover from HMR / transient React errors */
class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: Error) {
    console.error("[AppErrorBoundary]", error.message);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen flex flex-col items-center justify-center bg-background gap-4">
          <p className="text-foreground text-sm">Une erreur est survenue.</p>
          <button
            onClick={() => {
              this.setState({ hasError: false });
              window.location.reload();
            }}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium"
          >
            Recharger
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading, mustChangePassword } = useAuth();
  const [setupDone, setSetupDone] = useState(() => localStorage.getItem("pabx-setup-complete") === "1");

  if (loading) return (
    <div className="h-screen w-screen flex items-center justify-center bg-background">
      <div className="w-5 h-5 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
    </div>
  );
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (mustChangePassword) return <ForcePasswordChange />;

  if (!setupDone) {
    return (
      <SetupWizard
        onComplete={() => {
          localStorage.setItem("pabx-setup-complete", "1");
          setSetupDone(true);
        }}
      />
    );
  }

  return (
    <>
      <GlobalIncomingCallsTerminal />
      {children}
    </>
  );
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return (
    <div className="h-screen w-screen flex items-center justify-center bg-[hsl(0,0%,4%)]">
      <div className="w-5 h-5 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
    </div>
  );
  if (isAuthenticated) return <Navigate to="/" replace />;
  return <>{children}</>;
}

const isElectron = window.location.protocol === "file:";
const AppRouter = isElectron ? HashRouter : BrowserRouter;

const App = () => (
  <AppErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <SipProvider>
          <AgoraProvider>
            <TooltipProvider>
              <Toaster />
              <Sonner />
              <AppRouter>
                <Routes>
                  <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
                  <Route path="/reset-password" element={<ResetPassword />} />
                  <Route path="/privacy" element={<PrivacyPolicy />} />
                  <Route path="/terms" element={<TermsOfService />} />
                  <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </AppRouter>
            </TooltipProvider>
          </AgoraProvider>
          </SipProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </AppErrorBoundary>
);

export default App;
