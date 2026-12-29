import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import './styles/global.css';
import App from './App';

const container = document.getElementById('root');
if (!container) throw new Error('找不到应用挂载点');

createRoot(container).render(
  <HashRouter>
    <App />
  </HashRouter>,
);
