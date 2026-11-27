import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import Admin from "./Admin.jsx";
import "./styles.css";

const isAdmin = window.location.pathname.startsWith("/admin");

createRoot(document.getElementById("root")).render(
  isAdmin ? (
    <Admin />
  ) : (
    <BrowserRouter>
      <App />
    </BrowserRouter>
  )
);