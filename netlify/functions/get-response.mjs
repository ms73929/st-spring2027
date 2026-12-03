import { handleGetOne } from '../lib/handlers.mjs';
import { responseStore } from '../lib/store.mjs';

export default async (req) => handleGetOne(req, responseStore());
