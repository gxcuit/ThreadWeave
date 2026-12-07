import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/assets/tailwind.css';
import { PopupApp } from './App';

if (typeof chrome !== 'undefined' && chrome.i18n?.getMessage) {
  const title = chrome.i18n.getMessage('actionTitle');
  if (title) document.title = title;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PopupApp />
  </React.StrictMode>
);
