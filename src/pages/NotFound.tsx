import { useLocation } from "react-router-dom";
import { useEffect } from "react";
import NoIndex from "@/components/NoIndex";
import SeoHead from "@/components/SeoHead";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <main id="main" tabIndex={-1} className="flex min-h-screen items-center justify-center bg-muted">
      <NoIndex />
      <SeoHead title="Page not found | Electrifying the US" />
      <div className="text-center">
        <h1 className="mb-4 text-4xl font-bold">404</h1>
        <p className="mb-4 text-xl text-muted-foreground">Oops! Page not found</p>
        <a href="/" className="text-primary underline hover:text-primary/90">
          Return to Home
        </a>
      </div>
    </main>
  );
};

export default NotFound;
