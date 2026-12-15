import { createRoot } from 'react-dom/client';
import './i18n';
import { initPWAInstallListeners } from './components/PWAInstallButton';
import App from './App.tsx';
import './index.css';

initPWAInstallListeners();

createRoot(document.getElementById('root')!).render(<App />);
