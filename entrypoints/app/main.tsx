import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '../../src/manager/global.css';
import { bootApp } from '../../src/manager/boot';

void bootApp(window, document.getElementById('root')!);
