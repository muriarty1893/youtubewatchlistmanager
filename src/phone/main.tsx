// The phone app, served by the hub and shown in a PhoneBox page by URL.
import '@mantine/core/styles.css';
import './phone.css';
import { createRoot } from 'react-dom/client';
import { PhoneRoot } from './App';
import { createHubClient } from './hubClient';

createRoot(document.getElementById('root')!).render(<PhoneRoot client={createHubClient(location.origin)} />);
