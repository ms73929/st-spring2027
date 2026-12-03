import { getStore } from '@netlify/blobs';

// Strong consistency so a participant sees their own save (and everyone else's)
// immediately. The default is eventual, with updates taking up to 60 s to propagate:
// https://docs.netlify.com/build/data-and-storage/netlify-blobs
export const responseStore = () =>
  getStore({ name: 'team-scheduler-responses', consistency: 'strong' });
