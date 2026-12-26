import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import App from './App';
import Driver from './pages/Driver';
import { ToastProvider } from './toast';
import './styles.css';
import './sheet.css';

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <ToastProvider>
      <Routes>
        <Route path="/d/:token" element={<Driver />} />
        <Route path="*" element={<App />} />
      </Routes>
    </ToastProvider>
  </BrowserRouter>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js');
}
