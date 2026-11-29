import { Navigate, Route, Routes } from "react-router-dom";
import ConsolePage from "./pages/ConsolePage";
import SignIn from "./pages/SignIn";
import TillPage from "./pages/TillPage";
import WalletPage from "./pages/WalletPage";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<SignIn />} />
      <Route path="/wallet" element={<WalletPage />} />
      <Route path="/till" element={<TillPage />} />
      <Route path="/console" element={<ConsolePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
