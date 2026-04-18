import { useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
    const t = setTimeout(() => navigate("/", { replace: true }), 2000);
    return () => clearTimeout(t);
  }, [location.pathname, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="text-center space-y-3">
        <h1 className="text-4xl font-bold text-foreground">404</h1>
        <p className="text-sm text-muted-foreground">Page introuvable — redirection en cours…</p>
        <div className="w-5 h-5 mx-auto border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
      </div>
    </div>
  );
};

export default NotFound;
