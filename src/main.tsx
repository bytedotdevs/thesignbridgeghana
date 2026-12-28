import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { finishIntro } from './intro';
import { keepUpdated } from './updates';
import './styles/index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

finishIntro();
keepUpdated();
