import { handleSave } from '../lib/handlers.mjs';
import { responseStore } from '../lib/store.mjs';

export default async (req) => handleSave(req, responseStore());
