import { getStore } from '@netlify/blobs';

// Strong consistency so a person sees their own save (and the admin sees everyone's)
// immediately. The default is eventual, with updates taking up to 60 s to propagate:
// https://docs.netlify.com/build/data-and-storage/netlify-blobs
// The "-v2" name keeps this data format separate from the first version of the tool.
export const responseStore = () =>
  getStore({ name: 'team-scheduler-responses-v2', consistency: 'strong' });

export const adminOpts = () => ({ adminCode: process.env.ADMIN_CODE });
