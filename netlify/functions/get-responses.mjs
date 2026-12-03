import { handleGet } from '../lib/handlers.mjs';
import { responseStore } from '../lib/store.mjs';

export default async (req) => handleGet(req, responseStore());
