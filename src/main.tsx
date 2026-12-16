import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyLayoutModeToDom } from './compact/layoutMode';
import './styles/app.css';

// Before the first paint: the phone layout's CSS keys off <html data-compact>.
applyLayoutModeToDom();

const container = document.getElementById('root');
if (!container) throw new Error('index.html has no #root element');

createRoot(container).render(
    <StrictMode>
        <App />
    </StrictMode>,
);
