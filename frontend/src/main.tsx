import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/theme.css';
import App from './App';
import { InspectorWindow } from './InspectorWindow';

const params = new URLSearchParams(window.location.search);
const isInspector = params.get('view') === 'inspector';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    {isInspector ? <InspectorWindow /> : <App />}
  </React.StrictMode>
);
