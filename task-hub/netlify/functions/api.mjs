// All /api and /auth routes on Netlify. The Netlify context is passed on so the app can check context.user.
import app from '../../server/app.js';

export default (req, context) => app.fetch(req, { netlify: context });

export const config = { path: ['/api/*', '/auth/*'] };
