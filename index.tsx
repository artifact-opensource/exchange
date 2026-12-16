window.addEventListener('error', (e) => {
  console.error('RUNTIME ERROR:', e.message);
  const errDiv = document.createElement('div');
  errDiv.style.cssText = 'position:fixed;top:0;left:0;background:white;color:red;z-index:99999;padding:20px;font-family:monospace;';
  errDiv.innerText = 'RUNTIME ERROR: ' + (e.error?.stack || e.message);
  document.body.appendChild(errDiv);
});

import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { Web3Provider } from './components/Web3Provider.tsx';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <Web3Provider>
      <App />
    </Web3Provider>
  </React.StrictMode>
);