import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Absolute path of the project root (the folder above server/).
export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
