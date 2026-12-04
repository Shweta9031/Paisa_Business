import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import App from "./App.jsx";
import Admin from "./Admin.jsx";
import { Customer } from "./Portal.jsx";
import Dsa from "./DsaPortal.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <Routes>
      <Route path="/admin/*" element={<Admin />} />
      <Route path="/dashboard/*" element={<Customer />} />
      <Route path="/dsa/*" element={<Dsa />} />
      <Route path="/*" element={<App />} />
    </Routes>
  </BrowserRouter>
);