import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { Header } from "./components/header/Header";
import { Hero } from "./components/blockMain/Hero";
import { Approach } from "./components/blockMain/Approach";
import { Work } from "./components/blockMain/Work";
import { Services } from "./components/blockMain/Services";
import { LetsTalk } from "./components/blockMain/LetsTalk";
import { Contact } from "./components/contact/Contact";
import { Footer } from "./components/footer/Footer";

function ScrollToHash() {
  const location = useLocation();
  useEffect(() => {
    const hash = window.location.hash;
    if (window.location.pathname !== "/" || !hash) return;
    const timer = window.setTimeout(() => {
      document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
    }, 100);
    return () => window.clearTimeout(timer);
  }, [location.pathname, location.hash]);
  return null;
}

function HomePage() {
  return (
    <main>
      <Hero />
      <Approach />
      <Work />
      <Services />
      <LetsTalk />
    </main>
  );
}

const AdminArea = lazy(() =>
  import("./components/admin/AdminArea").then((module) => ({ default: module.AdminArea })),
);

function Site() {
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const saved = localStorage.getItem("sap-theme");
      if (saved === "dark" || saved === "light") return saved === "dark";
    } catch {
      /* Use the device preference when storage is unavailable. */
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  useEffect(() => {
    try {
      localStorage.setItem("sap-theme", darkMode ? "dark" : "light");
    } catch {
      /* The toggle still works for this session. */
    }
  }, [darkMode]);
  const location = useLocation();
  const pageHash =
    location.search === "?estimate"
      ? "#estimate"
      : location.pathname === "/formulaire"
        ? "#contact"
        : location.hash;
  const contactPage = location.pathname === "/formulaire";
  useEffect(() => {
    if (contactPage)
      requestAnimationFrame(() =>
        document.getElementById("contact-heading")?.focus({ preventScroll: true }),
      );
  }, [contactPage]);

  return (
    <div data-theme={darkMode ? "dark" : "light"} className="site-shell">
      <ScrollToHash />
      <Header
        key={location.pathname + pageHash}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((value) => !value)}
        pageHash={pageHash}
      />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route
          path="/formulaire"
          element={<Contact key={pageHash} estimate={pageHash === "#estimate"} />}
        />
        <Route
          path="/admin"
          element={
            <Suspense
              fallback={
                <main className="min-h-[60vh] px-6 py-16">Chargement de l’administration…</main>
              }
            >
              <AdminArea />
            </Suspense>
          }
        />
      </Routes>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Site />
    </BrowserRouter>
  );
}
