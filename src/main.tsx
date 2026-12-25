import React from 'react';
import ReactDOM from 'react-dom/client';
import { installNativeBridge } from './nativeBridge';
import App from './App';
import './index.css';

installNativeBridge();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
