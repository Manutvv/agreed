import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from './app.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.DATA_DIR ?? join(root, 'data');
const port = Number(process.env.PORT ?? 3000);

const { app } = createApp({ dataDir });
app.listen(port, () => {
  console.log(`Agreed is running at http://localhost:${port}`);
  console.log(`Data is stored in ${dataDir}`);
});
