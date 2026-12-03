import { handleAdminList } from '../lib/handlers.mjs';
import { responseStore, adminOpts } from '../lib/store.mjs';

export default async (req) => handleAdminList(req, responseStore(), adminOpts());
