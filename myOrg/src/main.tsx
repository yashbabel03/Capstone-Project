import React from "react";
import { createRoot } from "react-dom/client";
import { OrgDashboard } from "./OrgDashboard";
import "./style.css";

createRoot(document.getElementById("root")!).render(<React.StrictMode><OrgDashboard /></React.StrictMode>);
