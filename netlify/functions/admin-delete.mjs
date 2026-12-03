import { handleAdminDelete } from '../lib/handlers.mjs';
import { responseStore, adminOpts } from '../lib/store.mjs';

export default async (req) => handleAdminDelete(req, responseStore(), adminOpts());
